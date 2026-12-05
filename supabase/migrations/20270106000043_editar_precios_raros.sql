-- Pieza 43 · Editar precios raros y el rango de inversión (decisiones 139 y 140).
--
-- En «Precios raros» el productor general puede corregir una partida: nombre, a qué partida de la biblioteca
-- pertenece, unidad, cantidad, días y precio unitario (en la moneda del presupuesto). MANDO recalcula el precio en
-- dólares con el tipo de cambio y el ajuste de ese presupuesto, actualiza el total y vuelve a revisar si sigue
-- siendo raro.
-- También guarda el rango de inversión de un evento tal como el productor general lo dejó (partidas editadas a mano)
-- para exportarlo o imprimirlo después. Sigue siendo privado del productor general. Este script no borra nada.

begin;

create or replace function public.update_cost_item(p_item uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  i cost_items;
  s cost_sources;
  v_key text;
  v_concept text;
  v_unit text;
  v_qty numeric;
  v_days numeric;
  v_cost numeric;
  v_outlier boolean;
begin
  select * into i from cost_items where id = p_item for update;
  if not found or auth.uid() is null or not public.is_org_admin(i.organization_id) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_patch) <> 'object' then
    raise exception 'Cambio no válido.' using errcode = '22023';
  end if;
  select * into s from cost_sources where id = i.source_id;

  v_key := coalesce(nullif(lower(trim(p_patch->>'concept_key')), ''), i.concept_key);
  if v_key !~ '^[a-z0-9][a-z0-9-]{0,79}$' then
    raise exception 'La partida no es válida.' using errcode = '22023';
  end if;
  v_concept := coalesce(nullif(left(trim(p_patch->>'concept'), 200), ''), i.concept);
  v_unit := coalesce(nullif(left(trim(p_patch->>'unit'), 40), ''), i.unit);
  v_qty := coalesce(nullif(p_patch->>'quantity', '')::numeric, i.quantity);
  v_days := coalesce(nullif(p_patch->>'days', '')::numeric, i.days);
  v_cost := coalesce(nullif(p_patch->>'unit_cost', '')::numeric, i.unit_cost);
  if v_qty <= 0 or v_days <= 0 then
    raise exception 'La cantidad y los días deben ser mayores que cero.' using errcode = '22023';
  end if;
  if v_cost < 0 then
    raise exception 'El precio no puede ser negativo.' using errcode = '22023';
  end if;

  update cost_items
     set concept_key = v_key, concept = v_concept, unit = v_unit, quantity = v_qty, days = v_days,
         unit_cost = round(v_cost, 2), unit_cost_usd = round(v_cost / s.usd_rate * s.adjust_pct / 100, 4),
         outlier_override = false
   where id = p_item;

  update cost_sources
     set total = (select round(sum(quantity * days * unit_cost), 2) from cost_items where source_id = s.id)
   where id = s.id;

  perform public._cost_refresh_outliers(i.organization_id, array[i.concept_key, v_key]);
  select outlier into v_outlier from cost_items where id = p_item;
  return jsonb_build_object('outlier', coalesce(v_outlier, false));
end $$;

revoke execute on function public.update_cost_item(uuid, jsonb) from public, anon;
grant execute on function public.update_cost_item(uuid, jsonb) to authenticated, service_role;

-- Rango de inversión guardado por evento (decisión 140): una fila por evento, privada del productor general.
create table if not exists cost_estimates (
  event_id         uuid primary key references events(id) on delete cascade,
  organization_id  uuid not null references organizations(id) on delete cascade,
  data             jsonb not null,
  updated_by       uuid references profiles(id) on delete set null,
  updated_at       timestamptz not null default now()
);
alter table cost_estimates enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cost_estimates' and policyname = 'cost_estimates_admin_read') then
    create policy cost_estimates_admin_read on cost_estimates for select to authenticated using (public.is_org_admin(organization_id));
  end if;
end $$;
revoke all on cost_estimates from public, anon, authenticated;
grant select on cost_estimates to authenticated;
grant all on cost_estimates to service_role;

create or replace function public.save_cost_estimate(p_event uuid, p_data jsonb) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_at timestamptz := now();
begin
  select organization_id into v_org from events where id = p_event;
  if v_org is null or auth.uid() is null or not public.is_org_admin(v_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_data) <> 'object' or jsonb_typeof(p_data->'lines') <> 'array' then
    raise exception 'El rango no es válido.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_data->'lines') > 200 or length(p_data::text) > 400000 then
    raise exception 'El rango es demasiado grande.' using errcode = '22023';
  end if;
  insert into cost_estimates (event_id, organization_id, data, updated_by, updated_at)
  values (p_event, v_org, p_data, auth.uid(), v_at)
  on conflict (event_id) do update set data = excluded.data, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return v_at;
end $$;

revoke execute on function public.save_cost_estimate(uuid, jsonb) from public, anon;
grant execute on function public.save_cost_estimate(uuid, jsonb) to authenticated, service_role;

-- Registro de piezas
create or replace function public.mando_check()
returns table (piece int, name text, installed boolean)
language sql stable security definer set search_path = public as $$
  select * from (values
    (1,  'Esquema inicial',                   to_regclass('public.log_entries') is not null),
    (2,  'Seguridad por fila',                public._has_function('is_event_backend')),
    (3,  'Operación (etapa 1)',               public._has_function('confirm_change')),
    (4,  'App móvil y reglas de reloj',       to_regclass('public.push_tokens') is not null),
    (5,  'Invitaciones y tipos de evento',    to_regclass('public.invitations') is not null),
    (6,  'Méritos y cierre',                  to_regclass('public.event_criteria') is not null),
    (7,  'Expediente y locación',             to_regclass('public.event_requirements') is not null),
    (8,  'Aprobaciones del cliente',          to_regclass('public.event_approvals') is not null),
    (9,  'Planificación',                     to_regclass('public.event_people') is not null),
    (10, 'Tiempos del timeline',              public._has_column('route_items', 'estimated_minutes')),
    (11, 'Aprendizajes y satisfacción',       to_regclass('public.event_feedback') is not null),
    (12, 'Brief y aceptación',                to_regclass('public.event_briefs') is not null),
    (13, 'Ajustes de planificación',          to_regclass('public.event_budget_extras') is not null),
    (14, 'Backend y MANDO Express',           to_regclass('public.client_notices') is not null),
    (15, 'Permisos explícitos',               has_table_privilege('authenticated', 'public.events', 'select')),
    (16, 'Casting, ficha y cargos',           public._has_column('event_approvals', 'profile')),
    (17, 'Banco de talentos',                 public._has_column('event_approvals', 'person_id')),
    (18, 'Cadena de mando',                   to_regclass('public.emergency_changes') is not null),
    (19, 'Minuto a minuto y experiencia',     to_regclass('public.route_versions') is not null),
    (20, 'Expediente como fortaleza',         public._has_function('plan_requirement')),
    (21, 'Tipos personalizados',              to_regclass('public.custom_event_types') is not null),
    (22, 'Brief con IA',                      to_regclass('public.brief_documents') is not null),
    (23, 'Red flag con documento',            public._has_column('events', 'design_mode')),
    (24, 'Alertas con evidencia',             public._has_function('resolve_alert', 'adjunta una evidencia')),
    (25, 'Mando de marca',                    public._has_column('organizations', 'brand_name')),
    (26, 'Foto, avatar y modos',              public._has_column('profiles', 'photo_path')),
    (27, 'Nuevo backend',                     to_regclass('public.org_invitations') is not null),
    (28, 'Brief único',                       public._has_function('_brief_to_event_brief')),
    (29, 'Orden, bloqueo y papelera',         public._has_column('events', 'archived_at')),
    (30, 'Una sola lógica',                   public._has_column('event_requirements', 'urgent')),
    (31, 'Clave de avisos en la base',        public._has_function('avisos_key_ok')),
    (32, 'Lectura en eventos cerrados',       public._has_function('talent_bank', '_my_level')),
    (33, 'Un aviso por documentos',           public._has_function('_sync_pending_docs_alert')),
    (34, 'Delegar con enlace',                to_regclass('public.delegation_items') is not null),
    (35, 'Ficha del evento',                  public._has_column('events', 'service_code')),
    (36, 'Qué se imprime',                    public._has_function('set_event_printables')),
    (37, 'Borrar para siempre',               public._has_function('purge_events')),
    (38, 'Campañas con varias fechas',        to_regclass('public.campaigns') is not null),
    (39, 'Acciones y puntos de campaña',      to_regclass('public.campaign_actions') is not null),
    (40, 'Asistente de ubicación',            public._has_function('set_event_zone_sheet')),
    (41, 'Biblioteca de costos',              to_regclass('public.cost_items') is not null),
    (42, 'Carga masiva de costos',            to_regclass('public.cost_import_files') is not null),
    (43, 'Editar precios y rango',            public._has_function('save_cost_estimate'))
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

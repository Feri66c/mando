-- Pieza 38 · Campañas con varias fechas (decisión 131).
--
-- Una campaña junta varias fechas bajo una misma marca: una feria de varios días, semanas o un mes de acciones.
-- Cada fecha es un evento completo (su día, hora, lugar, equipo, minuto a minuto y bitácora); la campaña guarda
-- el nombre, el cliente y el brief madre, y une las fechas para verlas en un solo calendario.
-- Un solo día con muchas acciones o un show con varias activaciones sigue siendo un evento: sus bloques van en
-- el minuto a minuto, cada uno con su responsable.

begin;

create table if not exists campaigns (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name            text not null check (char_length(trim(name)) between 1 and 120),
  client_name     text,
  brief           text,
  created_by      uuid references profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists campaigns_org on campaigns (organization_id, created_at desc);

alter table events add column if not exists campaign_id uuid references campaigns(id) on delete set null;
create index if not exists events_campaign on events (campaign_id) where campaign_id is not null;

alter table campaigns enable row level security;
drop policy if exists campaigns_read on campaigns;
-- La ven el productor general de la organización y quien esté en alguna de sus fechas.
create policy campaigns_read on campaigns for select to authenticated using (
  public.is_org_admin(organization_id)
  or exists (select 1 from events e where e.campaign_id = campaigns.id and public.is_event_member(e.id))
);
revoke insert, update, delete, truncate on campaigns from anon, authenticated;
grant select on campaigns to authenticated;

-- Crea la campaña y todas sus fechas de una vez: o se crean todas, o ninguna.
-- p_dates: [{ "key_time": "2026-12-06T15:00:00Z", "nombre": "Día 1", "lugar": "Jockey Plaza" }, ...]
create or replace function public.create_campaign(
  p_org uuid, p_name text, p_client text, p_venue text, p_timezone text,
  p_template jsonb, p_criticality jsonb, p_brief text, p_dates jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_campaign uuid;
  v_date jsonb;
  v_i int := 0;
  v_event uuid;
  v_events uuid[] := '{}';
  v_label text;
  v_key timestamptz;
begin
  if v_me is null or not public.is_org_admin(p_org) then
    raise exception 'Solo un productor general de la organización puede crear campañas.' using errcode = '42501';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Escribe el nombre de la campaña.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_dates) is distinct from 'array' or jsonb_array_length(p_dates) = 0 then
    raise exception 'Suma al menos una fecha a la campaña.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_dates) > 60 then
    raise exception 'Hasta 60 fechas por campaña. Suma las demás después.' using errcode = '22023';
  end if;

  insert into campaigns (organization_id, name, client_name, brief, created_by)
  values (p_org, trim(p_name), nullif(trim(p_client), ''), nullif(trim(p_brief), ''), v_me)
  returning id into v_campaign;

  for v_date in select value from jsonb_array_elements(p_dates) loop
    v_i := v_i + 1;
    begin
      v_key := (v_date ->> 'key_time')::timestamptz;
    exception when others then
      v_key := null;
    end;
    if v_key is null then
      raise exception 'A la fecha % le falta el día o la hora.', v_i using errcode = '22023';
    end if;
    v_label := nullif(trim(coalesce(v_date ->> 'nombre', '')), '');
    v_event := public.create_event_from_template(
      p_org,
      left(trim(p_name) || ' · ' || coalesce(v_label, 'Fecha ' || v_i), 200),
      p_client,
      coalesce(nullif(trim(coalesce(v_date ->> 'lugar', '')), ''), p_venue),
      p_timezone, v_key, p_template, p_criticality, p_brief);
    update events set campaign_id = v_campaign where id = v_event;
    v_events := v_events || v_event;
  end loop;

  return jsonb_build_object('campaign', v_campaign, 'events', to_jsonb(v_events));
end $$;

-- Suma una fecha a una campaña: copia el tipo, la hora del evento, el cliente y el brief madre de la última fecha.
create or replace function public.add_campaign_date(
  p_campaign uuid, p_key_time timestamptz, p_name text default null, p_venue text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  c campaigns%rowtype;
  e events%rowtype;
  v_n int;
  v_event uuid;
begin
  select * into c from campaigns where id = p_campaign;
  if not found or v_me is null or not public.is_org_admin(c.organization_id) then
    raise exception 'Solo el productor general de la campaña puede sumar fechas.' using errcode = '42501';
  end if;
  if p_key_time is null then
    raise exception 'Elige el día y la hora de la nueva fecha.' using errcode = '22023';
  end if;
  select * into e from events where campaign_id = p_campaign
   order by (archived_at is null) desc, starts_at desc nulls last, created_at desc limit 1;
  if not found then
    raise exception 'La campaña no tiene fechas para copiar.' using errcode = '22023';
  end if;
  select count(*)::int + 1 into v_n from events where campaign_id = p_campaign;
  v_event := public.create_event_from_template(
    c.organization_id,
    left(c.name || ' · ' || coalesce(nullif(trim(p_name), ''), 'Fecha ' || v_n), 200),
    coalesce(c.client_name, e.client_name),
    coalesce(nullif(trim(p_venue), ''), e.venue_name),
    e.timezone, p_key_time, e.template, e.criticality_config, c.brief);
  update events set campaign_id = p_campaign where id = v_event;
  return v_event;
end $$;

revoke execute on function public.create_campaign(uuid, text, text, text, text, jsonb, jsonb, text, jsonb) from public, anon;
grant execute on function public.create_campaign(uuid, text, text, text, text, jsonb, jsonb, text, jsonb) to authenticated, service_role;
revoke execute on function public.add_campaign_date(uuid, timestamptz, text, text) from public, anon;
grant execute on function public.add_campaign_date(uuid, timestamptz, text, text) to authenticated, service_role;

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
    (38, 'Campañas con varias fechas',        to_regclass('public.campaigns') is not null)
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

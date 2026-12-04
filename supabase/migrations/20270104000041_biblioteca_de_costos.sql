-- Pieza 41 · Biblioteca de costos (decisión 136).
--
-- El know-how de costos de la productora: el productor general carga presupuestos pasados (Excel, CSV o PDF),
-- la IA los lee partida por partida y, después de que él los revisa, se guardan aquí. MANDO calcula el mínimo,
-- el promedio y el máximo de mercado por partida (en dólares, ya ajustados a su mercado) y los usa para sugerir
-- rangos y avisar cuando una partida está por debajo.
--
-- Son datos PRIVADOS: solo los ve y los toca el administrador de la organización (productor general).
-- Nadie más los lee: ni productores, ni coordinación, ni técnicos, ni el cliente (MANDO Express), ni anónimos.
-- Las tablas no se escriben directo: todo pasa por funciones que revisan quién es.
-- Este script no borra nada.

begin;

create table if not exists cost_sources (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  title            text not null check (length(trim(title)) between 1 and 200),
  file_name        text,
  origin           text not null default 'propio' check (origin in ('propio', 'referencia')),
  event_type       text,
  country          text,
  currency         text not null check (currency ~ '^[A-Z]{3}$'),
  budget_year      int check (budget_year between 1990 and 2100),
  adjust_pct       numeric(6, 2) not null default 100 check (adjust_pct between 1 and 500),
  usd_rate         numeric(16, 6) not null check (usd_rate > 0),   -- unidades de la moneda por 1 dólar, al cargar
  notes            text,
  item_count       int not null default 0,
  uploaded_by      uuid references profiles(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists cost_sources_org_idx on cost_sources (organization_id, created_at desc);

create table if not exists cost_items (
  id               uuid primary key default gen_random_uuid(),
  source_id        uuid not null references cost_sources(id) on delete cascade,
  organization_id  uuid not null references organizations(id) on delete cascade,
  rubro            text not null,
  concept_key      text not null check (concept_key ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  concept          text not null check (length(trim(concept)) between 1 and 200),
  original         text,
  unit             text not null default 'unidad',
  quantity         numeric(12, 2) not null default 1 check (quantity > 0),
  days             numeric(8, 2) not null default 1 check (days > 0),
  unit_cost        numeric(16, 2) not null check (unit_cost >= 0),   -- en la moneda del presupuesto
  unit_cost_usd    numeric(16, 4) not null check (unit_cost_usd >= 0) -- en dólares, ya con el ajuste al mercado
);
create index if not exists cost_items_org_key_idx on cost_items (organization_id, concept_key);
create index if not exists cost_items_source_idx on cost_items (source_id);

alter table cost_sources enable row level security;
alter table cost_items enable row level security;

-- Las políticas se crean solo si faltan: así Supabase no pide la confirmación naranja.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cost_sources' and policyname = 'cost_sources_admin_read') then
    create policy cost_sources_admin_read on cost_sources for select to authenticated using (public.is_org_admin(organization_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cost_items' and policyname = 'cost_items_admin_read') then
    create policy cost_items_admin_read on cost_items for select to authenticated using (public.is_org_admin(organization_id));
  end if;
end $$;

revoke all on cost_sources, cost_items from public, anon, authenticated;
grant select on cost_sources, cost_items to authenticated;
grant all on cost_sources, cost_items to service_role;

-- Guarda un presupuesto ya revisado con todas sus partidas (todo o nada).
create or replace function public.save_cost_source(p_org uuid, p_source jsonb, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  v_rate numeric;
  v_adjust numeric;
  v_count int;
  it jsonb;
begin
  if v_me is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_source) <> 'object' or jsonb_typeof(p_items) <> 'array' then
    raise exception 'El presupuesto no es válido.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count = 0 then raise exception 'El presupuesto no tiene partidas.' using errcode = '22023'; end if;
  if v_count > 600 then raise exception 'Son más de 600 partidas: divide el presupuesto.' using errcode = '22023'; end if;

  v_rate := (p_source->>'usd_rate')::numeric;
  v_adjust := coalesce((p_source->>'adjust_pct')::numeric, 100);
  if v_rate is null or v_rate <= 0 then raise exception 'Falta el tipo de cambio.' using errcode = '22023'; end if;

  insert into cost_sources (organization_id, title, file_name, origin, event_type, country, currency, budget_year,
                            adjust_pct, usd_rate, notes, item_count, uploaded_by)
  values (p_org, left(trim(p_source->>'title'), 200), left(p_source->>'file_name', 200),
          coalesce(nullif(p_source->>'origin', ''), 'propio'), nullif(left(trim(p_source->>'event_type'), 120), ''),
          nullif(left(trim(p_source->>'country'), 80), ''), upper(p_source->>'currency'),
          nullif(p_source->>'budget_year', '')::int, v_adjust, v_rate, nullif(left(trim(p_source->>'notes'), 1000), ''),
          v_count, v_me)
  returning id into v_id;

  for it in select * from jsonb_array_elements(p_items) loop
    insert into cost_items (source_id, organization_id, rubro, concept_key, concept, original, unit, quantity, days,
                            unit_cost, unit_cost_usd)
    values (v_id, p_org, left(coalesce(nullif(it->>'rubro', ''), 'PRD'), 8), it->>'concept_key',
            left(trim(it->>'concept'), 200), left(it->>'original', 300), left(coalesce(nullif(trim(it->>'unit'), ''), 'unidad'), 40),
            coalesce((it->>'quantity')::numeric, 1), coalesce((it->>'days')::numeric, 1), (it->>'unit_cost')::numeric,
            round((it->>'unit_cost')::numeric / v_rate * v_adjust / 100, 4));
  end loop;
  return v_id;
end $$;

create or replace function public.delete_cost_source(p_source uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from cost_sources where id = p_source;
  if v_org is null or auth.uid() is null or not public.is_org_admin(v_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  delete from cost_sources where id = p_source;
end $$;

-- Mínimo, promedio y máximo por partida, en dólares ajustados. Con tipo de evento, solo los presupuestos de ese tipo.
create or replace function public.cost_library_stats(p_org uuid, p_event_type text default null)
returns table (concept_key text, concept text, rubro text, unit text, samples int, sources int,
               min_usd numeric, avg_usd numeric, max_usd numeric, last_year int)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  return query
    select i.concept_key,
           (array_agg(i.concept order by s.created_at desc))[1],
           (array_agg(i.rubro order by s.created_at desc))[1],
           (array_agg(i.unit order by s.created_at desc))[1],
           count(*)::int,
           count(distinct i.source_id)::int,
           round(min(i.unit_cost_usd), 2),
           round(avg(i.unit_cost_usd), 2),
           round(max(i.unit_cost_usd), 2),
           max(s.budget_year)
      from cost_items i join cost_sources s on s.id = i.source_id
     where i.organization_id = p_org
       and (p_event_type is null or lower(s.event_type) = lower(p_event_type))
     group by i.concept_key
     order by 3, 2;
end $$;

revoke execute on function public.save_cost_source(uuid, jsonb, jsonb) from public, anon;
revoke execute on function public.delete_cost_source(uuid) from public, anon;
revoke execute on function public.cost_library_stats(uuid, text) from public, anon;
grant execute on function public.save_cost_source(uuid, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.delete_cost_source(uuid) to authenticated, service_role;
grant execute on function public.cost_library_stats(uuid, text) to authenticated, service_role;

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
    (41, 'Biblioteca de costos',              to_regclass('public.cost_items') is not null)
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

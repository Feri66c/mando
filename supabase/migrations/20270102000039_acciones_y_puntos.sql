-- Pieza 39 · Campañas por acciones y puntos (decisión 132).
--
-- Una campaña (marca global, cliente, brief madre y código madre) tiene ACCIONES: cada acción tiene su nombre,
-- su rango de días (desde / hasta) y su día central. Cada acción ocurre en uno o varios PUNTOS de activación
-- (ciudad, locación y responsable). Cada punto es un evento completo con su equipo, minuto a minuto y bitácora.
-- Códigos: la campaña CP-AAAAMMDD-0001, la acción CP-…-A1 y el punto CP-…-A1-P2; cada evento guarda además su OS-.
-- Este script no borra nada: solo suma columnas, una tabla y funciones nuevas.

begin;

-- 1 · Código madre de la campaña.
create sequence if not exists campaign_code_seq;
alter table campaigns add column if not exists code text;

create or replace function public._campaigns_code() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    new.code := 'CP-' || to_char(new.created_at at time zone 'America/Lima', 'YYYYMMDD') || '-'
      || lpad(nextval('campaign_code_seq')::text, 4, '0');
  elsif new.code is distinct from old.code then
    raise exception 'El código de la campaña no se puede cambiar.' using errcode = '42501';
  end if;
  return new;
end $$;

do $$
declare r record;
begin
  for r in select id, created_at from campaigns where code is null order by created_at, id loop
    update campaigns set code = 'CP-' || to_char(r.created_at at time zone 'America/Lima', 'YYYYMMDD') || '-'
      || lpad(nextval('campaign_code_seq')::text, 4, '0') where id = r.id;
  end loop;
  if not exists (select 1 from pg_trigger where tgname = 'campaigns_code' and tgrelid = 'public.campaigns'::regclass) then
    create trigger campaigns_code before insert or update on campaigns for each row execute function public._campaigns_code();
  end if;
end $$;
create unique index if not exists campaigns_code_key on campaigns (code);
alter table campaigns alter column code set not null;

-- 2 · Acciones de la campaña.
create table if not exists campaign_actions (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references campaigns(id) on delete cascade,
  position    int  not null check (position between 1 and 99),
  name        text not null check (char_length(trim(name)) between 1 and 120),
  starts_on   date not null,
  ends_on     date not null,
  central_at  timestamptz not null,
  created_at  timestamptz not null default now(),
  check (ends_on >= starts_on),
  unique (campaign_id, position)
);
create index if not exists campaign_actions_campaign on campaign_actions (campaign_id, position);

-- 3 · Cada punto es un evento: se une a su acción y guarda ciudad, responsable y su número de punto.
alter table events add column if not exists campaign_action_id uuid references campaign_actions(id) on delete set null;
alter table events add column if not exists point_position int check (point_position is null or point_position between 1 and 99);
alter table events add column if not exists point_city text check (point_city is null or char_length(point_city) <= 80);
alter table events add column if not exists point_lead text check (point_lead is null or char_length(point_lead) <= 80);
create index if not exists events_campaign_action on events (campaign_action_id) where campaign_action_id is not null;

alter table campaign_actions enable row level security;
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'campaign_actions' and policyname = 'campaign_actions_read') then
    -- Se ve si se ve su campaña (productor general u otra persona con alguna fecha en la campaña).
    create policy campaign_actions_read on campaign_actions for select to authenticated using (
      exists (select 1 from campaigns c where c.id = campaign_actions.campaign_id)
    );
  end if;
end $$;
revoke insert, update, delete, truncate on campaign_actions from anon, authenticated;
grant select on campaign_actions to authenticated;

-- Lee y valida una acción del JSON de la pantalla. Devuelve el día central con su hora.
create or replace function public._campaign_action_check(p_action jsonb, p_n int)
returns table (v_name text, v_from date, v_to date, v_central timestamptz)
language plpgsql stable set search_path = public as $$
begin
  v_name := nullif(trim(coalesce(p_action ->> 'nombre', '')), '');
  if v_name is null then
    raise exception 'Escribe el nombre de la acción %.', p_n using errcode = '22023';
  end if;
  begin
    v_from := (p_action ->> 'desde')::date;
    v_to := (p_action ->> 'hasta')::date;
    v_central := (p_action ->> 'central')::timestamptz;
  exception when others then
    v_from := null;
  end;
  if v_from is null or v_to is null or v_central is null then
    raise exception 'A la acción % le faltan las fechas: desde, hasta y día central.', p_n using errcode = '22023';
  end if;
  if v_to < v_from then
    raise exception 'En la acción %, «hasta» va después de «desde».', p_n using errcode = '22023';
  end if;
  return next;
end $$;

-- Crea un punto (un evento completo) dentro de una acción.
create or replace function public._campaign_point(
  p_org uuid, p_campaign_name text, p_action uuid, p_action_name text, p_point jsonb, p_pos int, p_many boolean,
  p_client text, p_venue text, p_timezone text, p_central timestamptz, p_template jsonb, p_criticality jsonb, p_brief text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_city text := left(nullif(trim(coalesce(p_point ->> 'ciudad', '')), ''), 80);
  v_place text := left(nullif(trim(coalesce(p_point ->> 'lugar', '')), ''), 120);
  v_lead text := left(nullif(trim(coalesce(p_point ->> 'responsable', '')), ''), 80);
  v_event uuid;
begin
  v_event := public.create_event_from_template(
    p_org,
    left(p_campaign_name || ' · ' || p_action_name
      || case when p_many then ' · ' || coalesce(concat_ws(' · ', v_city, v_place), 'Punto ' || p_pos) else '' end, 200),
    p_client,
    coalesce(v_place, p_venue),
    p_timezone, p_central, p_template, p_criticality, p_brief);
  update events
     set campaign_id = (select campaign_id from campaign_actions where id = p_action),
         campaign_action_id = p_action, point_position = p_pos, point_city = v_city, point_lead = v_lead
   where id = v_event;
  return v_event;
end $$;

-- Crea la campaña con sus acciones y los puntos de cada acción, de una vez: o se crea todo, o nada.
-- p_actions: [{ "nombre": "Activación Fiestas Patrias", "desde": "2027-07-21", "hasta": "2027-07-30",
--               "central": "2027-07-28T15:00:00Z", "puntos": [{ "ciudad": "Lima", "lugar": "Jockey Plaza", "responsable": "Ana" }] }]
create or replace function public.create_campaign_actions(
  p_org uuid, p_name text, p_client text, p_venue text, p_timezone text,
  p_template jsonb, p_criticality jsonb, p_brief text, p_actions jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_campaign uuid;
  v_action jsonb;
  v_points jsonb;
  v_point jsonb;
  v_a int := 0;
  v_p int;
  v_total int := 0;
  v_action_id uuid;
  v_events uuid[] := '{}';
  c record;
begin
  if v_me is null or not public.is_org_admin(p_org) then
    raise exception 'Solo un productor general de la organización puede crear campañas.' using errcode = '42501';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Escribe el nombre de la campaña.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_actions) is distinct from 'array' or jsonb_array_length(p_actions) = 0 then
    raise exception 'Suma al menos una acción a la campaña.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_actions) > 24 then
    raise exception 'Hasta 24 acciones por campaña. Suma las demás después.' using errcode = '22023';
  end if;
  for v_action in select value from jsonb_array_elements(p_actions) loop
    v_points := coalesce(v_action -> 'puntos', '[]'::jsonb);
    v_total := v_total + greatest(1, case when jsonb_typeof(v_points) = 'array' then jsonb_array_length(v_points) else 1 end);
  end loop;
  if v_total > 60 then
    raise exception 'Hasta 60 puntos en total por campaña. Suma los demás después.' using errcode = '22023';
  end if;

  insert into campaigns (organization_id, name, client_name, brief, created_by)
  values (p_org, trim(p_name), nullif(trim(p_client), ''), nullif(trim(p_brief), ''), v_me)
  returning id into v_campaign;

  for v_action in select value from jsonb_array_elements(p_actions) loop
    v_a := v_a + 1;
    select * into c from public._campaign_action_check(v_action, v_a);
    insert into campaign_actions (campaign_id, position, name, starts_on, ends_on, central_at)
    values (v_campaign, v_a, c.v_name, c.v_from, c.v_to, c.v_central)
    returning id into v_action_id;
    v_points := v_action -> 'puntos';
    if jsonb_typeof(v_points) is distinct from 'array' or jsonb_array_length(v_points) = 0 then
      v_points := '[{}]'::jsonb;
    end if;
    if jsonb_array_length(v_points) > 20 then
      raise exception 'Hasta 20 puntos por acción.' using errcode = '22023';
    end if;
    v_p := 0;
    for v_point in select value from jsonb_array_elements(v_points) loop
      v_p := v_p + 1;
      v_events := v_events || public._campaign_point(
        p_org, trim(p_name), v_action_id, c.v_name, v_point, v_p, jsonb_array_length(v_points) > 1,
        p_client, p_venue, p_timezone, c.v_central, p_template, p_criticality, p_brief);
    end loop;
  end loop;

  return jsonb_build_object('campaign', v_campaign, 'events', to_jsonb(v_events));
end $$;

-- La fecha más reciente de la campaña: de ahí se copian el tipo, la zona, el cliente y la criticidad.
create or replace function public._campaign_model(p_campaign uuid) returns events
language sql stable security definer set search_path = public as $$
  select * from events where campaign_id = p_campaign
   order by (archived_at is null) desc, starts_at desc nulls last, created_at desc limit 1
$$;

-- Suma una acción (con sus puntos) a una campaña ya creada.
create or replace function public.add_campaign_action(p_campaign uuid, p_action jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  cp campaigns%rowtype;
  e events%rowtype;
  c record;
  v_pos int;
  v_action uuid;
  v_points jsonb;
  v_point jsonb;
  v_p int := 0;
begin
  select * into cp from campaigns where id = p_campaign;
  if not found or v_me is null or not public.is_org_admin(cp.organization_id) then
    raise exception 'Solo el productor general de la campaña puede sumar acciones.' using errcode = '42501';
  end if;
  e := public._campaign_model(p_campaign);
  if e.id is null then
    raise exception 'La campaña no tiene fechas para copiar.' using errcode = '22023';
  end if;
  select coalesce(max(position), 0) + 1 into v_pos from campaign_actions where campaign_id = p_campaign;
  select * into c from public._campaign_action_check(p_action, v_pos);
  v_points := p_action -> 'puntos';
  if jsonb_typeof(v_points) is distinct from 'array' or jsonb_array_length(v_points) = 0 then
    v_points := '[{}]'::jsonb;
  end if;
  if jsonb_array_length(v_points) > 20 then
    raise exception 'Hasta 20 puntos por acción.' using errcode = '22023';
  end if;
  insert into campaign_actions (campaign_id, position, name, starts_on, ends_on, central_at)
  values (p_campaign, v_pos, c.v_name, c.v_from, c.v_to, c.v_central)
  returning id into v_action;
  for v_point in select value from jsonb_array_elements(v_points) loop
    v_p := v_p + 1;
    perform public._campaign_point(
      cp.organization_id, cp.name, v_action, c.v_name, v_point, v_p, jsonb_array_length(v_points) > 1,
      coalesce(cp.client_name, e.client_name), e.venue_name, e.timezone, c.v_central, e.template, e.criticality_config, cp.brief);
  end loop;
  return v_action;
end $$;

-- Suma un punto de activación a una acción ya creada.
create or replace function public.add_action_point(p_action uuid, p_point jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  a campaign_actions%rowtype;
  cp campaigns%rowtype;
  e events%rowtype;
  v_pos int;
begin
  select * into a from campaign_actions where id = p_action;
  if found then select * into cp from campaigns where id = a.campaign_id; end if;
  if not found or v_me is null or not public.is_org_admin(cp.organization_id) then
    raise exception 'Solo el productor general de la campaña puede sumar puntos.' using errcode = '42501';
  end if;
  e := public._campaign_model(a.campaign_id);
  if e.id is null then
    raise exception 'La campaña no tiene fechas para copiar.' using errcode = '22023';
  end if;
  select coalesce(max(point_position), 0) + 1 into v_pos from events where campaign_action_id = p_action;
  if v_pos > 20 then
    raise exception 'Hasta 20 puntos por acción.' using errcode = '22023';
  end if;
  return public._campaign_point(
    cp.organization_id, cp.name, p_action, a.name, coalesce(p_point, '{}'::jsonb), v_pos, true,
    coalesce(cp.client_name, e.client_name), e.venue_name, e.timezone, a.central_at, e.template, e.criticality_config, cp.brief);
end $$;

revoke execute on function public._campaigns_code() from public, anon, authenticated;
revoke execute on function public._campaign_action_check(jsonb, int) from public, anon, authenticated;
revoke execute on function public._campaign_point(uuid, text, uuid, text, jsonb, int, boolean, text, text, text, timestamptz, jsonb, jsonb, text) from public, anon, authenticated;
revoke execute on function public._campaign_model(uuid) from public, anon, authenticated;
revoke execute on function public.create_campaign_actions(uuid, text, text, text, text, jsonb, jsonb, text, jsonb) from public, anon;
grant execute on function public.create_campaign_actions(uuid, text, text, text, text, jsonb, jsonb, text, jsonb) to authenticated, service_role;
revoke execute on function public.add_campaign_action(uuid, jsonb) from public, anon;
grant execute on function public.add_campaign_action(uuid, jsonb) to authenticated, service_role;
revoke execute on function public.add_action_point(uuid, jsonb) from public, anon;
grant execute on function public.add_action_point(uuid, jsonb) to authenticated, service_role;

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
    (39, 'Acciones y puntos de campaña',      to_regclass('public.campaign_actions') is not null)
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

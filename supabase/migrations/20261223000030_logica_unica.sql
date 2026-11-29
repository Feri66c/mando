-- Migración 30 · Una sola lógica (decisiones 101 a 108, diagnóstico del 28/11/2026)
--
-- 1. Registro de piezas: mando_check() dice qué piezas de la base están instaladas (1 a 30).
-- 2. Un solo estado del evento: pasa a «En vivo» a su hora y se cierra solo 12 horas después del fin.
--    El backend puede adelantar el inicio y reabrir. Bloqueado y papelera (pieza 29) frenan también la base.
-- 3. Un backend de la organización está en todos los eventos de su organización.
-- 4. Ningún documento nace vencido: si su plazo ya no alcanza, nace «urgente» con 48 horas desde hoy.
-- 5. Quien se aprueba en el casting pasa solo al Personal del evento.
-- 6. El desglose para cotizar se guarda en el evento y puede pasar a las partidas del presupuesto.
--    La hoja de ruta se puede reemplazar por la que propone la IA desde el brief, antes de empezar.
-- 7. Una sola entrada de cambios: register_change() clasifica por urgencia y deja comprobante.
--    Las red flags salen también por correo (si el correo está configurado).

-- ---------------------------------------------------------------------------
-- 1 · Registro de piezas instaladas
-- ---------------------------------------------------------------------------

create or replace function public._has_column(p_table text, p_column text) returns boolean
language sql stable set search_path = public as $$
  select exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = p_table and column_name = p_column)
$$;

create or replace function public._has_function(p_name text, p_contains text default null) returns boolean
language sql stable set search_path = public as $$
  select exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = p_name
                   and (p_contains is null or p.prosrc ilike '%' || p_contains || '%'))
$$;

-- Una fila por pieza (migración). «installed» se calcula mirando un objeto que esa pieza crea.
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
    (30, 'Una sola lógica',                   public._has_column('event_requirements', 'urgent'))
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2 · Un solo estado del evento
-- ---------------------------------------------------------------------------

alter table events add column if not exists auto_close_off boolean not null default false;
alter table events add column if not exists auto_closed    boolean not null default false;
alter table events add column if not exists started_at     timestamptz;

-- Mueve el estado según la hora. Programado → En vivo a la hora del evento; → Cerrado 12 h después del fin.
-- No toca eventos en la papelera ni en modo diseño. Devuelve true si cambió algo.
create or replace function public._sync_event_status(p_event uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  e events;
  v_end timestamptz;
begin
  select * into e from events where id = p_event for update;
  if not found or e.archived_at is not null or e.design_mode or e.status = 'closed' or e.starts_at is null then
    return false;
  end if;
  v_end := coalesce(e.ends_at, e.starts_at);
  if not e.auto_close_off and v_end + interval '12 hours' <= now() then
    update events set status = 'closed', closed_at = now(), closed_by = null, auto_closed = true where id = p_event;
    perform public._log(p_event, 'event_closed',
      'MANDO cerró el evento solo, 12 horas después de su fin. El backend lo puede reabrir.',
      1, 'event', p_event, jsonb_build_object('auto', true), true, null);
    return true;
  end if;
  if e.status in ('draft', 'planned') and e.starts_at <= now() then
    update events set status = 'live', started_at = coalesce(started_at, now()) where id = p_event;
    perform public._log(p_event, 'status_changed', 'El evento está en vivo: llegó su hora.',
      1, 'event', p_event, jsonb_build_object('status', 'live', 'auto', true), true, null);
    return true;
  end if;
  return false;
end $$;

create or replace function public.sync_event_statuses() returns int
language plpgsql security definer set search_path = public as $$
declare e record; v_n int := 0;
begin
  for e in select id from events where status in ('draft', 'planned', 'live') and archived_at is null loop
    if public._sync_event_status(e.id) then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end $$;

-- Lo que lee «Mis eventos»: primero pone al día mis eventos y después dice en qué fase está cada uno.
-- Fases: planificacion, listo, en_vivo, cerrado, bloqueado, papelera.
create or replace function public.my_event_phases()
returns table (event_id uuid, phase text, missing text)
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión primero.' using errcode = '42501';
  end if;
  for r in select m.event_id from event_members m join events e on e.id = m.event_id
           where m.profile_id = auth.uid() and e.status <> 'closed' and e.archived_at is null loop
    perform public._sync_event_status(r.event_id);
  end loop;
  return query
    select e.id,
           case when e.archived_at is not null then 'papelera'
                when e.blocked_at is not null then 'bloqueado'
                when e.status = 'closed' then 'cerrado'
                when e.status = 'live' then 'en_vivo'
                when public._planning_missing(e.id) is null then 'listo'
                else 'planificacion' end,
           case when e.status in ('draft', 'planned') and e.archived_at is null and e.blocked_at is null
                then public._planning_missing(e.id) end
      from events e join event_members m on m.event_id = e.id
     where m.profile_id = auth.uid();
end $$;

-- El backend adelanta el inicio («Empezar ahora»).
create or replace function public.start_event(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); e events;
begin
  if v_me is null or not public.is_event_backend(p_event) then
    raise exception 'Solo el backend del evento lo pone en vivo.' using errcode = '42501';
  end if;
  select * into e from events where id = p_event for update;
  if e.archived_at is not null or e.blocked_at is not null then
    raise exception 'El evento está bloqueado o en la papelera.' using errcode = '22023';
  end if;
  if e.status = 'live' then return; end if;
  if e.status = 'closed' then
    raise exception 'El evento está cerrado. Reábrelo primero.' using errcode = '22023';
  end if;
  update events set status = 'live', started_at = now() where id = p_event;
  perform public._log(p_event, 'status_changed', format('%s puso el evento en vivo.', public._actor_name(v_me)),
    1, 'event', p_event, jsonb_build_object('status', 'live'), true, v_me);
end $$;

-- El backend reabre un evento cerrado. Ya no se cierra solo: se cierra a mano en «Cierre».
create or replace function public.reopen_event(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); e events;
begin
  if v_me is null or not public.is_event_backend(p_event) then
    raise exception 'Solo el backend del evento lo reabre.' using errcode = '42501';
  end if;
  select * into e from events where id = p_event for update;
  if e.status <> 'closed' then return; end if;
  update events
     set status = case when e.starts_at is not null and e.starts_at <= now() then 'live'::event_status else 'planned'::event_status end,
         closed_at = null, closed_by = null, auto_closed = false, auto_close_off = true
   where id = p_event;
  perform public._log(p_event, 'status_changed',
    format('%s reabrió el evento. Ahora se cierra a mano.', public._actor_name(v_me)),
    1, 'event', p_event, jsonb_build_object('reopened', true), true, v_me);
end $$;

-- Bloqueado y papelera frenan también los guardados (no solo la pantalla). El backend sigue operando un bloqueado.
create or replace function public._require_team(p_event uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare e record;
begin
  if p_event is null or not public.is_event_team(p_event) then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  select status, blocked_at, archived_at into e from events where id = p_event;
  if e.status = 'closed' then
    raise exception 'El evento está cerrado: ya no acepta cambios.' using errcode = '42501';
  end if;
  if e.archived_at is not null then
    raise exception 'El evento está en la papelera: restáuralo para operar.' using errcode = '42501';
  end if;
  if e.blocked_at is not null and not public.is_event_backend(p_event) then
    raise exception 'El backend bloqueó el evento. Podrás operar cuando lo desbloquee.' using errcode = '42501';
  end if;
end $$;

create or replace function public.can_upload_evidence_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid; e record;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) in ('', 'marcas') then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  if not public.is_event_team(v_event) then return false; end if;
  select status, blocked_at, archived_at into e from events where id = v_event;
  return coalesce(e.status <> 'closed', false) and e.archived_at is null
     and (e.blocked_at is null or public.is_event_backend(v_event));
end $$;

-- Las reglas de reloj: primero el estado, después las alertas. Nada corre en la papelera ni en bloqueados.
create or replace function public.run_clock_rules_all() returns int
language plpgsql security definer set search_path = public as $$
declare e record; v_total int := 0;
begin
  perform public.sync_event_statuses();
  for e in
    select id,
           (starts_at is not null and starts_at - interval '1 day' <= now()
            and coalesce(ends_at, starts_at) + interval '1 day' >= now()) as near
    from events
    where status in ('planned', 'live') and archived_at is null and blocked_at is null
  loop
    if e.near then
      v_total := v_total + public._evaluate_clock_rules(e.id);
    end if;
    perform public._log_requirement_pressure(e.id);
    v_total := v_total + public._evaluate_requirement_rules(e.id);
  end loop;
  return v_total;
end $$;

create or replace function public.evaluate_clock_rules(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_team(p_event);
  perform public._sync_event_status(p_event);
  if (select status from events where id = p_event) = 'closed' then return 0; end if;
  perform public._log_requirement_pressure(p_event);
  return public._evaluate_clock_rules(p_event) + public._evaluate_requirement_rules(p_event);
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Un backend de la organización está en todos sus eventos
-- ---------------------------------------------------------------------------

create or replace function public._add_admin_to_org_events(p_org uuid, p_profile uuid) returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0;
begin
  for r in
    select e.id from events e
     where e.organization_id = p_org
       and not exists (select 1 from event_members m where m.event_id = e.id and m.profile_id = p_profile)
  loop
    insert into event_members (event_id, profile_id, role, title, level, accepted_at)
    values (r.id, p_profile, 'backend', 'Backend', 1, now())
    on conflict (event_id, profile_id) do nothing;
    perform public._log(r.id, 'member_joined',
      format('%s se sumó como backend de la organización.', public._actor_name(p_profile)),
      1, 'member', p_profile, jsonb_build_object('role', 'backend', 'org_admin', true), false, p_profile);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public._org_admin_joins_events() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_admin and (tg_op = 'INSERT' or not coalesce(old.is_admin, false)) then
    perform public._add_admin_to_org_events(new.organization_id, new.profile_id);
  end if;
  return new;
end $$;

drop trigger if exists organization_members_admin_events on organization_members;
create trigger organization_members_admin_events after insert or update of is_admin on organization_members
  for each row execute function public._org_admin_joins_events();

-- Un evento nuevo suma a los demás backends de su organización (quien lo crea entra como productor general).
create or replace function public._events_add_org_backends() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into event_members (event_id, profile_id, role, title, level, accepted_at)
  select new.id, om.profile_id, 'backend', 'Backend', 1, now()
    from organization_members om
   where om.organization_id = new.organization_id and om.is_admin
     and om.profile_id is distinct from new.created_by
  on conflict (event_id, profile_id) do nothing;
  return new;
end $$;

drop trigger if exists events_add_org_backends on events;
create trigger events_add_org_backends after insert on events
  for each row execute function public._events_add_org_backends();

-- Una vez: los backends que ya existen entran a los eventos de su organización.
do $$
declare r record;
begin
  for r in select organization_id, profile_id from organization_members where is_admin loop
    perform public._add_admin_to_org_events(r.organization_id, r.profile_id);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Ningún documento nace vencido
-- ---------------------------------------------------------------------------

alter table event_requirements add column if not exists urgent boolean not null default false;

-- El piso: 48 horas desde ahora; si el evento llega antes, a su hora clave (y nunca menos de 2 horas).
create or replace function public._requirement_floor(p_key_time timestamptz) returns timestamptz
language sql stable set search_path = public as $$
  select case when p_key_time is not null and p_key_time < now() + interval '48 hours'
              then greatest(p_key_time, now() + interval '2 hours')
              else now() + interval '48 hours' end
$$;

create or replace function public._seed_event_requirements(p_event uuid, p_template jsonb, p_key_time timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cap timestamptz := p_key_time - make_interval(hours => coalesce(nullif(p_template ->> 'tope_documentos_horas', '')::int, 48));
  v_floor timestamptz := public._requirement_floor(p_key_time);
begin
  if jsonb_typeof(p_template -> 'documentos') is distinct from 'array' then
    return;
  end if;
  insert into event_requirements (event_id, key, category, title, mandatory, due_at, urgent, sort_order)
  select p_event, d.key, d.category, d.title, d.mandatory,
         case when d.due is null then null else greatest(d.due, v_floor) end,
         d.due is not null and d.due < v_floor,
         d.ord
    from (
      select x.value ->> 'clave' as key,
             coalesce(x.value ->> 'categoria', 'administracion') as category,
             trim(x.value ->> 'titulo') as title,
             coalesce((x.value ->> 'no_negociable')::boolean, false) as mandatory,
             case when p_key_time is null then null
                  -- lo que se pide antes del evento nunca vence después del tope
                  when coalesce((x.value ->> 'plazo_dias')::int, 0) <= 0
                    then least(p_key_time + make_interval(days => coalesce((x.value ->> 'plazo_dias')::int, 0)), v_cap)
                  else p_key_time + make_interval(days => (x.value ->> 'plazo_dias')::int) end as due,
             x.ordinality as ord
        from jsonb_array_elements(p_template -> 'documentos') with ordinality x
       where coalesce(trim(x.value ->> 'titulo'), '') <> ''
    ) d;
end $$;

-- Una vez: los documentos pendientes que nacieron vencidos pasan a urgentes y su alerta de «vencido» se levanta.
do $$
declare r record;
begin
  for r in
    select q.id, q.event_id, e.starts_at
      from event_requirements q join events e on e.id = q.event_id
     where q.status = 'pending' and q.due_at is not null and q.due_at < e.created_at + interval '48 hours'
       and e.status <> 'closed' and q.due_at < now()
  loop
    update event_requirements set due_at = public._requirement_floor(r.starts_at), urgent = true, pressure_mark = null
     where id = r.id;
    if to_regprocedure('public._auto_resolve(uuid, text, uuid, text, uuid)') is not null then
      perform public._auto_resolve(r.event_id, 'documento_pendiente', r.id,
        'El documento nació con su plazo ya pasado: ahora es urgente, con un plazo nuevo.', null);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Del casting aprobado al Personal
-- ---------------------------------------------------------------------------

create or replace function public._casting_to_personal() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_person people;
begin
  if new.group_key <> 'casting' or new.person_id is null or new.removed_at is not null then return new; end if;
  if new.status <> 'approved' or old.status is not distinct from new.status then return new; end if;
  select * into v_person from people where id = new.person_id;
  if not found then return new; end if;
  insert into event_people (event_id, person_id, role, created_by)
  values (new.event_id, new.person_id,
          coalesce(nullif(trim(coalesce(new.detail, '')), ''), v_person.default_role, 'Casting'), new.decided_by)
  on conflict (event_id, person_id) do nothing;
  if found then
    perform public._log(new.event_id, 'planning_updated',
      format('%s pasó al Personal del evento: fue aprobado en el casting (%s).', v_person.full_name, new.code),
      1, 'person', new.person_id, jsonb_build_object('from', 'casting', 'approval', new.id), false, new.decided_by);
  end if;
  return new;
end $$;

drop trigger if exists event_approvals_to_personal on event_approvals;
create trigger event_approvals_to_personal after update of status on event_approvals
  for each row execute function public._casting_to_personal();

-- ---------------------------------------------------------------------------
-- 6 · Desglose guardado en el evento y hoja de ruta desde el brief
-- ---------------------------------------------------------------------------

create table if not exists event_breakdowns (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  items       jsonb not null check (jsonb_typeof(items) = 'array'),
  item_count  int not null,
  file_path   text,
  file_name   text,
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now(),
  applied_at  timestamptz,
  applied_by  uuid references profiles(id)
);
create index if not exists event_breakdowns_event_idx on event_breakdowns (event_id, created_at desc);

alter table event_breakdowns enable row level security;
drop policy if exists event_breakdowns_read on event_breakdowns;
create policy event_breakdowns_read on event_breakdowns for select to authenticated
  using (public.can_see_budget_lines(event_id));
grant select on event_breakdowns to authenticated;
grant all on event_breakdowns to service_role;

alter table event_budget_lines add column if not exists breakdown_code text;

create or replace function public.save_breakdown(p_event uuid, p_items jsonb, p_file_path text default null, p_file_name text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_id uuid; v_n int;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'El desglose lo maneja el backend.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'El desglose no tiene ítems.' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(p_items);
  if v_n > 600 then
    raise exception 'El desglose tiene demasiados ítems.' using errcode = '22023';
  end if;
  if p_file_path is not null and split_part(p_file_path, '/', 1) <> p_event::text then
    raise exception 'El archivo no es de este evento.' using errcode = '22023';
  end if;
  insert into event_breakdowns (event_id, items, item_count, file_path, file_name, created_by)
  values (p_event, p_items, v_n, nullif(trim(coalesce(p_file_path, '')), ''), nullif(trim(coalesce(p_file_name, '')), ''), v_me)
  returning id into v_id;
  perform public._log(p_event, 'planning_updated',
    format('%s generó el desglose para cotizar (%s ítems). Quedó guardado en el evento.', public._actor_name(v_me), v_n),
    1, 'breakdown', v_id, jsonb_build_object('items', v_n), false, v_me);
  return v_id;
end $$;

-- Pasa los ítems del desglose a las partidas del presupuesto, a costo 0 («por cotizar»). No repite los que ya están.
create or replace function public.apply_breakdown_to_budget(p_breakdown uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  b event_breakdowns;
  it jsonb;
  v_n int := 0;
  v_code text;
  v_qty numeric;
begin
  select * into b from event_breakdowns where id = p_breakdown;
  if not found then
    raise exception 'Ese desglose no existe.' using errcode = '22023';
  end if;
  perform public._require_team(b.event_id);
  if not public.is_event_backend(b.event_id) then
    raise exception 'El presupuesto lo maneja el backend.' using errcode = '42501';
  end if;
  for it in select value from jsonb_array_elements(b.items) loop
    v_code := nullif(trim(coalesce(it ->> 'codigo', '')), '');
    if coalesce(trim(it ->> 'item'), '') = '' then continue; end if;
    if v_code is not null and exists (select 1 from event_budget_lines where event_id = b.event_id and breakdown_code = v_code) then
      continue;
    end if;
    v_qty := greatest(coalesce(nullif(it ->> 'cantidad', '')::numeric, 1), 0.01)
           * greatest(coalesce(nullif(it ->> 'dias', '')::numeric, 1), 1);
    insert into event_budget_lines (event_id, concept_key, title, quantity, unit_cost, breakdown_code)
    values (b.event_id, nullif(it ->> 'rubro', ''),
            left(trim(it ->> 'item') || coalesce(' · ' || nullif(trim(coalesce(it ->> 'unidad', '')), ''), ''), 200),
            least(v_qty, 99999999), 0, v_code);
    v_n := v_n + 1;
  end loop;
  update event_breakdowns set applied_at = now(), applied_by = v_me where id = b.id;
  perform public._log(b.event_id, 'planning_updated',
    format('%s pasó el desglose al presupuesto: %s partidas por cotizar.', public._actor_name(v_me), v_n),
    1, 'breakdown', b.id, jsonb_build_object('lines', v_n), false, v_me);
  return v_n;
end $$;

-- Reemplaza la hoja de ruta por la propuesta (de la IA, confirmada por el backend). Solo antes de empezar.
-- p_items: [{ "titulo", "inicio_min", "duracion_min", "clave", "visible_cliente" }], minutos desde la hora clave.
create or replace function public.replace_route_from_proposal(p_event uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  e events;
  it jsonb;
  v_i int := 0;
  v_start timestamptz;
  v_end timestamptz;
  v_last timestamptz;
  r record;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'La hoja de ruta la reemplaza el backend.' using errcode = '42501';
  end if;
  select * into e from events where id = p_event for update;
  if e.starts_at is null then
    raise exception 'El evento no tiene hora clave.' using errcode = '22023';
  end if;
  if exists (select 1 from route_items where event_id = p_event and actual_start is not null) then
    raise exception 'La hoja de ruta ya empezó: los cambios van por «Registrar un cambio».' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) < 2 or jsonb_array_length(p_items) > 80 then
    raise exception 'La propuesta debe tener entre 2 y 80 actividades.' using errcode = '22023';
  end if;

  -- Lo que ya tiene historia (evidencias, cambios, momentos) se cancela; lo demás se quita.
  for r in select id from route_items where event_id = p_event loop
    if exists (select 1 from evidences where route_item_id = r.id)
       or exists (select 1 from change_requests where item_id = r.id)
       or exists (select 1 from critical_moments where route_item_id = r.id)
       or exists (select 1 from route_dependencies where item_id = r.id or depends_on_id = r.id) then
      update route_items set status = 'cancelled' where id = r.id;
    else
      delete from route_items where id = r.id;
    end if;
  end loop;

  v_last := e.starts_at;
  for it in select value from jsonb_array_elements(p_items) loop
    v_i := v_i + 1;
    if coalesce(trim(it ->> 'titulo'), '') = '' then
      raise exception 'La actividad % no tiene título.', v_i using errcode = '22023';
    end if;
    v_start := e.starts_at + make_interval(mins => greatest(least(coalesce((it ->> 'inicio_min')::int, 0), 20160), -20160));
    v_end := v_start + make_interval(mins => greatest(least(coalesce((it ->> 'duracion_min')::int, 30), 1440), 0));
    v_last := greatest(v_last, v_end);
    insert into route_items (event_id, title, planned_start, planned_end, current_start, current_end,
                             is_milestone, visible_to_viewer, sort_order)
    values (p_event, left(trim(it ->> 'titulo'), 160), v_start, v_end, v_start, v_end,
            coalesce((it ->> 'clave')::boolean, false), coalesce((it ->> 'visible_cliente')::boolean, true), v_i);
  end loop;
  update events set ends_at = v_last where id = p_event;
  perform public._log(p_event, 'route_published',
    format('%s reemplazó la hoja de ruta por la propuesta desde el brief (%s actividades).', public._actor_name(v_me), v_i),
    1, 'event', p_event, jsonb_build_object('items', v_i, 'source', 'ia'), false, v_me);
  return v_i;
end $$;

-- ---------------------------------------------------------------------------
-- 7 · Una sola entrada de cambios y red flags por correo
-- ---------------------------------------------------------------------------

alter table emergency_changes add column if not exists source_kind text;
alter table emergency_changes add column if not exists evidence_id uuid references evidences(id) on delete set null;

-- p_type: la clave de config/ultimo-minuto.json (permiso, personal, pago, tecnico, locacion, otro).
-- p_change_kind: persona, proveedor, horario, locacion u otro. El servidor clasifica la urgencia con la hora del evento.
create or replace function public.register_change(
  p_event uuid, p_type text, p_label text, p_change_kind text, p_note text,
  p_file_path text default null, p_sha256 text default null, p_captured_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_note text := nullif(regexp_replace(trim(coalesce(p_note, '')), '\s+', ' ', 'g'), '');
  v_label text := nullif(trim(coalesce(p_label, '')), '');
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
  v_hours numeric;
  v_window text;
  v_wlabel text;
  v_level int;
  v_ev uuid;
  v_id uuid;
begin
  perform public._require_team(p_event);
  if p_type is null or p_type !~ '^[a-z][a-z0-9-]{1,30}$' or v_label is null or length(v_label) > 60 then
    raise exception 'Elige qué cambia.' using errcode = '22023';
  end if;
  if coalesce(p_change_kind, '') not in ('persona', 'proveedor', 'horario', 'locacion', 'otro') then
    raise exception 'Elige qué cambia.' using errcode = '22023';
  end if;
  if v_note is null then
    raise exception 'Cuenta en una línea qué cambió.' using errcode = '22023';
  end if;
  if length(v_note) > 500 then
    raise exception 'La nota es muy larga.' using errcode = '22023';
  end if;

  select round(extract(epoch from (starts_at - now())) / 3600.0, 1) into v_hours from events where id = p_event;
  v_window := case when v_hours is null or v_hours > 48 then 'con_tiempo'
                   when v_hours > 24 then '48h' when v_hours > 2 then '24h' else 'ultimo_minuto' end;
  v_wlabel := case v_window when 'con_tiempo' then 'con tiempo' when '48h' then '48 h antes'
                            when '24h' then '24 h antes' else 'último minuto' end;
  v_level := case v_window when '48h' then 1 when '24h' then 2 when 'ultimo_minuto' then 3 end;

  if v_path is not null then
    v_ev := public.add_evidence(
      p_event => p_event,
      p_kind => (case when v_path ~* '\.(jpe?g|png|webp|heic|heif|gif)$' then 'photo' else 'document' end)::evidence_kind,
      p_file_path => v_path, p_note => format('%s: %s', v_label, v_note), p_sha256 => p_sha256,
      p_captured_at => p_captured_at, p_visible => false);
    update evidences set tag = 'ultimo_minuto' where id = v_ev;
  end if;

  insert into emergency_changes (event_id, kind, time_window, title, detail, hours_before, created_by, source_kind, evidence_id)
  values (p_event, p_change_kind, v_window, left(format('%s: %s', v_label, v_note), 160), v_note, v_hours, v_me, p_type, v_ev)
  returning id into v_id;

  if v_level is not null then
    perform public._raise_alert(p_event, v_level, null, format('Cambio %s · %s', v_wlabel, v_label),
      v_note, 'emergency_change', v_id, v_me);
  end if;
  perform public._log(p_event, 'emergency_change',
    format('%s registró un cambio (%s) · %s: %s%s', public._actor_name(v_me), v_wlabel, v_label, v_note,
           case when v_ev is null then '' else ', con comprobante' end),
    coalesce(v_level, 1), 'emergency_change', v_id,
    jsonb_build_object('kind', p_change_kind, 'type', p_type, 'window', v_window, 'hours_before', v_hours, 'with_file', v_ev is not null),
    false, v_me);
  return jsonb_build_object('id', v_id, 'window', v_window);
end $$;

-- Correo de red flags: la base llama a la app (/api/avisos) con una clave compartida. Sin clave o sin pg_net, no hace nada.
create table if not exists app_settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
alter table app_settings enable row level security;   -- sin políticas: nadie la lee desde la app
revoke all on app_settings from anon, authenticated;
grant all on app_settings to service_role;

create table if not exists alert_emails (
  alert_id   uuid primary key references alerts(id) on delete cascade,
  level      int not null,
  recipients int not null,
  request_id bigint,
  sent_at    timestamptz not null default now()
);
alter table alert_emails enable row level security;
revoke all on alert_emails from anon, authenticated;
grant all on alert_emails to service_role;

create or replace function public._alerts_email() returns trigger
language plpgsql security definer set search_path = public, auth as $$
declare
  v_url text := (select value from app_settings where key = 'avisos_url');
  v_secret text := (select value from app_settings where key = 'avisos_secret');
  v_to text[];
  v_event events;
  v_request bigint;
begin
  if new.level < 4 or new.status = 'resolved' then return new; end if;
  if tg_op = 'UPDATE' and old.level >= 4 then return new; end if;
  if v_url is null or v_secret is null or to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is null then
    return new;
  end if;
  if exists (select 1 from alert_emails where alert_id = new.id) then return new; end if;
  select * into v_event from events where id = new.event_id;
  if v_event.archived_at is not null or v_event.design_mode then return new; end if;
  select array_agg(distinct lower(u.email)) into v_to
    from event_members m join auth.users u on u.id = m.profile_id
   where m.event_id = new.event_id and m.role <> 'viewer' and coalesce(m.level, 4) <= 2
     and u.email is not null and (u.banned_until is null or u.banned_until <= now());
  if v_to is null then return new; end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    into v_request
    using v_url,
          jsonb_build_object('event', v_event.name, 'event_id', new.event_id, 'title', new.title, 'body', coalesce(new.detail, ''),
                             'level', new.level, 'to', to_jsonb(v_to)),
          jsonb_build_object('Content-Type', 'application/json', 'x-mando-clave', v_secret);
  insert into alert_emails (alert_id, level, recipients, request_id) values (new.id, new.level, array_length(v_to, 1), v_request)
  on conflict (alert_id) do nothing;
  return new;
exception when others then
  return new;   -- un correo que falla nunca frena la alerta
end $$;

drop trigger if exists alerts_email on alerts;
create trigger alerts_email after insert or update of level on alerts
  for each row execute function public._alerts_email();

-- ---------------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------------

do $$
declare f text;
begin
  foreach f in array array[
    'public._sync_event_status(uuid)', 'public.sync_event_statuses()', 'public._add_admin_to_org_events(uuid, uuid)',
    'public._org_admin_joins_events()', 'public._events_add_org_backends()', 'public._requirement_floor(timestamptz)',
    'public._seed_event_requirements(uuid, jsonb, timestamptz)', 'public._casting_to_personal()', 'public._alerts_email()',
    'public._require_team(uuid)', 'public.run_clock_rules_all()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.my_event_phases()', 'public.start_event(uuid)', 'public.reopen_event(uuid)',
    'public.save_breakdown(uuid, jsonb, text, text)', 'public.apply_breakdown_to_budget(uuid)',
    'public.replace_route_from_proposal(uuid, jsonb)',
    'public.register_change(uuid, text, text, text, text, text, text, timestamptz)',
    'public.can_upload_evidence_file(text)', 'public.evaluate_clock_rules(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

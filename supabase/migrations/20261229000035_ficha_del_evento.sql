-- Pieza 35 · Ficha del evento (decisiones 121 a 126).
--
-- 1. Código interno: cada evento recibe al crearse un código de orden de servicio, OS-AAAAMMDD-HHMM-NNNN,
--    con la fecha y la hora de creación en hora de Lima. Ni el código ni la fecha de creación se pueden cambiar:
--    son la constancia de cuándo nació el evento.
-- 2. Ficha: dirección con coordenadas (para el mapa, Google Maps y Waze), zona horaria del cliente
--    («hora según cliente») y las cuentas oficiales del evento en Instagram, Facebook, TikTok y LinkedIn.
-- 3. Referencias del brief: los documentos del brief guardan una nota (qué tomar de la referencia o lo que dice el audio).

alter type log_kind add value if not exists 'event_details_updated';

begin;

-- ---------------------------------------------------------------------------
-- 1 · Código interno, inmutable
-- ---------------------------------------------------------------------------

create sequence if not exists event_service_code_seq;

alter table events add column if not exists service_code text;
alter table events add column if not exists client_timezone text
  check (client_timezone is null or length(client_timezone) between 3 and 64);
alter table events add column if not exists social_accounts jsonb not null default '{}'::jsonb;
alter table events add column if not exists latitude double precision check (latitude is null or latitude between -90 and 90);
alter table events add column if not exists longitude double precision check (longitude is null or longitude between -180 and 180);

create or replace function public._service_code(p_created timestamptz, p_n bigint) returns text
language sql immutable set search_path = public as $$
  select 'OS-' || to_char(p_created at time zone 'America/Lima', 'YYYYMMDD-HH24MI') || '-' || lpad(p_n::text, 4, '0')
$$;

-- Los eventos que ya existen reciben su código en el orden en que se crearon.
do $$
declare r record;
begin
  for r in select id, created_at from events where service_code is null order by created_at, id loop
    update events set service_code = public._service_code(r.created_at, nextval('event_service_code_seq')) where id = r.id;
  end loop;
end $$;

create unique index if not exists events_service_code_key on events (service_code);

create or replace function public._events_service_code() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    -- La hora la pone el servidor: es la constancia de cuándo se creó el evento.
    new.created_at := now();
    new.service_code := public._service_code(new.created_at, nextval('event_service_code_seq'));
    return new;
  end if;
  if new.service_code is distinct from old.service_code or new.created_at is distinct from old.created_at then
    raise exception 'El código interno y la fecha de creación del evento no se pueden cambiar.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists events_service_code on events;
create trigger events_service_code before insert or update on events
  for each row execute function public._events_service_code();

alter table events alter column service_code set not null;

-- ---------------------------------------------------------------------------
-- 2 · Ficha: dirección, mapa, hora del cliente y cuentas oficiales
-- ---------------------------------------------------------------------------

-- p_social: {"instagram": "marca", "facebook": "Marca", "tiktok": "marca", "linkedin": "company/marca"}; la app ya las limpió.
create or replace function public.set_event_details(
  p_event uuid, p_address text, p_lat double precision, p_lng double precision, p_client_tz text, p_social jsonb
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_address text := left(nullif(trim(coalesce(p_address, '')), ''), 300);
  v_tz text := nullif(trim(coalesce(p_client_tz, '')), '');
  v_social jsonb := '{}'::jsonb;
  k text;
  v text;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'La ficha del evento la completa el backend.' using errcode = '42501';
  end if;
  if (p_lat is null) <> (p_lng is null) then
    raise exception 'La ubicación necesita latitud y longitud.' using errcode = '22023';
  end if;
  if p_lat is not null and (abs(p_lat) > 90 or abs(p_lng) > 180) then
    raise exception 'Esa ubicación no existe en el mapa.' using errcode = '22023';
  end if;
  if v_tz is not null and not exists (select 1 from pg_timezone_names where name = v_tz) then
    raise exception 'La zona horaria del cliente no es válida.' using errcode = '22023';
  end if;
  if p_social is not null and jsonb_typeof(p_social) = 'object' then
    for k, v in select key, value from jsonb_each_text(p_social) loop
      if k not in ('instagram', 'facebook', 'tiktok', 'linkedin') then
        raise exception 'Red social desconocida: %.', k using errcode = '22023';
      end if;
      v := nullif(trim(coalesce(v, '')), '');
      if v is null then continue; end if;
      if v !~ '^[A-Za-z0-9._%/-]{1,110}$' then
        raise exception 'La cuenta de % no es válida.', k using errcode = '22023';
      end if;
      v_social := v_social || jsonb_build_object(k, v);
    end loop;
  end if;

  update events
     set venue_address = v_address, latitude = p_lat, longitude = p_lng,
         client_timezone = v_tz, social_accounts = v_social
   where id = p_event;

  perform public._log(p_event, 'event_details_updated',
    format('%s actualizó la ficha del evento (dirección, mapa, hora del cliente y cuentas oficiales).', public._actor_name(v_me)),
    1, 'event', p_event,
    jsonb_build_object('address', v_address, 'lat', p_lat, 'lng', p_lng, 'client_timezone', v_tz, 'social', v_social),
    false, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Referencias del brief con su nota
-- ---------------------------------------------------------------------------

alter table brief_documents add column if not exists note text check (note is null or length(note) <= 4000);

-- Igual que add_brief_document, con la nota de la referencia (qué tomar de la imagen o qué dice el audio).
create or replace function public.add_brief_document(p_event uuid, p_path text, p_name text, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  v_id := public.add_brief_document(p_event, p_path, p_name);
  update brief_documents set note = left(nullif(trim(coalesce(p_note, '')), ''), 4000) where id = v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Permisos y registro de piezas
-- ---------------------------------------------------------------------------

revoke execute on function public._service_code(timestamptz, bigint) from public, anon, authenticated;
revoke execute on function public._events_service_code() from public, anon, authenticated;
revoke execute on function public.set_event_details(uuid, text, double precision, double precision, text, jsonb) from public, anon;
grant execute on function public.set_event_details(uuid, text, double precision, double precision, text, jsonb) to authenticated, service_role;
revoke execute on function public.add_brief_document(uuid, text, text, text) from public, anon;
grant execute on function public.add_brief_document(uuid, text, text, text) to authenticated, service_role;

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
    (35, 'Ficha del evento',                  public._has_column('events', 'service_code'))
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

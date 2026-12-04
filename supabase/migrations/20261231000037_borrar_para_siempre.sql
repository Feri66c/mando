-- Pieza 37 · Borrar para siempre desde la papelera (decisión 129).
--
-- El backend puede borrar para siempre los eventos que ya están en la papelera: uno por uno o varios a la vez.
-- Es lo único que puede tocar la bitácora, los cambios de emergencia y las versiones del minuto a minuto, y solo
-- para el evento que se está borrando en esa misma transacción. Antes de borrar queda una constancia en
-- deleted_events, que no se edita ni se borra: código interno, nombre, quién lo borró, cuándo, cuántas entradas
-- tenía la bitácora y su huella (sha256). Así el «seguro» del código interno sigue en pie aunque el evento ya no exista.

begin;

create table if not exists deleted_events (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  event_id         uuid not null unique,
  service_code     text,
  name             text not null,
  event_type       text,
  event_created_at timestamptz,
  archived_reason  text,
  deleted_by       uuid references profiles(id) on delete set null,
  deleted_by_name  text,
  deleted_at       timestamptz not null default now(),
  log_count        int not null default 0,
  log_hash         text,
  evidence_count   int not null default 0
);
create index if not exists deleted_events_org on deleted_events (organization_id, deleted_at desc);

alter table deleted_events enable row level security;
drop policy if exists deleted_events_read on deleted_events;
create policy deleted_events_read on deleted_events for select to authenticated using (public.is_org_member(organization_id));
revoke insert, update, delete, truncate on deleted_events from anon, authenticated;
grant select on deleted_events to authenticated;

create or replace function public._forbid_deleted_events_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'La constancia de un evento borrado no se edita ni se borra.' using errcode = '42501';
end $$;
drop trigger if exists deleted_events_no_update on deleted_events;
create trigger deleted_events_no_update before update or delete on deleted_events
  for each row execute function public._forbid_deleted_events_mutation();

-- ¿Se está borrando para siempre este evento, en esta misma transacción?
create or replace function public._purging(p_event uuid) returns boolean
language sql stable as $$
  select coalesce(current_setting('mando.purge_event', true), '') = p_event::text
$$;

-- Las tres guardas de «no se edita ni se borra» dejan pasar solo el borrado del evento que se purga.
create or replace function public.forbid_log_mutation() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and public._purging(old.event_id) then return old; end if;
  raise exception 'La bitácora no se edita ni se borra. Registra una corrección.';
end $$;

create or replace function public._forbid_emergency_mutation() returns trigger
language plpgsql as $$
begin
  if public._purging(old.event_id) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  raise exception 'Los cambios de emergencia no se editan ni se borran.' using errcode = '42501';
end $$;

create or replace function public._route_versions_guard() returns trigger
language plpgsql as $$
begin
  if public._purging(old.event_id) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' or new.snapshot is distinct from old.snapshot or new.version is distinct from old.version
     or new.event_id is distinct from old.event_id or new.created_at is distinct from old.created_at then
    raise exception 'Las versiones del minuto a minuto no se editan ni se borran.' using errcode = '42501';
  end if;
  return new;
end $$;

-- Borra para siempre eventos que están en la papelera. p_confirm tiene que ser «ELIMINAR».
create or replace function public.purge_events(p_events uuid[], p_confirm text) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_ids uuid[];
  v_id uuid;
  e events%rowtype;
  v_count int := 0;
  v_logs int;
  v_hash text;
  v_evid int;
begin
  if v_me is null then raise exception 'Tu sesión terminó.' using errcode = '42501'; end if;
  if coalesce(upper(trim(p_confirm)), '') <> 'ELIMINAR' then
    raise exception 'Para borrar para siempre escribe ELIMINAR.' using errcode = '22023';
  end if;
  select array_agg(distinct x) into v_ids from unnest(coalesce(p_events, '{}'::uuid[])) as x where x is not null;
  if v_ids is null then raise exception 'Elige al menos un evento.' using errcode = '22023'; end if;
  if cardinality(v_ids) > 100 then raise exception 'Hasta 100 eventos por vez.' using errcode = '22023'; end if;

  -- Primero se revisan todos: o se borran todos los elegidos, o ninguno.
  foreach v_id in array v_ids loop
    select * into e from events where id = v_id for update;
    if not found or not public.is_event_backend(v_id) then
      raise exception 'Solo el productor general del evento puede borrarlo para siempre.' using errcode = '42501';
    end if;
    if e.archived_at is null then
      raise exception '«%» no está en la papelera. Elimínalo primero; después se borra para siempre.', e.name using errcode = '22023';
    end if;
  end loop;

  foreach v_id in array v_ids loop
    select * into e from events where id = v_id;
    select count(*)::int,
           encode(extensions.digest(coalesce(string_agg(id::text || '|' || at::text || '|' || kind::text || '|' || summary, E'\n' order by id), ''), 'sha256'), 'hex')
      into v_logs, v_hash
      from log_entries where event_id = v_id;
    select count(*)::int into v_evid from evidences where event_id = v_id;

    insert into deleted_events (organization_id, event_id, service_code, name, event_type, event_created_at,
                                archived_reason, deleted_by, deleted_by_name, log_count, log_hash, evidence_count)
    values (e.organization_id, v_id, e.service_code, e.name, e.event_type, e.created_at,
            e.archived_reason, v_me, public._actor_name(v_me), v_logs, v_hash, v_evid);

    -- Los archivos del evento (fotos, documentos, referencias). Si el almacenamiento no deja, quedan sin dueño y nadie los ve.
    if to_regclass('storage.objects') is not null then
      begin
        perform set_config('storage.allow_delete_query', 'true', true);
        execute 'delete from storage.objects where bucket_id = $1 and name like $2' using 'evidences', v_id::text || '/%';
      exception when others then
        null;
      end;
    end if;

    perform set_config('mando.purge_event', v_id::text, true);
    delete from emergency_changes where event_id = v_id;
    delete from route_versions where event_id = v_id;
    delete from log_entries where event_id = v_id;
    delete from events where id = v_id;
    perform set_config('mando.purge_event', '', true);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

revoke execute on function public.purge_events(uuid[], text) from public, anon;
grant execute on function public.purge_events(uuid[], text) to authenticated, service_role;
revoke execute on function public._purging(uuid) from public, anon, authenticated;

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
    (37, 'Borrar para siempre',               public._has_function('purge_events'))
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

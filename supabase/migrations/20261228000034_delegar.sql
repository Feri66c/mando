-- MANDO · Delegar pendientes a un tramitador con un enlace de 48 horas (decisión 119).
--
-- El productor elige algunos pendientes (documentos del expediente o alertas abiertas) y se los pasa por
-- WhatsApp a quien los va a tramitar. Esa persona no necesita cuenta: abre el enlace, ve solo esas tareas y
-- sube cada archivo. Lo que sube llega al productor «Por aprobar». Al aprobarlo, el documento entra al
-- expediente o la alerta se levanta con esa evidencia, y la bitácora dice quién lo subió y quién lo aprobó.
--
-- Seguridad: el enlace lleva una clave al azar que la base guarda solo como huella (sha-256). Sin la clave
-- no se ve nada; con la clave solo se ven y se suben esas tareas, y solo hasta que vence o se anula.
-- Nada se borra: lo rechazado queda anotado y el tramitador puede volver a subirlo.

alter type log_kind add value if not exists 'delegation_updated';

begin;

create table if not exists delegations (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  token_hash  text not null unique,
  helper_name text not null check (length(trim(helper_name)) between 1 and 80),
  expires_at  timestamptz not null,
  created_by  uuid not null references profiles(id),
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  revoked_by  uuid references profiles(id)
);
create index if not exists delegations_event_idx on delegations (event_id, expires_at);

create table if not exists delegation_items (
  id             uuid primary key default gen_random_uuid(),
  delegation_id  uuid not null references delegations(id) on delete cascade,
  event_id       uuid not null references events(id) on delete cascade,
  kind           text not null check (kind in ('requirement', 'alert')),
  requirement_id uuid references event_requirements(id) on delete cascade,
  alert_id       uuid references alerts(id) on delete cascade,
  title          text not null,
  detail         text,
  due_at         timestamptz,
  status         text not null default 'pending' check (status in ('pending', 'submitted', 'approved', 'rejected')),
  file_path      text,
  file_name      text,
  sha256         text,
  helper_note    text,
  submitted_at   timestamptz,
  reviewed_by    uuid references profiles(id),
  reviewed_at    timestamptz,
  review_note    text,
  sort_order     int not null default 0,
  check ((kind = 'requirement') = (requirement_id is not null)),
  check ((kind = 'alert') = (alert_id is not null))
);
create index if not exists delegation_items_delegation_idx on delegation_items (delegation_id, sort_order);
create index if not exists delegation_items_event_idx on delegation_items (event_id, status);

-- Solo el equipo ve las delegaciones de su evento. Nadie escribe directo: todo pasa por las funciones de abajo.
alter table delegations enable row level security;
alter table delegation_items enable row level security;
drop policy if exists delegations_read on delegations;
create policy delegations_read on delegations for select to authenticated using (public.is_event_team(event_id));
drop policy if exists delegation_items_read on delegation_items;
create policy delegation_items_read on delegation_items for select to authenticated using (public.is_event_team(event_id));
revoke all on delegations, delegation_items from anon, authenticated;
grant select (id, event_id, helper_name, expires_at, created_by, created_at, revoked_at, revoked_by) on delegations to authenticated;
grant select on delegation_items to authenticated;

-- Huella de la clave del enlace.
create or replace function public._delegation_hash(p_token text) returns text
language sql immutable set search_path = public as $$
  select encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
$$;
revoke execute on function public._delegation_hash(text) from public, anon, authenticated;

-- Quién puede revisar lo que llega: quien delegó, o los niveles 1 y 2 del evento.
create or replace function public._can_review_delegation(p_delegation delegations) returns boolean
language sql stable security definer set search_path = public as $$
  select p_delegation.created_by = auth.uid()
      or public.is_event_backend(p_delegation.event_id)
      or exists (select 1 from event_members m
                 where m.event_id = p_delegation.event_id and m.profile_id = auth.uid()
                   and m.role <> 'viewer' and coalesce(m.level, 4) <= 2)
$$;
revoke execute on function public._can_review_delegation(delegations) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 1 · El productor delega
-- ---------------------------------------------------------------------------
create or replace function public.create_delegation(
  p_event uuid, p_helper text, p_requirements uuid[] default '{}', p_alerts uuid[] default '{}'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_level smallint;
  v_helper text := nullif(trim(coalesce(p_helper, '')), '');
  v_reqs uuid[] := coalesce(p_requirements, '{}');
  v_alerts uuid[] := coalesce(p_alerts, '{}');
  v_token text;
  v_id uuid;
  v_expires timestamptz := now() + interval '48 hours';
  v_tz text;
  r event_requirements;
  a alerts;
  v_busy text;
  v_order int := 0;
  v_titles text[] := '{}';
begin
  perform public._require_team(p_event);
  v_level := public._my_level(p_event);
  if v_helper is null then
    raise exception 'Escribe el nombre de quien va a tramitar.' using errcode = '22023';
  end if;
  if length(v_helper) > 80 then
    raise exception 'El nombre es muy largo.' using errcode = '22023';
  end if;
  if cardinality(v_reqs) + cardinality(v_alerts) = 0 then
    raise exception 'Elige al menos un pendiente para delegar.' using errcode = '22023';
  end if;
  if cardinality(v_reqs) + cardinality(v_alerts) > 20 then
    raise exception 'Delega hasta 20 pendientes por enlace.' using errcode = '22023';
  end if;
  if cardinality(v_alerts) > 0 and v_level > 2 then
    raise exception 'Las alertas las delegan los niveles 1 y 2.' using errcode = '42501';
  end if;

  v_token := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/', '-_');
  insert into delegations (event_id, token_hash, helper_name, expires_at, created_by)
    values (p_event, public._delegation_hash(v_token), v_helper, v_expires, v_me)
    returning id into v_id;

  for r in select * from event_requirements where id = any (v_reqs) order by due_at nulls last, sort_order loop
    if r.event_id <> p_event then
      raise exception 'Ese documento no es de este evento.' using errcode = '22023';
    end if;
    if r.status <> 'pending' then
      raise exception '«%» ya no está pendiente.', r.title using errcode = '22023';
    end if;
    if r.owner_id is not null and r.owner_id <> v_me and not public.is_event_backend(p_event) then
      raise exception '«%» está a cargo de %. Solo esa persona (o el backend) lo delega.', r.title, public._actor_name(r.owner_id) using errcode = '42501';
    end if;
    select d.helper_name into v_busy from delegation_items i join delegations d on d.id = i.delegation_id
      where i.requirement_id = r.id and i.status in ('pending', 'submitted', 'rejected')
        and d.revoked_at is null and d.expires_at > now() and d.id <> v_id
      limit 1;
    if v_busy is not null then
      raise exception '«%» ya está delegado a %. Anula ese enlace primero.', r.title, v_busy using errcode = '22023';
    end if;
    insert into delegation_items (delegation_id, event_id, kind, requirement_id, title, detail, due_at, sort_order)
      values (v_id, p_event, 'requirement', r.id, r.title,
              case when r.mandatory then 'Requisito no negociable.' end, r.due_at, v_order);
    v_order := v_order + 1;
    v_titles := v_titles || r.title;
  end loop;

  for a in select * from alerts where id = any (v_alerts) order by level desc, raised_at loop
    if a.event_id <> p_event then
      raise exception 'Esa alerta no es de este evento.' using errcode = '22023';
    end if;
    if a.status = 'resolved' then
      raise exception '«%» ya está resuelta.', a.title using errcode = '22023';
    end if;
    if a.entity_type = 'requirement' or a.rule_key = 'documentos_por_subir' or a.entity_type = 'delegation_item' then
      raise exception '«%» se resuelve con el documento: delega el documento del expediente.', a.title using errcode = '22023';
    end if;
    select d.helper_name into v_busy from delegation_items i join delegations d on d.id = i.delegation_id
      where i.alert_id = a.id and i.status in ('pending', 'submitted', 'rejected')
        and d.revoked_at is null and d.expires_at > now() and d.id <> v_id
      limit 1;
    if v_busy is not null then
      raise exception '«%» ya está delegada a %. Anula ese enlace primero.', a.title, v_busy using errcode = '22023';
    end if;
    insert into delegation_items (delegation_id, event_id, kind, alert_id, title, detail, sort_order)
      values (v_id, p_event, 'alert', a.id, a.title, a.detail, v_order);
    v_order := v_order + 1;
    v_titles := v_titles || a.title;
  end loop;

  if v_order <> cardinality(v_reqs) + cardinality(v_alerts) then
    raise exception 'Algún pendiente elegido ya no existe. Recarga y vuelve a elegir.' using errcode = '22023';
  end if;

  select timezone into v_tz from events where id = p_event;
  perform public._log(p_event, 'delegation_updated',
    format('%s delegó %s a %s (tramitador), con enlace hasta el %s: %s.',
      public._actor_name(v_me),
      case when v_order = 1 then '1 pendiente' else v_order || ' pendientes' end,
      v_helper, to_char(v_expires at time zone coalesce(v_tz, 'UTC'), 'DD/MM HH24:MI'),
      array_to_string(v_titles, ' · ')),
    1, 'delegation', v_id, jsonb_build_object('helper', v_helper, 'items', v_order, 'expires_at', v_expires), false, v_me);

  return jsonb_build_object('id', v_id, 'token', v_token, 'expires_at', v_expires);
end $$;

-- Anular el enlace: deja de abrir y de aceptar archivos. Lo ya aprobado se queda.
create or replace function public.revoke_delegation(p_delegation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d delegations;
begin
  select * into d from delegations where id = p_delegation for update;
  if not found or not public.is_event_team(d.event_id) then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  if not public._can_review_delegation(d) then
    raise exception 'Solo quien delegó o los niveles 1 y 2 anulan el enlace.' using errcode = '42501';
  end if;
  if d.revoked_at is not null then return; end if;
  update delegations set revoked_at = now(), revoked_by = auth.uid() where id = d.id;
  perform public._log(d.event_id, 'delegation_updated',
    format('%s anuló el enlace de %s.', public._actor_name(auth.uid()), d.helper_name),
    1, 'delegation', d.id, jsonb_build_object('revoked', true), false, auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- 2 · El tramitador, sin cuenta, con la clave del enlace
-- ---------------------------------------------------------------------------
create or replace function public._delegation_by_token(p_token text) returns delegations
language plpgsql stable security definer set search_path = public as $$
declare d delegations;
begin
  if p_token is null or length(p_token) < 16 then
    raise exception 'Este enlace no existe o fue anulado.' using errcode = '42501';
  end if;
  select * into d from delegations where token_hash = public._delegation_hash(p_token);
  if not found or d.revoked_at is not null then
    raise exception 'Este enlace no existe o fue anulado.' using errcode = '42501';
  end if;
  return d;
end $$;
revoke execute on function public._delegation_by_token(text) from public, anon, authenticated;

create or replace function public.delegation_view(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d delegations := public._delegation_by_token(p_token);
  e events;
begin
  select * into e from events where id = d.event_id;
  return jsonb_build_object(
    'id', d.id,
    'event_id', d.event_id,
    'event_name', e.name,
    'timezone', e.timezone,
    'helper', d.helper_name,
    'producer', public._actor_name(d.created_by),
    'expires_at', d.expires_at,
    'expired', d.expires_at <= now() or e.status = 'closed' or e.archived_at is not null,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'kind', i.kind, 'title', i.title, 'detail', i.detail, 'due_at', i.due_at,
        'status', i.status, 'file_name', i.file_name, 'review_note', i.review_note) order by i.sort_order)
      from delegation_items i where i.delegation_id = d.id), '[]'::jsonb));
end $$;

create or replace function public.delegation_submit(
  p_token text, p_item uuid, p_file_path text, p_file_name text default null,
  p_sha256 text default null, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  d delegations := public._delegation_by_token(p_token);
  e events;
  i delegation_items;
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
  v_note text := left(nullif(trim(coalesce(p_note, '')), ''), 1000);
begin
  select * into e from events where id = d.event_id;
  if d.expires_at <= now() then
    raise exception 'El enlace venció. Pide uno nuevo a %.', public._actor_name(d.created_by) using errcode = '42501';
  end if;
  if e.status = 'closed' or e.archived_at is not null then
    raise exception 'El evento ya no recibe archivos.' using errcode = '42501';
  end if;
  select * into i from delegation_items where id = p_item and delegation_id = d.id for update;
  if not found then
    raise exception 'Esa tarea no es de este enlace.' using errcode = '42501';
  end if;
  if i.status = 'approved' then
    raise exception 'Esa tarea ya fue aprobada.' using errcode = '22023';
  end if;
  if v_path is null then
    raise exception 'Sube el archivo.' using errcode = '22023';
  end if;
  if v_path not like d.event_id::text || '/expediente/delegado/' || d.id::text || '/%' then
    raise exception 'El archivo no pertenece a este enlace.' using errcode = '22023';
  end if;

  update delegation_items
    set status = 'submitted', file_path = v_path, file_name = left(nullif(trim(coalesce(p_file_name, '')), ''), 200),
        sha256 = p_sha256, helper_note = v_note, submitted_at = now(), reviewed_by = null, reviewed_at = null, review_note = null
    where id = i.id;

  perform public._log(d.event_id, 'delegation_updated',
    format('%s (tramitador) subió «%s». Espera la aprobación de %s.', d.helper_name, i.title, public._actor_name(d.created_by)),
    1, 'delegation_item', i.id, jsonb_build_object('helper', d.helper_name, 'sha256', p_sha256, 'status', 'submitted'), false, null);
  -- Aviso al productor: llega a su Atención y a su teléfono como cualquier alerta.
  perform public._raise_alert(d.event_id, 2, 'delegacion_por_aprobar',
    format('Por aprobar: %s', i.title),
    format('Lo subió %s con el enlace que le pasaste. Revísalo y apruébalo.', d.helper_name),
    'delegation_item', i.id, null);
end $$;

-- ---------------------------------------------------------------------------
-- 3 · El productor aprueba o pide corregir
-- ---------------------------------------------------------------------------
create or replace function public.review_delegation_item(p_item uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  i delegation_items;
  d delegations;
  r event_requirements;
  a alerts;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into i from delegation_items where id = p_item for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_team(i.event_id);
  select * into d from delegations where id = i.delegation_id;
  if not public._can_review_delegation(d) then
    raise exception 'Aprueba quien delegó o los niveles 1 y 2.' using errcode = '42501';
  end if;
  if i.status <> 'submitted' then
    raise exception 'No hay nada por aprobar en esa tarea.' using errcode = '22023';
  end if;

  if not coalesce(p_approve, false) then
    if v_note is null then
      raise exception 'Escribe qué hay que corregir.' using errcode = '22023';
    end if;
    update delegation_items set status = 'rejected', reviewed_by = v_me, reviewed_at = now(), review_note = left(v_note, 500) where id = i.id;
    perform public._log(i.event_id, 'delegation_updated',
      format('%s pidió corregir «%s» a %s: %s', public._actor_name(v_me), i.title, d.helper_name, v_note),
      1, 'delegation_item', i.id, jsonb_build_object('status', 'rejected'), false, v_me);
    perform public._auto_resolve(i.event_id, 'delegacion_por_aprobar', i.id, 'Se pidió corregir.', v_me);
    return;
  end if;

  if i.kind = 'requirement' then
    select * into r from event_requirements where id = i.requirement_id for update;
    if r.status <> 'pending' then
      raise exception '«%» ya no está pendiente en el expediente.', r.title using errcode = '22023';
    end if;
    if r.owner_id is not null and r.owner_id <> v_me and r.owner_id <> d.created_by and not public.is_event_backend(i.event_id) then
      raise exception 'Este documento está a cargo de %. Solo esa persona (o el backend) lo aprueba.', public._actor_name(r.owner_id) using errcode = '42501';
    end if;
    update event_requirements
      set status = 'done', file_path = i.file_path, file_name = i.file_name, sha256 = i.sha256,
          note = coalesce(i.helper_note, note), done_by = v_me, done_at = now(), sworn_at = now()
      where id = r.id;
    perform public._log(i.event_id, 'requirement_updated',
      format('«%s» llegó por delegación: lo subió %s (tramitador) y %s lo aprobó bajo declaración jurada.',
        r.title, d.helper_name, public._actor_name(v_me)),
      1, 'requirement', r.id,
      jsonb_build_object('status', 'done', 'sha256', i.sha256, 'sworn', true, 'delegated', true, 'helper', d.helper_name), false, v_me);
    perform public._resolve_requirement_alerts(r, 'El documento ya está en el expediente.');
  else
    select * into a from alerts where id = i.alert_id for update;
    if a.status <> 'resolved' then
      insert into evidences (event_id, kind, file_path, note, sha256, alert_id, captured_at, captured_by, visible_to_viewer)
        values (i.event_id, 'document', i.file_path,
                format('Subido por %s (tramitador).%s', d.helper_name, coalesce(' ' || i.helper_note, '')),
                i.sha256, a.id, coalesce(i.submitted_at, now()), v_me, false);
      update alerts set status = 'resolved', resolved_by = v_me, resolved_at = now() where id = a.id;
      perform public._log(i.event_id, 'alert_resolved',
        format('Levantada con evidencia de %s (tramitador): %s. %s la aprobó y responde por lo que informa.',
          d.helper_name, a.title, public._actor_name(v_me)),
        a.level, 'alert', a.id, jsonb_build_object('delegated', true, 'helper', d.helper_name, 'honor', true), a.visible_to_viewer, v_me);
    end if;
  end if;

  update delegation_items set status = 'approved', reviewed_by = v_me, reviewed_at = now(), review_note = v_note where id = i.id;
  perform public._auto_resolve(i.event_id, 'delegacion_por_aprobar', i.id, 'Aprobado.', v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Archivos del enlace
-- ---------------------------------------------------------------------------
-- Ruta: <evento>/expediente/delegado/<delegación>/<archivo>. Se sube sin cuenta mientras el enlace esté vivo.
create or replace function public.can_upload_delegated_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_uuid text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
begin
  if split_part(p_name, '/', 1) !~* v_uuid or split_part(p_name, '/', 2) <> 'expediente'
     or split_part(p_name, '/', 3) <> 'delegado' or split_part(p_name, '/', 4) !~* v_uuid
     or split_part(p_name, '/', 5) = '' or split_part(p_name, '/', 6) <> '' then
    return false;
  end if;
  return exists (
    select 1 from delegations d join events e on e.id = d.event_id
    where d.id = split_part(p_name, '/', 4)::uuid and d.event_id = split_part(p_name, '/', 1)::uuid
      and d.revoked_at is null and d.expires_at > now() and e.status <> 'closed' and e.archived_at is null
      and exists (select 1 from delegation_items i where i.delegation_id = d.id and i.status <> 'approved'));
end $$;

-- Quien revisa ve el archivo antes de aprobarlo.
create or replace function public.can_read_delegated_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare d delegations;
begin
  if split_part(p_name, '/', 2) <> 'expediente' or split_part(p_name, '/', 3) <> 'delegado'
     or split_part(p_name, '/', 4) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  select * into d from delegations where id = split_part(p_name, '/', 4)::uuid and event_id::text = split_part(p_name, '/', 1);
  return found and public.is_event_team(d.event_id) and public._can_review_delegation(d);
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists delegado_files_insert on storage.objects;
    create policy delegado_files_insert on storage.objects for insert to anon, authenticated
      with check (bucket_id = 'evidences' and public.can_upload_delegated_file(name));
    drop policy if exists delegado_files_read on storage.objects;
    create policy delegado_files_read on storage.objects for select to authenticated
      using (bucket_id = 'evidences' and public.can_read_delegated_file(name));
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table delegation_items; exception when duplicate_object then null; end;
  end if;
end $$;

revoke execute on function public.create_delegation(uuid, text, uuid[], uuid[]) from public, anon;
grant execute on function public.create_delegation(uuid, text, uuid[], uuid[]) to authenticated;
revoke execute on function public.revoke_delegation(uuid) from public, anon;
grant execute on function public.revoke_delegation(uuid) to authenticated;
revoke execute on function public.review_delegation_item(uuid, boolean, text) from public, anon;
grant execute on function public.review_delegation_item(uuid, boolean, text) to authenticated;
revoke execute on function public.can_read_delegated_file(text) from public, anon;
grant execute on function public.can_read_delegated_file(text) to authenticated;
-- Lo único que se abre sin cuenta: ver el enlace, subir a su carpeta y entregar.
revoke execute on function public.delegation_view(text) from public;
grant execute on function public.delegation_view(text) to anon, authenticated;
revoke execute on function public.delegation_submit(text, uuid, text, text, text, text) from public;
grant execute on function public.delegation_submit(text, uuid, text, text, text, text) to anon, authenticated;
revoke execute on function public.can_upload_delegated_file(text) from public;
grant execute on function public.can_upload_delegated_file(text) to anon, authenticated;

-- El chequeo de piezas suma la 34.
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
    (34, 'Delegar con enlace',                to_regclass('public.delegation_items') is not null)
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

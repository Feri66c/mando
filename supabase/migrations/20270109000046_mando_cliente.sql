-- Pieza 46 · Mando Cliente (decisión 147).
--
-- MANDO Express pasa a ser el «Mando Cliente»: una vitrina en vivo que solo el productor general (backend) entrega.
--   1. Lo que ve el cliente lo elige el backend: cada foto o entrada de bitácora se puede marcar «Para el cliente» o
--      ocultar (tabla client_picks). Sin marca rige lo de siempre (visible_to_viewer, que decide el sistema). La galería
--      del cliente muestra solo las fotos marcadas. La bitácora sigue sin editarse: la marca vive aparte.
--   2. Una frase de estado opcional para la portada (events.client_headline).
--   3. Dos botones del cliente: «Escribir» y «Comentar o adjuntar referencia». Cada pedido queda en client_requests y
--      enciende una alerta «Cliente pide» para la producción; el cliente ve si está recibido, en atención o resuelto.
--   4. client_view(): todo lo que ve el cliente, en una sola lectura. La usan el cliente y el backend («Ver como
--      cliente»). El productor no la abre: no sabe lo que ve el cliente.
-- Este script no borra nada.

alter type log_kind add value if not exists 'client_pick';
alter type log_kind add value if not exists 'client_request';

begin;

-- ---------------------------------------------------------------------------
-- 1 · Lo que el backend marca «Para el cliente»
-- ---------------------------------------------------------------------------

alter table events add column if not exists client_headline text
  check (client_headline is null or length(client_headline) between 1 and 140);

create table if not exists client_picks (
  event_id  uuid not null references events(id) on delete cascade,
  kind      text not null check (kind in ('evidence', 'log')),
  ref       text not null,                       -- id de la evidencia (uuid) o de la entrada de bitácora (número)
  shown     boolean not null default true,       -- true = «Para el cliente», false = oculta al cliente
  stage     text check (stage in ('antes', 'despues')),   -- antes / después del montaje, solo fotos
  caption   text check (caption is null or length(caption) between 1 and 240),   -- el texto que lee el cliente
  picked_by uuid references profiles(id) on delete set null,
  picked_at timestamptz not null default now(),
  primary key (event_id, kind, ref)
);

alter table client_picks enable row level security;
-- Solo el backend sabe qué se muestra. Nadie escribe directo: pasa por set_client_pick.
drop policy if exists client_picks_read on client_picks;
create policy client_picks_read on client_picks for select to authenticated using (public.is_event_backend(event_id));
revoke insert, update, delete, truncate on client_picks from anon, authenticated;
grant select on client_picks to authenticated;

-- Lo que decide el backend manda; si no dijo nada, lo que decidió el sistema al registrarla.
create or replace function public._client_visible(p_event uuid, p_kind text, p_ref text, p_default boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select shown from client_picks where event_id = p_event and kind = p_kind and ref = p_ref),
                  coalesce(p_default, false))
$$;

-- El cliente ve una evidencia o una entrada de bitácora según esa regla. El equipo, como siempre.
drop policy if exists evidences_read on evidences;
create policy evidences_read on evidences for select to authenticated
  using (public.can_see_scoped(event_id, public._client_visible(event_id, 'evidence', id::text, visible_to_viewer), captured_by, route_item_id));

drop policy if exists log_read on log_entries;
create policy log_read on log_entries for select to authenticated
  using (public.can_see_scoped(event_id, public._client_visible(event_id, 'log', id::text, visible_to_viewer), actor_id,
                               case when entity_type = 'route_item' then entity_id end));

-- Archivos de evidencias: el cliente abre las que puede ver con esa regla.
create or replace function public.can_read_evidence_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  return public.sees_all(v_event)
      or exists (select 1 from evidences ev
                 where ev.file_path = p_name and ev.event_id = v_event
                   and public.can_see_scoped(ev.event_id, public._client_visible(ev.event_id, 'evidence', ev.id::text, ev.visible_to_viewer),
                                             ev.captured_by, ev.route_item_id))
      or (public.is_event_team(v_event)
          and exists (select 1 from event_requirements r
                      where r.file_path = p_name and r.event_id = v_event
                        and (r.owner_id = auth.uid() or r.done_by = auth.uid())));
end $$;

-- Marcar o desmarcar. Solo el backend. Queda en la bitácora (interna).
create or replace function public.set_client_pick(
  p_event uuid, p_kind text, p_ref text, p_on boolean, p_stage text default null, p_caption text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_ref text := trim(coalesce(p_ref, ''));
  v_caption text := nullif(trim(coalesce(p_caption, '')), '');
  v_what text;
begin
  if p_event is null or not public.is_event_backend(p_event) then
    raise exception 'Lo que ve el cliente lo decide el productor general.' using errcode = '42501';
  end if;
  if p_kind not in ('evidence', 'log') then
    raise exception 'Solo se muestran fotos o entradas de la bitácora.' using errcode = '22023';
  end if;
  if p_stage is not null and p_stage not in ('antes', 'despues') then
    raise exception 'La foto es de «antes» o de «después».' using errcode = '22023';
  end if;
  if v_caption is not null and length(v_caption) > 240 then
    raise exception 'El texto para el cliente va hasta 240 letras.' using errcode = '22023';
  end if;
  if p_kind = 'evidence' then
    if v_ref !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or not exists (select 1 from evidences where id = v_ref::uuid and event_id = p_event) then
      raise exception 'Esa evidencia no es de este evento.' using errcode = '22023';
    end if;
    v_what := 'una evidencia';
  else
    if v_ref !~ '^[0-9]{1,18}$' or not exists (select 1 from log_entries where id = v_ref::bigint and event_id = p_event) then
      raise exception 'Esa entrada no es de la bitácora de este evento.' using errcode = '22023';
    end if;
    v_what := 'una entrada de la bitácora';
  end if;

  insert into client_picks (event_id, kind, ref, shown, stage, caption, picked_by)
  values (p_event, p_kind, v_ref, coalesce(p_on, false), case when p_on then p_stage end, case when p_on then v_caption end, v_me)
  on conflict (event_id, kind, ref) do update set shown = excluded.shown, stage = excluded.stage, caption = excluded.caption,
    picked_by = excluded.picked_by, picked_at = now();
  perform public._log(p_event, 'client_pick',
    format('%s %s al cliente %s.', public._actor_name(v_me), case when p_on then 'mostró' else 'ocultó' end, v_what),
    1, 'client_pick', null, jsonb_build_object('kind', p_kind, 'ref', v_ref, 'on', coalesce(p_on, false), 'stage', p_stage), false, v_me);
end $$;

-- La frase de la portada. Vacía = MANDO la arma sola con el avance.
create or replace function public.set_client_headline(p_event uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_text text := nullif(trim(coalesce(p_text, '')), '');
begin
  if p_event is null or not public.is_event_backend(p_event) then
    raise exception 'Lo que ve el cliente lo decide el productor general.' using errcode = '42501';
  end if;
  if v_text is not null and length(v_text) > 140 then
    raise exception 'La frase va hasta 140 letras.' using errcode = '22023';
  end if;
  update events set client_headline = v_text where id = p_event;
  perform public._log(p_event, 'client_pick',
    case when v_text is null then format('%s dejó que MANDO arme la frase del cliente.', public._actor_name(v_me))
         else format('%s cambió la frase del cliente: «%s».', public._actor_name(v_me), v_text) end,
    1, 'event', p_event, jsonb_build_object('headline', v_text), false, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 2 · «Cliente pide»: escribir o adjuntar una referencia
-- ---------------------------------------------------------------------------

create table if not exists client_requests (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references events(id) on delete cascade,
  kind       text not null check (kind in ('mensaje', 'referencia')),
  body       text not null check (length(trim(body)) between 1 and 1000),
  file_path  text,
  file_name  text check (file_name is null or length(file_name) <= 200),
  link       text check (link is null or (length(link) <= 500 and link ~* '^https?://')),
  alert_id   uuid references alerts(id) on delete set null,
  created_by uuid not null references profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists client_requests_event_idx on client_requests (event_id, created_at desc);

alter table client_requests enable row level security;
-- Los ve el cliente del evento y quien ve todo el evento. Se agregan solo con client_ask.
drop policy if exists client_requests_read on client_requests;
create policy client_requests_read on client_requests for select to authenticated
  using (public.sees_all(event_id) or public.my_event_role(event_id) = 'viewer');
revoke insert, update, delete, truncate on client_requests from anon, authenticated;
grant select on client_requests to authenticated;

create or replace function public.client_ask(
  p_event uuid, p_kind text, p_body text, p_file_path text default null, p_file_name text default null, p_link text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_body text := nullif(trim(coalesce(p_body, '')), '');
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
  v_link text := nullif(trim(coalesce(p_link, '')), '');
  v_id uuid;
  v_alert uuid;
  v_title text;
begin
  if p_event is null or coalesce(public.my_event_role(p_event) <> 'viewer', true) then
    raise exception 'Estos botones son del cliente.' using errcode = '42501';
  end if;
  if (select archived_at from events where id = p_event) is not null then
    raise exception 'Este evento ya no recibe pedidos.' using errcode = '42501';
  end if;
  if p_kind not in ('mensaje', 'referencia') then
    raise exception 'Elige «Escribir» o «Adjuntar referencia».' using errcode = '22023';
  end if;
  if v_body is null then
    raise exception 'Escribe qué necesitas.' using errcode = '22023';
  end if;
  if length(v_body) > 1000 then
    raise exception 'El mensaje va hasta 1000 letras.' using errcode = '22023';
  end if;
  if v_path is not null and (split_part(v_path, '/', 1) <> p_event::text or split_part(v_path, '/', 2) <> 'cliente') then
    raise exception 'El archivo no es de este evento.' using errcode = '22023';
  end if;
  if v_link is not null and v_link !~* '^https?://' then
    raise exception 'El enlace tiene que empezar con http:// o https://.' using errcode = '22023';
  end if;

  insert into client_requests (event_id, kind, body, file_path, file_name, link, created_by)
  values (p_event, p_kind, v_body, v_path, nullif(left(trim(coalesce(p_file_name, '')), 200), ''), v_link, v_me)
  returning id into v_id;

  v_title := 'Cliente pide: ' || case when length(v_body) > 90 then left(v_body, 89) || '…' else v_body end;
  v_alert := public._raise_alert(p_event, 2, null, v_title,
    v_body || case when v_path is not null or v_link is not null then E'\n(Adjuntó una referencia.)' else '' end,
    'client_request', v_id, v_me);
  update client_requests set alert_id = v_alert where id = v_id;

  perform public._log(p_event, 'client_request',
    format('%s (cliente) %s: %s', public._actor_name(v_me),
           case p_kind when 'mensaje' then 'escribió' else 'mandó una referencia' end, v_body),
    2, 'client_request', v_id, jsonb_build_object('kind', p_kind, 'file', v_path is not null, 'link', v_link is not null), false, v_me);
  return v_id;
end $$;

-- Archivos de referencia del cliente: <evento>/cliente/<archivo>. Los sube el cliente; los lee él y quien ve todo.
create or replace function public.can_upload_client_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) <> 'cliente' then
    return false;
  end if;
  return coalesce(public.my_event_role(split_part(p_name, '/', 1)::uuid) = 'viewer', false);
end $$;

create or replace function public.can_read_client_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) <> 'cliente' then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  return public.sees_all(v_event) or coalesce(public.my_event_role(v_event) = 'viewer', false);
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Todo lo que ve el cliente, en una lectura
-- ---------------------------------------------------------------------------

create or replace function public.client_view(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_role event_role := public.my_event_role(p_event);
  e events;
begin
  if p_event is null or v_role is null or v_role not in ('viewer', 'backend') then
    raise exception 'La vista del cliente la ven el cliente y el productor general.' using errcode = '42501';
  end if;
  select * into e from events where id = p_event;
  return jsonb_build_object(
    'preview', v_role = 'backend',
    'event', jsonb_build_object(
      'name', e.name, 'status', e.status, 'starts_at', e.starts_at, 'ends_at', e.ends_at, 'timezone', e.timezone,
      'headline', e.client_headline, 'created_at', e.created_at),
    'planning', public._planning_status(p_event),
    'milestones', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'status', i.status,
                                          'starts_at', i.current_start, 'ends_at', i.current_end)
                       order by i.current_start)
      from route_items i
      where i.event_id = p_event and i.is_milestone and i.visible_to_viewer and i.status <> 'cancelled'), '[]'::jsonb),
    'route', (select jsonb_build_object('total', count(*), 'done', count(*) filter (where status = 'done'))
              from route_items where event_id = p_event and visible_to_viewer and status <> 'cancelled'),
    'photos', coalesce((
      select jsonb_agg(x.j order by x.at desc)
      from (select jsonb_build_object('id', ev.id, 'kind', ev.kind, 'file_path', ev.file_path,
                                      'caption', coalesce(cp.caption, ev.note), 'stage', cp.stage, 'at', ev.received_at) as j,
                   ev.received_at as at
            from client_picks cp join evidences ev on ev.id::text = cp.ref and ev.event_id = cp.event_id
            where cp.event_id = p_event and cp.kind = 'evidence' and cp.shown and ev.file_path is not null
            order by ev.received_at desc limit 60) x), '[]'::jsonb),
    'log', coalesce((
      select jsonb_agg(x.j order by x.at desc)
      from (select jsonb_build_object('id', l.id, 'at', l.at, 'text', coalesce(cp.caption, l.summary),
                                      'picked', coalesce(cp.shown, false)) as j, l.at
            from log_entries l
            left join client_picks cp on cp.event_id = l.event_id and cp.kind = 'log' and cp.ref = l.id::text
            where l.event_id = p_event and coalesce(cp.shown, l.visible_to_viewer)
            order by l.at desc limit 80) x), '[]'::jsonb),
    'notices', coalesce((
      select jsonb_agg(x.j order by x.at desc)
      from (select jsonb_build_object('id', n.id, 'kind', n.kind, 'body', n.body, 'at', n.created_at) as j, n.created_at as at
            from client_notices n where n.event_id = p_event order by n.created_at desc limit 50) x), '[]'::jsonb),
    'requests', coalesce((
      select jsonb_agg(x.j order by x.at desc)
      from (select jsonb_build_object('id', r.id, 'kind', r.kind, 'body', r.body, 'file_path', r.file_path,
                                      'file_name', r.file_name, 'link', r.link, 'at', r.created_at,
                                      'status', coalesce(a.status::text, 'open'), 'by', p.full_name) as j,
                   r.created_at as at
            from client_requests r
            left join alerts a on a.id = r.alert_id
            left join profiles p on p.id = r.created_by
            where r.event_id = p_event order by r.created_at desc limit 50) x), '[]'::jsonb),
    'photo_count', (select count(*) from client_picks where event_id = p_event and kind = 'evidence' and shown)
  );
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Permisos, archivos y tiempo real
-- ---------------------------------------------------------------------------

revoke execute on function public._client_visible(uuid, text, text, boolean) from public, anon;
grant execute on function public._client_visible(uuid, text, text, boolean) to authenticated;   -- lo usan las políticas

do $$
declare f text;
begin
  foreach f in array array[
    'public.set_client_pick(uuid, text, text, boolean, text, text)',
    'public.set_client_headline(uuid, text)',
    'public.client_ask(uuid, text, text, text, text, text)',
    'public.client_view(uuid)',
    'public.can_upload_client_file(text)',
    'public.can_read_client_file(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;

  if to_regclass('storage.objects') is not null then
    drop policy if exists cliente_files_insert on storage.objects;
    create policy cliente_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'evidences' and public.can_upload_client_file(name));
    drop policy if exists cliente_files_read on storage.objects;
    create policy cliente_files_read on storage.objects for select to authenticated
      using (bucket_id = 'evidences' and public.can_read_client_file(name));
  end if;

  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table client_notices; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table client_requests; exception when duplicate_object then null; end;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Chequeo de piezas: suma la 46
-- ---------------------------------------------------------------------------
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
    (43, 'Editar precios y rango',            public._has_function('save_cost_estimate')),
    (44, 'Color y portada del evento',        public._has_function('set_event_look')),
    (45, 'Documentos máster',                 to_regclass('public.event_documents') is not null),
    (46, 'Mando Cliente',                     to_regclass('public.client_requests') is not null)
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

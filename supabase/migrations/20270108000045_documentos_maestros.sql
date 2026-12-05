-- Pieza 45 · Documentos máster de producción (decisión 146).
--
-- Tres cajones dentro de cada evento:
--   1. Moldes de rigor: MANDO trae ocho (cargo, actas, derechos de imagen). El productor general ajusta sus cláusulas
--      o suma moldes propios, con su archivo Word o PDF si quiere (tabla doc_templates, por organización).
--   2. Generados: cada documento llenado recibe un número correlativo por organización (CARGO-0007), la hora del
--      servidor, una huella sha256 y las firmas hechas con el dedo. No se edita ni se borra: solo se anula con motivo.
--      Los derechos de imagen guardan para qué se usan y hasta cuándo valen, y avisan antes de vencer.
--   3. Archivo del evento: lo que se sube del día a día, ordenado por tipo (tabla event_files, cubo «documentos»).
-- Todo queda en la bitácora. El cliente (MANDO Express) no ve nada de esto. Este script no borra nada.

alter type log_kind add value if not exists 'document_updated';

begin;

-- ---------------------------------------------------------------------------
-- 1 · Moldes de la organización
-- ---------------------------------------------------------------------------

create table if not exists doc_templates (
  organization_id uuid not null references organizations(id) on delete cascade,
  key             text not null check (key ~ '^[a-z0-9][a-z0-9-]{1,59}$'),
  title           text not null check (length(title) between 2 and 120),
  prefix          text not null check (prefix ~ '^[A-Z]{2,6}$'),
  summary         text,
  clauses         text not null default '' check (length(clauses) <= 20000),
  active          boolean not null default true,
  file_path       text,
  file_name       text,
  updated_by      uuid references profiles(id) on delete set null,
  updated_at      timestamptz not null default now(),
  primary key (organization_id, key)
);

-- Lee los moldes quien es de la organización o del equipo de alguno de sus eventos.
create or replace function public.can_read_org_templates(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (
    public.is_org_member(p_org)
    or exists (select 1 from events e join event_members m on m.event_id = e.id
               where e.organization_id = p_org and m.profile_id = auth.uid() and m.role in ('producer', 'backend')))
$$;

alter table doc_templates enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'doc_templates' and policyname = 'doc_templates_read') then
    create policy doc_templates_read on doc_templates for select to authenticated using (public.can_read_org_templates(organization_id));
  end if;
end $$;

-- Contador de números por organización y prefijo. Solo lo tocan las funciones.
create table if not exists doc_counters (
  organization_id uuid not null references organizations(id) on delete cascade,
  prefix          text not null,
  last_seq        int not null default 0,
  primary key (organization_id, prefix)
);
alter table doc_counters enable row level security;

-- ---------------------------------------------------------------------------
-- 2 · Documentos generados
-- ---------------------------------------------------------------------------

create table if not exists event_documents (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references events(id) on delete cascade,
  organization_id uuid not null references organizations(id) on delete cascade,
  template_key    text not null,
  template_title  text not null,
  prefix          text not null,
  seq             int not null,
  number          text not null,
  data            jsonb not null default '{}'::jsonb,
  items           jsonb not null default '[]'::jsonb,
  body            text not null,
  purpose         text,
  valid_until     date,
  signers         jsonb not null default '[]'::jsonb,
  signatures      jsonb not null default '{}'::jsonb,
  sha256          text not null,
  status          text not null default 'vigente' check (status in ('vigente', 'anulado')),
  annulled_at     timestamptz,
  annulled_by     uuid references profiles(id),
  annul_reason    text,
  created_by      uuid references profiles(id),
  created_at      timestamptz not null default now(),
  unique (organization_id, number)
);
create index if not exists event_documents_event on event_documents (event_id, created_at desc);
create index if not exists event_documents_rights on event_documents (valid_until) where valid_until is not null and status = 'vigente';

alter table event_documents enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'event_documents' and policyname = 'event_documents_read') then
    create policy event_documents_read on event_documents for select to authenticated using (public.is_event_team(event_id));
  end if;
end $$;

-- No se editan ni se borran: solo se firma un espacio vacío o se anula, y eso lo hacen las funciones.
create or replace function public._event_documents_guard() returns trigger
language plpgsql as $$
begin
  if public._purging(old.event_id) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'Un documento generado no se borra: se anula con su motivo.' using errcode = '42501';
  end if;
  if coalesce(current_setting('mando.doc_write', true), '') <> 'on'
     or new.body is distinct from old.body or new.data is distinct from old.data or new.items is distinct from old.items
     or new.number is distinct from old.number or new.sha256 is distinct from old.sha256
     or new.created_at is distinct from old.created_at or new.event_id is distinct from old.event_id
     or new.valid_until is distinct from old.valid_until or new.purpose is distinct from old.purpose then
    raise exception 'Un documento generado no se edita: se anula y se genera otro.' using errcode = '42501';
  end if;
  return new;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'event_documents_guard') then
    create trigger event_documents_guard before update or delete on event_documents
      for each row execute function public._event_documents_guard();
  end if;
end $$;

-- Quién puede generar o firmar: el equipo del evento, fuera de la papelera; con el evento bloqueado, solo el backend.
-- Un evento cerrado sí acepta documentos: la devolución y la conformidad llegan al final.
create or replace function public._require_doc_team(p_event uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare e record;
begin
  if p_event is null or auth.uid() is null or not public.is_event_team(p_event) then
    raise exception 'No tienes permiso para los documentos de este evento.' using errcode = '42501';
  end if;
  select archived_at, blocked_at into e from events where id = p_event;
  if e.archived_at is not null then
    raise exception 'El evento está en la papelera: restáuralo para operar.' using errcode = '42501';
  end if;
  if e.blocked_at is not null and not public.is_event_backend(p_event) then
    raise exception 'El backend bloqueó el evento. Podrás operar cuando lo desbloquee.' using errcode = '42501';
  end if;
end $$;

-- Una firma válida: imagen PNG, no vacía, de tamaño razonable.
create or replace function public._clean_signature(p_sig jsonb, p_by uuid) returns jsonb
language plpgsql immutable as $$
declare v_img text := p_sig->>'image'; v_name text := left(trim(coalesce(p_sig->>'name', '')), 120);
begin
  if v_img is null or v_img !~ '^data:image/png;base64,[A-Za-z0-9+/=]+$' or length(v_img) > 300000 or length(v_img) < 200 then
    raise exception 'La firma no es válida. Firma de nuevo con el dedo.' using errcode = '22023';
  end if;
  if v_name = '' then
    raise exception 'Escribe el nombre de quien firma.' using errcode = '22023';
  end if;
  return jsonb_build_object('name', v_name, 'image', v_img, 'by', p_by,
                            'sha256', encode(extensions.digest(v_img, 'sha256'), 'hex'));
end $$;

-- Derechos de imagen: aviso a 30 días de vencer (nivel 2) y alerta al vencer (nivel 3). Lo vigente o anulado se resuelve.
create or replace function public._check_doc_rights(p_doc uuid) returns void
language plpgsql security definer set search_path = public as $$
declare d event_documents; v_today date; v_days int; v_who text;
begin
  select * into d from event_documents where id = p_doc;
  if not found or d.valid_until is null then return; end if;
  v_today := (now() at time zone coalesce((select timezone from events where id = d.event_id), 'America/Lima'))::date;
  v_days := d.valid_until - v_today;
  v_who := coalesce(nullif(d.data->>'menor_nombre', ''), nullif(d.data->>'titular_nombre', ''), d.template_title);
  if d.status = 'anulado' or v_days > 30 then
    update alerts set status = 'resolved', resolved_at = now()
     where event_id = d.event_id and entity_id = d.id and rule_key in ('image_rights_expiring', 'image_rights_expired') and status <> 'resolved';
    return;
  end if;
  if v_days >= 0 then
    perform public._raise_alert(d.event_id, 2, 'image_rights_expiring',
      format('Derecho de imagen por vencer: %s · %s', d.number, v_who),
      format('Vence el %s (%s). Uso: %s. Renueva la autorización o deja de publicar material nuevo con esa imagen.',
             to_char(d.valid_until, 'DD/MM/YYYY'),
             case when v_days = 0 then 'hoy' else format('en %s días', v_days) end,
             coalesce(d.purpose, 'sin detalle')),
      'event_document', d.id, null);
  else
    update alerts set status = 'resolved', resolved_at = now()
     where event_id = d.event_id and entity_id = d.id and rule_key = 'image_rights_expiring' and status <> 'resolved';
    perform public._raise_alert(d.event_id, 3, 'image_rights_expired',
      format('Derecho de imagen vencido: %s · %s', d.number, v_who),
      format('Venció el %s. Uso autorizado: %s. No publiques material nuevo con esa imagen sin una autorización nueva.',
             to_char(d.valid_until, 'DD/MM/YYYY'), coalesce(d.purpose, 'sin detalle')),
      'event_document', d.id, null);
  end if;
end $$;

-- Revisión diaria de todos los derechos con fecha (la programa pg_cron a las 8 AM de Lima).
create or replace function public.check_image_rights_all() returns int
language plpgsql security definer set search_path = public as $$
declare r record; v_n int := 0;
begin
  for r in
    select d.id from event_documents d join events e on e.id = d.event_id
     where d.valid_until is not null and d.status = 'vigente' and e.archived_at is null
       and d.valid_until <= current_date + 31
  loop
    perform public._check_doc_rights(r.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- Generar un documento. Devuelve su id y su número.
create or replace function public.create_event_document(p_event uuid, p_doc jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_org uuid;
  v_prefix text := upper(coalesce(p_doc->>'prefix', ''));
  v_key text := lower(coalesce(p_doc->>'template_key', ''));
  v_title text := left(trim(coalesce(p_doc->>'template_title', '')), 120);
  v_body text := coalesce(p_doc->>'body', '');
  v_data jsonb := coalesce(p_doc->'data', '{}'::jsonb);
  v_items jsonb := coalesce(p_doc->'items', '[]'::jsonb);
  v_signers jsonb := coalesce(p_doc->'signers', '[]'::jsonb);
  v_in_sigs jsonb := coalesce(p_doc->'signatures', '{}'::jsonb);
  v_sigs jsonb := '{}'::jsonb;
  v_valid date := nullif(p_doc->>'valid_until', '')::date;
  v_purpose text := nullif(left(trim(coalesce(p_doc->>'purpose', '')), 1000), '');
  v_seq int;
  v_number text;
  v_id uuid := gen_random_uuid();
  v_at timestamptz := now();
  v_role text;
  v_roles text[];
begin
  perform public._require_doc_team(p_event);
  select organization_id into v_org from events where id = p_event;
  if v_prefix !~ '^[A-Z]{2,6}$' or v_key !~ '^[a-z0-9][a-z0-9-]{1,59}$' or length(v_title) < 2 then
    raise exception 'El molde no es válido.' using errcode = '22023';
  end if;
  if length(trim(v_body)) < 20 or length(v_body) > 30000 then
    raise exception 'El documento está vacío o es demasiado largo.' using errcode = '22023';
  end if;
  if jsonb_typeof(v_data) <> 'object' or jsonb_typeof(v_items) <> 'array' or jsonb_typeof(v_signers) <> 'array'
     or jsonb_typeof(v_in_sigs) <> 'object' or jsonb_array_length(v_items) > 80 or jsonb_array_length(v_signers) > 6 then
    raise exception 'El documento no es válido.' using errcode = '22023';
  end if;
  select array_agg(s->>'role') into v_roles from jsonb_array_elements(v_signers) s;
  for v_role in select jsonb_object_keys(v_in_sigs) loop
    if v_roles is null or not (v_role = any (v_roles)) then
      raise exception 'Esa firma no corresponde a este documento.' using errcode = '22023';
    end if;
    v_sigs := v_sigs || jsonb_build_object(v_role,
      public._clean_signature(v_in_sigs->v_role, v_me) || jsonb_build_object('signed_at', v_at));
  end loop;

  insert into doc_counters (organization_id, prefix, last_seq) values (v_org, v_prefix, 1)
  on conflict (organization_id, prefix) do update set last_seq = doc_counters.last_seq + 1
  returning last_seq into v_seq;
  v_number := v_prefix || '-' || lpad(v_seq::text, 4, '0');

  insert into event_documents (id, event_id, organization_id, template_key, template_title, prefix, seq, number,
                               data, items, body, purpose, valid_until, signers, signatures, sha256, created_by, created_at)
  values (v_id, p_event, v_org, v_key, v_title, v_prefix, v_seq, v_number,
          v_data, v_items, replace(v_body, '{{numero}}', v_number), v_purpose, v_valid, v_signers, v_sigs,
          encode(extensions.digest(concat_ws('|', v_id::text, p_event::text, v_number, v_key,
                                             replace(v_body, '{{numero}}', v_number), v_data::text, v_items::text,
                                             coalesce(v_valid::text, ''), v_at::text), 'sha256'), 'hex'),
          v_me, v_at);

  perform public._log(p_event, 'document_updated',
    format('%s generó %s · %s.', public._actor_name(v_me), v_number, v_title),
    1, 'event_document', v_id,
    jsonb_build_object('number', v_number, 'template', v_key, 'signed', (select coalesce(array_agg(k), '{}') from jsonb_object_keys(v_sigs) k)),
    false, v_me);
  if v_valid is not null then
    perform public._check_doc_rights(v_id);
  end if;
  return jsonb_build_object('id', v_id, 'number', v_number);
end $$;

-- Firmar un espacio que quedó vacío (por ejemplo, quien recibe llega después). Una firma no se cambia.
create or replace function public.sign_event_document(p_doc uuid, p_role text, p_signature jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare d event_documents; v_me uuid := auth.uid();
begin
  select * into d from event_documents where id = p_doc for update;
  if not found then
    raise exception 'No encontré ese documento.' using errcode = 'P0002';
  end if;
  perform public._require_doc_team(d.event_id);
  if d.status = 'anulado' then
    raise exception 'Ese documento está anulado.' using errcode = '22023';
  end if;
  if not exists (select 1 from jsonb_array_elements(d.signers) s where s->>'role' = p_role) then
    raise exception 'Esa firma no corresponde a este documento.' using errcode = '22023';
  end if;
  if d.signatures ? p_role then
    raise exception 'Ese espacio ya está firmado. Una firma no se cambia.' using errcode = '22023';
  end if;
  perform set_config('mando.doc_write', 'on', true);
  update event_documents
     set signatures = signatures || jsonb_build_object(p_role, public._clean_signature(p_signature, v_me) || jsonb_build_object('signed_at', now()))
   where id = p_doc;
  perform set_config('mando.doc_write', '', true);
  perform public._log(d.event_id, 'document_updated',
    format('%s firmó %s como «%s».', left(trim(p_signature->>'name'), 120), d.number,
           (select s->>'label' from jsonb_array_elements(d.signers) s where s->>'role' = p_role limit 1)),
    1, 'event_document', d.id, jsonb_build_object('number', d.number, 'role', p_role), false, v_me);
end $$;

-- Anular: el backend del evento o quien lo generó, con un motivo. El documento sigue ahí, marcado como anulado.
create or replace function public.annul_event_document(p_doc uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare d event_documents; v_me uuid := auth.uid(); v_reason text := left(trim(coalesce(p_reason, '')), 500);
begin
  select * into d from event_documents where id = p_doc for update;
  if not found then
    raise exception 'No encontré ese documento.' using errcode = 'P0002';
  end if;
  if v_me is null or not (public.is_event_backend(d.event_id) or (d.created_by = v_me and public.is_event_team(d.event_id))) then
    raise exception 'Solo el backend o quien generó el documento puede anularlo.' using errcode = '42501';
  end if;
  if d.status = 'anulado' then return; end if;
  if length(v_reason) < 3 then
    raise exception 'Escribe por qué se anula.' using errcode = '22023';
  end if;
  perform set_config('mando.doc_write', 'on', true);
  update event_documents set status = 'anulado', annulled_at = now(), annulled_by = v_me, annul_reason = v_reason where id = p_doc;
  perform set_config('mando.doc_write', '', true);
  perform public._check_doc_rights(p_doc);
  perform public._log(d.event_id, 'document_updated',
    format('%s anuló %s · %s. Motivo: %s', public._actor_name(v_me), d.number, d.template_title, v_reason),
    2, 'event_document', d.id, jsonb_build_object('number', d.number, 'annulled', true), false, v_me);
end $$;

-- Guardar un molde: ajustar uno de MANDO (mismo key) o crear/editar uno propio («propio-…»). Solo el productor general.
create or replace function public.save_doc_template(p_org uuid, p_key text, p_patch jsonb) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_key text := lower(trim(coalesce(p_key, '')));
  v_title text := left(trim(coalesce(p_patch->>'title', '')), 120);
  v_prefix text := upper(coalesce(p_patch->>'prefix', ''));
begin
  if v_me is null or not public.is_org_admin(p_org) then
    raise exception 'Los moldes los ajusta el productor general.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_patch) <> 'object' then
    raise exception 'Cambio no válido.' using errcode = '22023';
  end if;
  if v_key = '' then
    v_key := 'propio-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  end if;
  if v_key !~ '^[a-z0-9][a-z0-9-]{1,59}$' then
    raise exception 'El molde no es válido.' using errcode = '22023';
  end if;
  if v_prefix !~ '^[A-Z]{2,6}$' then
    raise exception 'El prefijo del número va de 2 a 6 letras (por ejemplo CARGO).' using errcode = '22023';
  end if;
  if length(v_title) < 2 then
    raise exception 'Ponle un nombre al molde.' using errcode = '22023';
  end if;
  if p_patch ? 'file_path' and nullif(p_patch->>'file_path', '') is not null
     and (p_patch->>'file_path') not like 'org/' || p_org::text || '/moldes/%' then
    raise exception 'El archivo del molde no es válido.' using errcode = '22023';
  end if;
  insert into doc_templates (organization_id, key, title, prefix, summary, clauses, active, file_path, file_name, updated_by, updated_at)
  values (p_org, v_key, v_title, v_prefix, nullif(left(trim(coalesce(p_patch->>'summary', '')), 300), ''),
          left(coalesce(p_patch->>'clauses', ''), 20000), coalesce((p_patch->>'active')::boolean, true),
          nullif(p_patch->>'file_path', ''), nullif(left(p_patch->>'file_name', 160), ''), v_me, now())
  on conflict (organization_id, key) do update
    set title = excluded.title, prefix = excluded.prefix, summary = excluded.summary, clauses = excluded.clauses,
        active = excluded.active,
        file_path = case when p_patch ? 'file_path' then excluded.file_path else doc_templates.file_path end,
        file_name = case when p_patch ? 'file_path' then excluded.file_name else doc_templates.file_name end,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  return v_key;
end $$;

-- Volver un molde de MANDO a su texto original.
create or replace function public.reset_doc_template(p_org uuid, p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'Los moldes los ajusta el productor general.' using errcode = '42501';
  end if;
  -- Un molde propio se oculta; uno de MANDO vuelve a su texto (cláusulas vacías = las de MANDO).
  if p_key like 'propio-%' then
    update doc_templates set active = false, updated_by = auth.uid(), updated_at = now() where organization_id = p_org and key = p_key;
  else
    update doc_templates set clauses = '', summary = null, active = true, file_path = null, file_name = null,
                             updated_by = auth.uid(), updated_at = now()
     where organization_id = p_org and key = p_key;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Archivo del evento
-- ---------------------------------------------------------------------------

create table if not exists event_files (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  category    text not null check (category in ('contratos', 'permisos', 'cotizaciones', 'seguros', 'planos', 'actas', 'fotos', 'otros')),
  title       text not null check (length(title) between 1 and 200),
  file_path   text not null,
  mime        text,
  size_bytes  bigint,
  sha256      text,
  uploaded_by uuid references profiles(id),
  uploaded_at timestamptz not null default now(),
  removed_at  timestamptz,
  removed_by  uuid references profiles(id)
);
create index if not exists event_files_event on event_files (event_id, category, uploaded_at desc);
alter table event_files enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'event_files' and policyname = 'event_files_read') then
    create policy event_files_read on event_files for select to authenticated using (public.is_event_team(event_id));
  end if;
end $$;

create or replace function public.add_event_file(p_event uuid, p_file jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  v_path text := coalesce(p_file->>'file_path', '');
  v_title text := left(trim(coalesce(p_file->>'title', '')), 200);
  v_cat text := coalesce(p_file->>'category', 'otros');
begin
  perform public._require_doc_team(p_event);
  if v_path not like p_event::text || '/archivo/%' then
    raise exception 'El archivo no es válido.' using errcode = '22023';
  end if;
  if v_cat not in ('contratos', 'permisos', 'cotizaciones', 'seguros', 'planos', 'actas', 'fotos', 'otros') then v_cat := 'otros'; end if;
  if v_title = '' then v_title := regexp_replace(v_path, '^.*/[0-9a-f-]{36}-', ''); end if;
  insert into event_files (event_id, category, title, file_path, mime, size_bytes, sha256, uploaded_by)
  values (p_event, v_cat, v_title, v_path, left(p_file->>'mime', 120), nullif(p_file->>'size_bytes', '')::bigint,
          nullif(p_file->>'sha256', ''), v_me)
  returning id into v_id;
  perform public._log(p_event, 'document_updated',
    format('%s subió «%s» al archivo del evento.', public._actor_name(v_me), v_title),
    1, 'event_file', v_id, jsonb_build_object('category', v_cat, 'sha256', p_file->>'sha256'), false, v_me);
  return v_id;
end $$;

create or replace function public.move_event_file(p_file uuid, p_category text) returns void
language plpgsql security definer set search_path = public as $$
declare f event_files;
begin
  select * into f from event_files where id = p_file;
  if not found then raise exception 'No encontré ese archivo.' using errcode = 'P0002'; end if;
  perform public._require_doc_team(f.event_id);
  if p_category not in ('contratos', 'permisos', 'cotizaciones', 'seguros', 'planos', 'actas', 'fotos', 'otros') then
    raise exception 'Ese tipo no existe.' using errcode = '22023';
  end if;
  update event_files set category = p_category where id = p_file;
end $$;

-- Quitar del archivo: el backend o quien lo subió. Queda la constancia (no se borra la fila).
create or replace function public.remove_event_file(p_file uuid) returns void
language plpgsql security definer set search_path = public as $$
declare f event_files; v_me uuid := auth.uid();
begin
  select * into f from event_files where id = p_file;
  if not found then raise exception 'No encontré ese archivo.' using errcode = 'P0002'; end if;
  perform public._require_doc_team(f.event_id);
  if not (public.is_event_backend(f.event_id) or f.uploaded_by = v_me) then
    raise exception 'Solo el backend o quien lo subió puede quitarlo.' using errcode = '42501';
  end if;
  if f.removed_at is not null then return; end if;
  update event_files set removed_at = now(), removed_by = v_me where id = p_file;
  perform public._log(f.event_id, 'document_updated',
    format('%s quitó «%s» del archivo del evento.', public._actor_name(v_me), f.title),
    1, 'event_file', f.id, '{}'::jsonb, false, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Cubo privado «documentos»
--   {evento}/archivo/…      lo sube y lo lee el equipo del evento
--   org/{org}/moldes/…      lo sube el productor general; lo lee quien ve los moldes
-- ---------------------------------------------------------------------------

create or replace function public.can_use_document_file(p_name text, p_write boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_id uuid;
begin
  if auth.uid() is null then return false; end if;
  begin
    if split_part(p_name, '/', 1) = 'org' and split_part(p_name, '/', 3) = 'moldes' then
      v_id := split_part(p_name, '/', 2)::uuid;
      return case when p_write then public.is_org_admin(v_id) else public.can_read_org_templates(v_id) end;
    elsif split_part(p_name, '/', 2) = 'archivo' then
      v_id := split_part(p_name, '/', 1)::uuid;
      return public.is_event_team(v_id)
         and (not p_write or coalesce((select archived_at is null from events where id = v_id), false));
    end if;
  exception when others then
    return false;
  end;
  return false;
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('documentos', 'documentos', false, 26214400)
    on conflict (id) do nothing;
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'documentos_files_insert') then
      create policy documentos_files_insert on storage.objects for insert to authenticated
        with check (bucket_id = 'documentos' and public.can_use_document_file(name, true));
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'documentos_files_read') then
      create policy documentos_files_read on storage.objects for select to authenticated
        using (bucket_id = 'documentos' and public.can_use_document_file(name, false));
    end if;
  end if;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.schedule('mando-derechos-de-imagen', '0 13 * * *', 'select public.check_image_rights_all()');
    exception when others then
      raise notice 'No se pudo programar la revisión de derechos (%): se revisan al generar y al abrir.', sqlerrm;
    end;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Permisos
-- ---------------------------------------------------------------------------

revoke all on doc_templates, doc_counters, event_documents, event_files from public, anon, authenticated;
grant select on doc_templates, event_documents, event_files to authenticated;
grant all on doc_templates, doc_counters, event_documents, event_files to service_role;

revoke execute on function public._require_doc_team(uuid) from public, anon, authenticated;
revoke execute on function public._clean_signature(jsonb, uuid) from public, anon, authenticated;
revoke execute on function public._check_doc_rights(uuid) from public, anon, authenticated;
revoke execute on function public.check_image_rights_all() from public, anon, authenticated;
revoke execute on function public.can_read_org_templates(uuid) from public, anon;
revoke execute on function public.can_use_document_file(text, boolean) from public, anon;
grant execute on function public.can_read_org_templates(uuid) to authenticated, service_role;
grant execute on function public.can_use_document_file(text, boolean) to authenticated, service_role;
grant execute on function public.check_image_rights_all() to service_role;

revoke execute on function public.create_event_document(uuid, jsonb) from public, anon;
revoke execute on function public.sign_event_document(uuid, text, jsonb) from public, anon;
revoke execute on function public.annul_event_document(uuid, text) from public, anon;
revoke execute on function public.save_doc_template(uuid, text, jsonb) from public, anon;
revoke execute on function public.reset_doc_template(uuid, text) from public, anon;
revoke execute on function public.add_event_file(uuid, jsonb) from public, anon;
revoke execute on function public.move_event_file(uuid, text) from public, anon;
revoke execute on function public.remove_event_file(uuid) from public, anon;
grant execute on function public.create_event_document(uuid, jsonb) to authenticated, service_role;
grant execute on function public.sign_event_document(uuid, text, jsonb) to authenticated, service_role;
grant execute on function public.annul_event_document(uuid, text) to authenticated, service_role;
grant execute on function public.save_doc_template(uuid, text, jsonb) to authenticated, service_role;
grant execute on function public.reset_doc_template(uuid, text) to authenticated, service_role;
grant execute on function public.add_event_file(uuid, jsonb) to authenticated, service_role;
grant execute on function public.move_event_file(uuid, text) to authenticated, service_role;
grant execute on function public.remove_event_file(uuid) to authenticated, service_role;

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
    (43, 'Editar precios y rango',            public._has_function('save_cost_estimate')),
    (44, 'Color y portada del evento',        public._has_function('set_event_look')),
    (45, 'Documentos máster',                 to_regclass('public.event_documents') is not null)
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

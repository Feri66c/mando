-- MANDO · instalación completa para un proyecto de Supabase NUEVO y vacío.
-- Archivo generado con `npm run db:bundle`. No lo edites a mano: edita las migraciones.
-- Pégalo entero en Supabase → SQL Editor → New query → Run.
-- No crea usuarios de prueba. Después corre supabase/primer-administrador.sql (ver README).

-- ===================== 20261124000001_esquema_inicial.sql =====================
-- MANDO · Migración 1 · Esquema inicial.
-- Copia fiel de db/schema.sql del paquete de diseño (24-11-2026). No editar aquí: los cambios van en migraciones nuevas.

-- MANDO · Event Control — esquema inicial (PostgreSQL 15+)
-- Propuesta de arranque. Código en inglés; textos visibles en español viven en la app.
-- Las políticas de Row Level Security se detallan en docs/04-roles-y-permisos.md.

create extension if not exists "pgcrypto";

-- ---------- Tipos ----------
create type event_role       as enum ('viewer', 'producer', 'backend');
create type event_status     as enum ('draft', 'planned', 'live', 'closed');
create type item_status      as enum ('pending', 'in_progress', 'done', 'at_risk', 'moved', 'cancelled');
create type change_kind      as enum ('extend', 'move', 'reassign', 'set_status', 'add_item', 'cancel_item', 'edit');
create type input_channel    as enum ('voice', 'text', 'tap', 'system');
create type source_kind      as enum ('brief', 'crm', 'calendar', 'email', 'files', 'messaging', 'document');
create type source_status    as enum ('pending', 'connected', 'error');
create type document_kind    as enum ('rider', 'quote', 'contract', 'permit', 'letter', 'insurance', 'safety', 'other');
create type moment_status    as enum ('scheduled', 'open', 'resolved', 'escalated');
create type alert_status     as enum ('open', 'acknowledged', 'resolved');
create type evidence_kind    as enum ('photo', 'audio', 'video', 'document', 'note');
create type permit_status    as enum ('not_started', 'requested', 'approved', 'rejected', 'expired');
create type log_kind         as enum (
  'event_created', 'brief_added', 'source_connected', 'route_published',
  'change_applied', 'status_changed', 'moment_opened', 'check_answered',
  'commitment_checked', 'evidence_added', 'alert_raised', 'alert_resolved',
  'provider_contacted', 'permit_updated', 'note', 'correction', 'event_closed'
);

-- ---------- Organización y personas ----------
create table organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  created_at  timestamptz not null default now()
);

create table profiles (                      -- 1 a 1 con el usuario de autenticación
  id          uuid primary key,              -- = auth.users.id
  full_name   text not null,
  phone       text,
  created_at  timestamptz not null default now()
);

create table organization_members (
  organization_id uuid not null references organizations(id) on delete cascade,
  profile_id      uuid not null references profiles(id) on delete cascade,
  is_admin        boolean not null default false,
  primary key (organization_id, profile_id)
);

-- ---------- Evento ----------
create table events (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name            text not null,
  event_type      text,                       -- convención, lanzamiento, concierto, activación...
  client_name     text,
  venue_name      text,
  venue_address   text,
  timezone        text not null default 'America/Lima',
  starts_at       timestamptz,
  ends_at         timestamptz,
  status          event_status not null default 'draft',
  criticality_config jsonb not null default '{}'::jsonb,  -- copia de config/criticidad.json al crear
  created_by      uuid references profiles(id),
  created_at      timestamptz not null default now()
);

create table event_members (
  event_id    uuid not null references events(id) on delete cascade,
  profile_id  uuid not null references profiles(id) on delete cascade,
  role        event_role not null,
  title       text,                           -- "Productor general", "Jefe de sonido"...
  invited_by  uuid references profiles(id),
  created_at  timestamptz not null default now(),
  primary key (event_id, profile_id)
);

-- ---------- Fuentes ----------
create table briefs (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  body        text,                           -- texto escrito o transcripción
  audio_path  text,                           -- ruta en almacenamiento si se grabó
  channel     input_channel not null default 'text',
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now()
);

create table sources (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  kind        source_kind not null,
  label       text not null,                  -- "CRM", "Calendario de producción"...
  status      source_status not null default 'pending',
  config      jsonb not null default '{}'::jsonb,
  last_sync_at timestamptz,
  created_at  timestamptz not null default now()
);

-- ---------- Operación ----------
create table areas (                          -- sonido, luces, estructuras, logística, transporte, permisos, seguridad...
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  name        text not null,
  sort_order  int not null default 0
);

create table providers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  name            text not null,
  service         text,                       -- "Sonido y luces", "Transporte"...
  contact_name    text,
  phone           text,
  email           text,
  notes           text
);

create table event_providers (
  event_id    uuid not null references events(id) on delete cascade,
  provider_id uuid not null references providers(id),
  area_id     uuid references areas(id),
  primary key (event_id, provider_id)
);

create table documents (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  kind        document_kind not null,
  title       text not null,
  file_path   text not null,
  provider_id uuid references providers(id),
  extracted   jsonb,                          -- datos leídos del documento (fase posterior)
  visible_to_viewer boolean not null default false,
  uploaded_by uuid references profiles(id),
  created_at  timestamptz not null default now()
);

create table permits (                        -- permisos municipales, cartas, seguros, seguridad
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  title       text not null,                  -- "Licencia municipal de evento", "Carta a serenazgo"...
  authority   text,                           -- ante quién se tramita
  status      permit_status not null default 'not_started',
  due_at      timestamptz,
  document_id uuid references documents(id),
  owner_id    uuid references profiles(id),
  notes       text,
  updated_at  timestamptz not null default now()
);

-- ---------- Hoja de ruta ----------
create table route_items (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  title         text not null,
  area_id       uuid references areas(id),
  provider_id   uuid references providers(id),
  owner_id      uuid references profiles(id),          -- responsable
  planned_start timestamptz not null,                  -- plan publicado (no cambia)
  planned_end   timestamptz not null,
  current_start timestamptz not null,                  -- plan vigente (cambia con los cambios)
  current_end   timestamptz not null,
  actual_start  timestamptz,
  actual_end    timestamptz,
  status        item_status not null default 'pending',
  is_milestone  boolean not null default false,        -- apertura de puertas, inicio de show
  visible_to_viewer boolean not null default true,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now(),
  check (planned_end >= planned_start),
  check (current_end >= current_start)
);
create index on route_items (event_id, current_start);

create table route_dependencies (              -- B depende de A: si A se mueve, B se recalcula
  item_id       uuid not null references route_items(id) on delete cascade,
  depends_on_id uuid not null references route_items(id) on delete cascade,
  lag_minutes   int not null default 0,
  primary key (item_id, depends_on_id),
  check (item_id <> depends_on_id)
);

create table change_requests (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  item_id       uuid references route_items(id),
  kind          change_kind not null,
  channel       input_channel not null,
  raw_input     text,                           -- lo que dijo o escribió el productor
  delta_minutes int,
  payload       jsonb not null default '{}'::jsonb,   -- valores nuevos según el tipo
  reason        text,
  affected      jsonb,                          -- actividades recalculadas: [{item_id, old_start, new_start}]
  requested_by  uuid not null references profiles(id),
  requested_at  timestamptz not null default now(),
  applied_at    timestamptz
);

-- ---------- Momentos críticos ----------
create table critical_moments (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  route_item_id uuid references route_items(id),
  template_key  text,                           -- config/plantillas-momentos.json
  title         text not null,
  level         smallint not null default 1 check (level between 1 and 4),
  status        moment_status not null default 'scheduled',
  opened_by     uuid references profiles(id),
  opened_at     timestamptz,
  resolved_at   timestamptz,
  resolution    text
);

create table moment_checks (                    -- preguntas guiadas y sus respuestas
  id          uuid primary key default gen_random_uuid(),
  moment_id   uuid not null references critical_moments(id) on delete cascade,
  question    text not null,
  answer_text text,
  answer_audio_path text,
  answered_by uuid references profiles(id),
  answered_at timestamptz,
  sort_order  int not null default 0
);

create table commitments (                      -- prometido vs. encontrado
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  moment_id     uuid references critical_moments(id),
  document_id   uuid references documents(id),  -- de dónde sale la promesa (rider, cotización)
  provider_id   uuid references providers(id),
  item_label    text not null,                  -- "Consola"
  promised      text not null,                  -- "32 canales"
  found         text,                           -- "24 canales"
  matches       boolean,                        -- null = sin verificar
  checked_by    uuid references profiles(id),
  checked_at    timestamptz
);

-- ---------- Alertas ----------
create table alerts (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  level         smallint not null check (level between 1 and 4),
  rule_key      text,                           -- regla que la generó; null si fue manual
  title         text not null,
  detail        text,
  entity_type   text,                           -- 'route_item' | 'critical_moment' | 'permit' | 'commitment'
  entity_id     uuid,
  status        alert_status not null default 'open',
  visible_to_viewer boolean not null default false,
  raised_by     uuid references profiles(id),   -- null = sistema
  raised_at     timestamptz not null default now(),
  resolved_by   uuid references profiles(id),
  resolved_at   timestamptz
);
create index on alerts (event_id, status, level desc);

-- ---------- Evidencias ----------
create table evidences (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references events(id) on delete cascade,
  kind          evidence_kind not null,
  file_path     text,                           -- null si es nota
  note          text,
  sha256        text,
  moment_id     uuid references critical_moments(id),
  route_item_id uuid references route_items(id),
  alert_id      uuid references alerts(id),
  captured_at   timestamptz not null,           -- hora del dispositivo
  received_at   timestamptz not null default now(),  -- hora del servidor
  captured_by   uuid not null references profiles(id),
  visible_to_viewer boolean not null default true
);

-- ---------- Bitácora (solo crece) ----------
create table log_entries (
  id            bigint generated always as identity primary key,
  event_id      uuid not null references events(id) on delete cascade,
  at            timestamptz not null default now(),
  actor_id      uuid references profiles(id),   -- null = sistema
  kind          log_kind not null,
  level         smallint check (level between 1 and 4),
  summary       text not null,                  -- frase legible en español: "Productor movió Apertura de puertas a 19:30"
  entity_type   text,
  entity_id     uuid,
  payload       jsonb not null default '{}'::jsonb,
  corrects_id   bigint references log_entries(id),   -- si es una corrección de otra entrada
  visible_to_viewer boolean not null default true
);
create index on log_entries (event_id, at);

create or replace function forbid_log_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'La bitácora no se edita ni se borra. Registra una corrección.';
end $$;

create trigger log_entries_no_update before update or delete on log_entries
  for each row execute function forbid_log_mutation();

-- ---------- Ayudas de permisos ----------
create or replace function event_role_of(p_event uuid, p_profile uuid) returns event_role
language sql stable as $$
  select role from event_members where event_id = p_event and profile_id = p_profile
$$;

-- Row Level Security: activar en todas las tablas con event_id y definir políticas
-- según docs/04-roles-y-permisos.md. Ejemplo para la bitácora:
alter table log_entries enable row level security;

-- create policy log_read on log_entries for select using (
--   event_role_of(event_id, auth.uid()) in ('producer', 'backend')
--   or (event_role_of(event_id, auth.uid()) = 'viewer' and visible_to_viewer)
-- );
-- create policy log_insert on log_entries for insert with check (
--   event_role_of(event_id, auth.uid()) in ('producer', 'backend')
-- );


-- ===================== 20261124000002_seguridad_por_fila.sql =====================
-- MANDO · Migración 2 · Seguridad por fila (Row Level Security) — Fase 0.
--
-- Hace cumplir docs/04-roles-y-permisos.md en la base de datos:
--   * producer y backend leen todo su evento; viewer solo lo que tiene visible_to_viewer = true.
--   * viewer no escribe en ninguna tabla.
--   * route_items no se actualiza directo: los cambios entran por change_requests (Fase 1 agrega la función que los aplica).
--   * log_entries no acepta escrituras desde la app: solo funciones del servidor (security definer). Update/delete
--     ya están bloqueados por el trigger de la migración 1.
--   * quien no es miembro de un evento no ve nada de ese evento.
-- Todas las políticas son "to authenticated": un visitante sin sesión (anon) no lee ni escribe nada.

-- ---------------------------------------------------------------------------
-- Ajustes pequeños al esquema detectados al revisar el paquete
-- ---------------------------------------------------------------------------

-- Las reglas de criticidad hablan de "permiso obligatorio"; la tabla no lo distinguía.
alter table permits add column if not exists is_required boolean not null default true;

-- ---------------------------------------------------------------------------
-- Perfil automático al crear un usuario de Supabase Auth
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Evidencia con hora del servidor (regla 5): received_at siempre la pone la base de datos.
-- ---------------------------------------------------------------------------
create or replace function public.stamp_evidence_received_at() returns trigger
language plpgsql as $$
begin
  new.received_at := now();
  return new;
end $$;

drop trigger if exists evidences_server_time on evidences;
create trigger evidences_server_time before insert on evidences
  for each row execute function public.stamp_evidence_received_at();

-- ---------------------------------------------------------------------------
-- Ayudas de permisos. Son "security definer" para poder consultar event_members
-- sin entrar en un ciclo con sus propias políticas.
-- ---------------------------------------------------------------------------
create or replace function public.my_event_role(p_event uuid) returns event_role
language sql stable security definer set search_path = public as $$
  select role from event_members where event_id = p_event and profile_id = auth.uid()
$$;

create or replace function public.is_event_member(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_members where event_id = p_event and profile_id = auth.uid())
$$;

-- Equipo = producer o backend.
create or replace function public.is_event_team(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_event_role(p_event) in ('producer', 'backend'), false)
$$;

create or replace function public.is_event_backend(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_event_role(p_event) = 'backend', false)
$$;

-- Regla de lectura de todo lo que tiene visible_to_viewer.
create or replace function public.can_view(p_event uuid, p_visible boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select case public.my_event_role(p_event)
    when 'producer' then true
    when 'backend'  then true
    when 'viewer'   then coalesce(p_visible, false)
    else false
  end
$$;

create or replace function public.is_org_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organization_members where organization_id = p_org and profile_id = auth.uid())
$$;

create or replace function public.is_org_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from organization_members
                 where organization_id = p_org and profile_id = auth.uid() and is_admin)
$$;

-- Ve la organización quien es miembro o participa en alguno de sus eventos (solo el nombre).
create or replace function public.can_see_org(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_org_member(p_org)
      or exists (select 1 from events e join event_members m on m.event_id = e.id
                 where e.organization_id = p_org and m.profile_id = auth.uid())
$$;

-- Ve un perfil quien comparte un evento con esa persona. Un viewer no ve a otros viewers (los demás clientes).
create or replace function public.can_see_profile(p_profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_profile = auth.uid()
      or exists (select 1 from event_members me
                 join event_members them on them.event_id = me.event_id
                 where me.profile_id = auth.uid() and them.profile_id = p_profile
                   and (me.role <> 'viewer' or them.role <> 'viewer'))
$$;

-- Proveedor visible para el equipo de un evento que lo usa, o para los miembros de la organización.
create or replace function public.can_see_provider(p_provider uuid, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_org_member(p_org)
      or exists (select 1 from event_providers ep
                 where ep.provider_id = p_provider and public.is_event_team(ep.event_id))
$$;

-- La función original de la migración 1 queda, pero ya no es pública: revelaba roles ajenos.
revoke execute on function public.event_role_of(uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Activar RLS en todas las tablas
-- ---------------------------------------------------------------------------
alter table organizations        enable row level security;
alter table profiles             enable row level security;
alter table organization_members enable row level security;
alter table events               enable row level security;
alter table event_members        enable row level security;
alter table briefs               enable row level security;
alter table sources              enable row level security;
alter table areas                enable row level security;
alter table providers            enable row level security;
alter table event_providers      enable row level security;
alter table documents            enable row level security;
alter table permits              enable row level security;
alter table route_items          enable row level security;
alter table route_dependencies   enable row level security;
alter table change_requests      enable row level security;
alter table critical_moments     enable row level security;
alter table moment_checks        enable row level security;
alter table commitments          enable row level security;
alter table alerts               enable row level security;
alter table evidences            enable row level security;
alter table log_entries          enable row level security;

-- ---------------------------------------------------------------------------
-- Personas y organización
-- ---------------------------------------------------------------------------
create policy org_read on organizations for select to authenticated
  using (public.can_see_org(id));
create policy org_update on organizations for update to authenticated
  using (public.is_org_admin(id)) with check (public.is_org_admin(id));

create policy profile_read on profiles for select to authenticated
  using (public.can_see_profile(id));
create policy profile_insert_self on profiles for insert to authenticated
  with check (id = auth.uid());
create policy profile_update_self on profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

create policy org_members_read on organization_members for select to authenticated
  using (profile_id = auth.uid() or public.is_org_admin(organization_id));
create policy org_members_insert on organization_members for insert to authenticated
  with check (public.is_org_admin(organization_id));
create policy org_members_update on organization_members for update to authenticated
  using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));
create policy org_members_delete on organization_members for delete to authenticated
  using (public.is_org_admin(organization_id));

-- ---------------------------------------------------------------------------
-- Evento y miembros
-- ---------------------------------------------------------------------------
create policy events_read on events for select to authenticated
  using (public.is_event_member(id));
-- Crear eventos: administradores de la organización (la pantalla llega en la Fase 3).
create policy events_insert on events for insert to authenticated
  with check (public.is_org_admin(organization_id) and created_by = auth.uid());
create policy events_update on events for update to authenticated
  using (public.is_event_backend(id)) with check (public.is_event_backend(id));

-- El equipo ve a todos; el viewer se ve a sí mismo y al equipo, nunca a otros clientes.
create policy event_members_read on event_members for select to authenticated
  using (
    public.is_event_team(event_id)
    or profile_id = auth.uid()
    or (public.is_event_member(event_id) and role <> 'viewer')
  );
create policy event_members_insert on event_members for insert to authenticated
  with check (public.is_event_backend(event_id));
create policy event_members_update on event_members for update to authenticated
  using (public.is_event_backend(event_id)) with check (public.is_event_backend(event_id));
create policy event_members_delete on event_members for delete to authenticated
  using (public.is_event_backend(event_id));

-- ---------------------------------------------------------------------------
-- Fuentes: solo el equipo
-- ---------------------------------------------------------------------------
create policy briefs_read on briefs for select to authenticated
  using (public.is_event_team(event_id));
create policy briefs_insert on briefs for insert to authenticated
  with check (public.is_event_team(event_id) and created_by = auth.uid());

create policy sources_read on sources for select to authenticated
  using (public.is_event_team(event_id));
create policy sources_write on sources for all to authenticated
  using (public.is_event_backend(event_id)) with check (public.is_event_backend(event_id));

-- ---------------------------------------------------------------------------
-- Operación
-- ---------------------------------------------------------------------------
-- Las áreas (Sonido, Sala...) las ve todo miembro: la hoja de ruta del cliente las muestra.
create policy areas_read on areas for select to authenticated
  using (public.is_event_member(event_id));
create policy areas_write on areas for all to authenticated
  using (public.is_event_backend(event_id)) with check (public.is_event_backend(event_id));

create policy providers_read on providers for select to authenticated
  using (public.can_see_provider(id, organization_id));
create policy providers_insert on providers for insert to authenticated
  with check (public.is_org_admin(organization_id));
create policy providers_update on providers for update to authenticated
  using (public.is_org_admin(organization_id)) with check (public.is_org_admin(organization_id));

create policy event_providers_read on event_providers for select to authenticated
  using (public.is_event_team(event_id));
create policy event_providers_write on event_providers for all to authenticated
  using (public.is_event_backend(event_id)) with check (public.is_event_backend(event_id));

create policy documents_read on documents for select to authenticated
  using (public.can_view(event_id, visible_to_viewer));
create policy documents_insert on documents for insert to authenticated
  with check (public.is_event_backend(event_id) and uploaded_by = auth.uid());
create policy documents_update on documents for update to authenticated
  using (public.is_event_backend(event_id)) with check (public.is_event_backend(event_id));

create policy permits_read on permits for select to authenticated
  using (public.is_event_team(event_id));
create policy permits_write on permits for all to authenticated
  using (public.is_event_backend(event_id)) with check (public.is_event_backend(event_id));

-- ---------------------------------------------------------------------------
-- Hoja de ruta
-- ---------------------------------------------------------------------------
create policy route_items_read on route_items for select to authenticated
  using (public.can_view(event_id, visible_to_viewer));
-- Armar el borrador: el equipo inserta actividades. No hay política de update ni delete:
-- todo cambio pasa por change_requests (regla 3 del proyecto).
create policy route_items_insert on route_items for insert to authenticated
  with check (public.is_event_team(event_id));

-- Una dependencia se ve solo si se ven las dos actividades.
create policy route_deps_read on route_dependencies for select to authenticated
  using (
    exists (select 1 from route_items a where a.id = item_id)
    and exists (select 1 from route_items b where b.id = depends_on_id)
  );
create policy route_deps_insert on route_dependencies for insert to authenticated
  with check (
    exists (select 1 from route_items a join route_items b on b.event_id = a.event_id
            where a.id = item_id and b.id = depends_on_id and public.is_event_team(a.event_id))
  );

create policy change_requests_read on change_requests for select to authenticated
  using (public.is_event_team(event_id));
create policy change_requests_insert on change_requests for insert to authenticated
  with check (public.is_event_team(event_id) and requested_by = auth.uid() and applied_at is null);

-- ---------------------------------------------------------------------------
-- Momentos críticos, preguntas y compromisos: solo el equipo
-- ---------------------------------------------------------------------------
create policy moments_read on critical_moments for select to authenticated
  using (public.is_event_team(event_id));
create policy moments_insert on critical_moments for insert to authenticated
  with check (public.is_event_team(event_id));
create policy moments_update on critical_moments for update to authenticated
  using (public.is_event_team(event_id)) with check (public.is_event_team(event_id));

create policy checks_read on moment_checks for select to authenticated
  using (exists (select 1 from critical_moments m where m.id = moment_id and public.is_event_team(m.event_id)));
create policy checks_insert on moment_checks for insert to authenticated
  with check (exists (select 1 from critical_moments m where m.id = moment_id and public.is_event_team(m.event_id)));
create policy checks_update on moment_checks for update to authenticated
  using (exists (select 1 from critical_moments m where m.id = moment_id and public.is_event_team(m.event_id)))
  with check (exists (select 1 from critical_moments m where m.id = moment_id and public.is_event_team(m.event_id)));

create policy commitments_read on commitments for select to authenticated
  using (public.is_event_team(event_id));
create policy commitments_insert on commitments for insert to authenticated
  with check (public.is_event_team(event_id));
create policy commitments_update on commitments for update to authenticated
  using (public.is_event_team(event_id)) with check (public.is_event_team(event_id));

-- ---------------------------------------------------------------------------
-- Alertas
-- ---------------------------------------------------------------------------
create policy alerts_read on alerts for select to authenticated
  using (public.can_view(event_id, visible_to_viewer));
create policy alerts_insert on alerts for insert to authenticated
  with check (public.is_event_team(event_id));
create policy alerts_update on alerts for update to authenticated
  using (public.is_event_team(event_id)) with check (public.is_event_team(event_id));

-- ---------------------------------------------------------------------------
-- Evidencias: se agregan, no se editan ni se borran desde la app
-- ---------------------------------------------------------------------------
create policy evidences_read on evidences for select to authenticated
  using (public.can_view(event_id, visible_to_viewer));
create policy evidences_insert on evidences for insert to authenticated
  with check (public.is_event_team(event_id) and captured_by = auth.uid());

-- ---------------------------------------------------------------------------
-- Bitácora: solo lectura desde la app
-- ---------------------------------------------------------------------------
create policy log_read on log_entries for select to authenticated
  using (public.can_view(event_id, visible_to_viewer));
-- Doble candado: además de no tener políticas de escritura, se quitan los privilegios.
revoke insert, update, delete, truncate on log_entries from anon, authenticated;

-- TRUNCATE no pasa por RLS: nadie desde la app puede vaciar tablas.
revoke truncate on all tables in schema public from anon, authenticated;


-- ===================== 20261126000003_operacion_etapa_1.sql =====================
-- MANDO · Migración 3 · Operar un evento (Etapa 1 del prompt maestro).
--
-- Agrega las funciones del servidor con las que la app opera el evento. Cada una:
--   * valida que quien llama sea del equipo del evento (productor o torre de control) y que el evento no esté cerrado,
--   * trabaja dentro de una sola transacción,
--   * escribe en la bitácora (log_entries) y evalúa las reglas de criticidad (events.criticality_config).
-- La app sigue sin poder hacer update directo en route_items ni escribir en la bitácora.
--
-- Contenido:
--   1. Ajustes de esquema: compromisos con tres estados, nuevo tipo de bitácora.
--   2. Ayudas internas (no se pueden llamar desde la app): reglas, niveles, bitácora, alertas.
--   3. Hoja de ruta viva: request_change / confirm_change con recálculo en cascada, mark_item.
--   4. Momentos críticos y compromisos.
--   5. Evidencias.
--   6. Alertas: manuales, reconocer, resolver, reglas por reloj.
--   7. Archivos de evidencia (Supabase Storage) y tiempo real (Supabase Realtime).

-- ---------------------------------------------------------------------------
-- 1 · Ajustes de esquema
-- ---------------------------------------------------------------------------

-- Prometido contra entregado: cumplido, parcial o incumplido (decisión 11). matches queda como resumen.
do $$ begin
  if not exists (select 1 from pg_type where typname = 'commitment_outcome') then
    create type commitment_outcome as enum ('met', 'partial', 'unmet');
  end if;
end $$;
alter table commitments add column if not exists outcome commitment_outcome;

-- Reconocer una alerta y resolver un momento crítico también quedan en la bitácora con su propio tipo.
alter type log_kind add value if not exists 'alert_acknowledged';
alter type log_kind add value if not exists 'moment_resolved';

create index if not exists alerts_dedup_idx on alerts (event_id, rule_key, entity_id) where status <> 'resolved';
create index if not exists evidences_event_idx on evidences (event_id, received_at);

-- ---------------------------------------------------------------------------
-- 2 · Ayudas internas
-- ---------------------------------------------------------------------------

-- Corta la operación si quien llama no es del equipo o si el evento ya cerró.
create or replace function public._require_team(p_event uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if p_event is null or not public.is_event_team(p_event) then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  if (select status from events where id = p_event) = 'closed' then
    raise exception 'El evento está cerrado: ya no acepta cambios.' using errcode = '42501';
  end if;
end $$;

-- Una regla de criticidad del evento, o null si el evento no la tiene (regla apagada).
create or replace function public._rule(p_event uuid, p_key text) returns jsonb
language sql stable security definer set search_path = public as $$
  select r from events e, jsonb_array_elements(coalesce(e.criticality_config -> 'reglas', '[]'::jsonb)) r
  where e.id = p_event and r ->> 'clave' = p_key
  limit 1
$$;

create or replace function public._rule_param(p_rule jsonb, p_param text, p_default numeric) returns numeric
language sql immutable as $$
  select coalesce((p_rule -> 'parametros' ->> p_param)::numeric, p_default)
$$;

create or replace function public._level_config(p_event uuid, p_level int) returns jsonb
language sql stable security definer set search_path = public as $$
  select n from events e, jsonb_array_elements(coalesce(e.criticality_config -> 'niveles', '[]'::jsonb)) n
  where e.id = p_event and (n ->> 'nivel')::int = p_level
  limit 1
$$;

create or replace function public._level_name(p_event uuid, p_level int) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(public._level_config(p_event, p_level) ->> 'nombre', 'Nivel ' || p_level)
$$;

-- ¿El cliente ve las alertas de este nivel? Sin configuración, solo el nivel 4.
create or replace function public._level_visible(p_event uuid, p_level int) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((public._level_config(p_event, p_level) ->> 'visible_para_cliente')::boolean, p_level = 4)
$$;

-- "19:30" en la zona horaria del evento.
create or replace function public._hhmi(p_event uuid, p_at timestamptz) returns text
language sql stable security definer set search_path = public as $$
  select to_char(p_at at time zone coalesce((select timezone from events where id = p_event), 'America/Lima'), 'HH24:MI')
$$;

create or replace function public._actor_name(p_actor uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select full_name from profiles where id = p_actor), 'Sistema')
$$;

-- Única puerta de escritura a la bitácora.
create or replace function public._log(
  p_event uuid, p_kind log_kind, p_summary text, p_level int, p_entity_type text, p_entity_id uuid,
  p_payload jsonb, p_visible boolean, p_actor uuid
) returns bigint
language plpgsql security definer set search_path = public as $$
declare v_id bigint;
begin
  insert into log_entries (event_id, actor_id, kind, level, summary, entity_type, entity_id, payload, visible_to_viewer)
  values (p_event, p_actor, p_kind, p_level, p_summary, p_entity_type, p_entity_id,
          coalesce(p_payload, '{}'::jsonb), coalesce(p_visible, false))
  returning id into v_id;
  return v_id;
end $$;

-- Levanta una alerta. Una misma situación (regla + entidad) no se repite: si ya hay una abierta o reconocida,
-- solo sube su nivel cuando corresponde. Devuelve el id de la alerta.
create or replace function public._raise_alert(
  p_event uuid, p_level int, p_rule text, p_title text, p_detail text,
  p_entity_type text, p_entity_id uuid, p_actor uuid
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_existing alerts;
  v_id uuid;
  v_visible boolean := public._level_visible(p_event, p_level);
begin
  if p_rule is not null and p_entity_id is not null then
    select * into v_existing from alerts
    where event_id = p_event and rule_key = p_rule and entity_id = p_entity_id and status <> 'resolved'
    order by raised_at desc limit 1
    for update;
    if found then
      if p_level > v_existing.level then
        update alerts
          set level = p_level, title = p_title, detail = p_detail,
              visible_to_viewer = v_existing.visible_to_viewer or v_visible
          where id = v_existing.id;
        perform public._log(p_event, 'alert_raised',
          format('Alerta sube a %s: %s', public._level_name(p_event, p_level), p_title),
          p_level, 'alert', v_existing.id,
          jsonb_build_object('rule', p_rule, 'from_level', v_existing.level, 'to_level', p_level),
          v_existing.visible_to_viewer or v_visible, p_actor);
      end if;
      return v_existing.id;
    end if;
  end if;

  insert into alerts (event_id, level, rule_key, title, detail, entity_type, entity_id, visible_to_viewer, raised_by)
  values (p_event, p_level, p_rule, p_title, p_detail, p_entity_type, p_entity_id, v_visible, p_actor)
  returning id into v_id;

  perform public._log(p_event, 'alert_raised',
    format('%s: %s', public._level_name(p_event, p_level), p_title),
    p_level, 'alert', v_id, jsonb_build_object('rule', p_rule), v_visible, p_actor);
  return v_id;
end $$;

-- Resuelve sola una alerta de regla cuando la situación desaparece (p. ej., la actividad retrasada empezó).
create or replace function public._auto_resolve(p_event uuid, p_rule text, p_entity_id uuid, p_reason text, p_actor uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare v alerts;
begin
  for v in
    select * from alerts
    where event_id = p_event and rule_key = p_rule and entity_id = p_entity_id and status <> 'resolved'
    for update
  loop
    update alerts set status = 'resolved', resolved_at = now(), resolved_by = p_actor where id = v.id;
    perform public._log(p_event, 'alert_resolved', format('Resuelta: %s. %s', v.title, p_reason),
      v.level, 'alert', v.id, jsonb_build_object('rule', p_rule, 'automatic', true), v.visible_to_viewer, p_actor);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Hoja de ruta viva
-- ---------------------------------------------------------------------------

-- Nuevo horario de la actividad según el tipo de cambio.
--   extend: suma (o resta) minutos al final.   move: desplaza inicio y fin (por minutos o a una hora nueva).
create or replace function public._change_target(
  p_item uuid, p_kind change_kind, p_delta int, p_new_start timestamptz,
  out o_start timestamptz, out o_end timestamptz
)
language plpgsql stable security definer set search_path = public as $$
declare r route_items;
begin
  select * into r from route_items where id = p_item;
  if not found then raise exception 'La actividad no existe.'; end if;
  if r.status in ('done', 'cancelled') then
    raise exception 'La actividad «%» ya terminó o fue cancelada: no se puede mover.', r.title;
  end if;
  if p_kind = 'extend' then
    if coalesce(p_delta, 0) = 0 then raise exception 'Indica cuántos minutos agregar o quitar.'; end if;
    o_start := r.current_start;
    o_end := r.current_end + make_interval(mins => p_delta);
    if o_end < o_start then raise exception 'La actividad no puede terminar antes de empezar.'; end if;
  elsif p_kind = 'move' then
    if p_new_start is not null then
      o_start := p_new_start;
    elsif coalesce(p_delta, 0) <> 0 then
      o_start := r.current_start + make_interval(mins => p_delta);
    else
      raise exception 'Indica la hora nueva o cuántos minutos mover.';
    end if;
    if r.actual_start is not null and o_start <> r.current_start then
      raise exception 'La actividad «%» ya empezó: solo se puede alargar o acortar.', r.title;
    end if;
    o_end := o_start + (r.current_end - r.current_start);
  else
    raise exception 'Ese tipo de cambio todavía no está disponible.';
  end if;
end $$;

-- Simula el cambio y el arrastre en cascada (docs/07). No escribe nada.
-- Devuelve la lista de actividades que cambian: la primera es la actividad pedida.
create or replace function public._simulate_change(p_item uuid, p_new_start timestamptz, p_new_end timestamptz)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_event uuid;
  v_map jsonb;
  v_touched uuid[] := array[p_item];
  v_changed boolean;
  v_rounds int := 0;
  d record;
  v_start timestamptz;
  v_end timestamptz;
  v_required timestamptz;
begin
  select event_id into v_event from route_items where id = p_item;
  select jsonb_object_agg(id::text, jsonb_build_array(current_start, current_end)) into v_map
  from route_items where event_id = v_event;
  v_map := jsonb_set(v_map, array[p_item::text], jsonb_build_array(p_new_start, p_new_end));

  loop
    v_changed := false;
    v_rounds := v_rounds + 1;
    for d in
      select rd.item_id, rd.depends_on_id, rd.lag_minutes
      from route_dependencies rd
      join route_items b on b.id = rd.item_id
      where b.event_id = v_event
        and b.status not in ('done', 'cancelled')
        and rd.item_id <> p_item
        and rd.depends_on_id = any (v_touched)
    loop
      v_start := (v_map -> d.item_id::text ->> 0)::timestamptz;
      v_end := (v_map -> d.item_id::text ->> 1)::timestamptz;
      v_required := (v_map -> d.depends_on_id::text ->> 1)::timestamptz + make_interval(mins => d.lag_minutes);
      if v_start < v_required then
        v_map := jsonb_set(v_map, array[d.item_id::text], jsonb_build_array(v_required, v_required + (v_end - v_start)));
        if not d.item_id = any (v_touched) then v_touched := v_touched || d.item_id; end if;
        v_changed := true;
      end if;
    end loop;
    exit when not v_changed or v_rounds > 500;
  end loop;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'item_id', ri.id,
        'title', ri.title,
        'is_target', ri.id = p_item,
        'is_milestone', ri.is_milestone,
        'visible_to_viewer', ri.visible_to_viewer,
        'planned_start', ri.planned_start,
        'old_start', ri.current_start,
        'old_end', ri.current_end,
        'new_start', (v_map -> ri.id::text ->> 0)::timestamptz,
        'new_end', (v_map -> ri.id::text ->> 1)::timestamptz
      ) order by (ri.id <> p_item), ri.current_start, ri.sort_order)
    from route_items ri
    where ri.event_id = v_event
      and (ri.id = p_item
           or (v_map -> ri.id::text ->> 0)::timestamptz <> ri.current_start
           or (v_map -> ri.id::text ->> 1)::timestamptz <> ri.current_end)
  ), '[]'::jsonb);
end $$;

-- Pide un cambio y devuelve la vista previa. No mueve nada todavía: eso lo hace confirm_change.
create or replace function public.request_change(
  p_item uuid,
  p_kind change_kind,
  p_delta_minutes int default null,
  p_new_start timestamptz default null,
  p_reason text default null,
  p_raw_input text default null,
  p_channel input_channel default 'tap'
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_event uuid;
  v_target record;
  v_affected jsonb;
  v_id uuid;
begin
  select event_id into v_event from route_items where id = p_item;
  perform public._require_team(v_event);
  select * into v_target from public._change_target(p_item, p_kind, p_delta_minutes, p_new_start);
  v_affected := public._simulate_change(p_item, v_target.o_start, v_target.o_end);

  insert into change_requests (event_id, item_id, kind, channel, raw_input, delta_minutes, payload, reason, affected, requested_by)
  values (v_event, p_item, p_kind, coalesce(p_channel, 'tap'), nullif(trim(p_raw_input), ''), p_delta_minutes,
          jsonb_build_object('new_start', p_new_start), nullif(trim(p_reason), ''), v_affected, auth.uid())
  returning id into v_id;

  return jsonb_build_object('request_id', v_id, 'affected', v_affected);
end $$;

-- Aplica un cambio pedido: recalcula con los datos de este momento, mueve todo de una vez,
-- deja la entrada de bitácora y evalúa las reglas retraso_con_arrastre e hito_comprometido.
create or replace function public.confirm_change(p_request uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_req change_requests;
  v_item route_items;
  v_target record;
  v_affected jsonb;
  a jsonb;
  v_dragged int;
  v_shift_min int;
  v_rule jsonb;
  v_actor uuid := auth.uid();
  v_summary text;
  v_from text;
begin
  select * into v_req from change_requests where id = p_request for update;
  if not found then raise exception 'Ese cambio no existe.'; end if;
  perform public._require_team(v_req.event_id);
  if v_req.applied_at is not null then raise exception 'Ese cambio ya se aplicó.'; end if;
  if v_req.requested_by <> v_actor and not public.is_event_backend(v_req.event_id) then
    raise exception 'Solo quien pidió el cambio (o la torre de control) puede confirmarlo.' using errcode = '42501';
  end if;

  -- Bloquea la hoja de ruta del evento mientras se aplica: dos cambios a la vez no se pisan.
  perform 1 from route_items where event_id = v_req.event_id for update;
  select * into v_item from route_items where id = v_req.item_id;

  select * into v_target from public._change_target(
    v_req.item_id, v_req.kind, v_req.delta_minutes, (v_req.payload ->> 'new_start')::timestamptz);
  v_affected := public._simulate_change(v_req.item_id, v_target.o_start, v_target.o_end);

  for a in select * from jsonb_array_elements(v_affected) loop
    update route_items
      set current_start = (a ->> 'new_start')::timestamptz,
          current_end = (a ->> 'new_end')::timestamptz,
          status = case when status = 'pending' and (a ->> 'new_start') is distinct from (a ->> 'old_start')
                        then 'moved'::item_status else status end
      where id = (a ->> 'item_id')::uuid;
  end loop;

  update change_requests set applied_at = now(), affected = v_affected where id = p_request;

  v_dragged := jsonb_array_length(v_affected) - 1;
  v_shift_min := round(extract(epoch from (v_target.o_end - v_item.current_end)) / 60);
  v_from := public._hhmi(v_req.event_id, v_item.current_start) || ' – ' || public._hhmi(v_req.event_id, v_item.current_end);
  v_summary := format('%s %s «%s»: %s → %s – %s',
    public._actor_name(v_actor),
    case when v_req.kind = 'extend' then 'ajustó' else 'movió' end,
    v_item.title, v_from,
    public._hhmi(v_req.event_id, v_target.o_start), public._hhmi(v_req.event_id, v_target.o_end));
  if v_dragged > 0 then
    v_summary := v_summary || format('. Arrastra %s %s', v_dragged, case when v_dragged = 1 then 'actividad' else 'actividades' end);
  end if;
  if v_req.reason is not null then v_summary := v_summary || '. Motivo: ' || v_req.reason; end if;

  perform public._log(v_req.event_id, 'change_applied', v_summary, null, 'route_item', v_req.item_id,
    jsonb_build_object('change_request_id', p_request, 'kind', v_req.kind, 'delta_minutes', v_shift_min, 'dragged', v_dragged),
    v_item.visible_to_viewer, v_actor);

  -- Regla: retraso_con_arrastre.
  v_rule := public._rule(v_req.event_id, 'retraso_con_arrastre');
  if v_rule is not null and (v_dragged >= public._rule_param(v_rule, 'min_dependientes', 2)
                             or v_shift_min >= public._rule_param(v_rule, 'min_minutos', 30)) then
    perform public._raise_alert(v_req.event_id, (v_rule ->> 'nivel')::int, 'retraso_con_arrastre',
      format('«%s» se retrasa %s min', v_item.title, v_shift_min),
      case when v_dragged > 0 then format('El cambio arrastra %s %s.', v_dragged,
        case when v_dragged = 1 then 'actividad' else 'actividades' end) else null end,
      'route_item', v_req.item_id, null);
  end if;

  -- Regla: hito_comprometido (cada hito que se aleja del plan publicado).
  v_rule := public._rule(v_req.event_id, 'hito_comprometido');
  if v_rule is not null then
    for a in select * from jsonb_array_elements(v_affected) where (value ->> 'is_milestone')::boolean loop
      if abs(extract(epoch from ((a ->> 'new_start')::timestamptz - (a ->> 'planned_start')::timestamptz)) / 60)
         >= public._rule_param(v_rule, 'min_minutos', 30) then
        perform public._raise_alert(v_req.event_id, (v_rule ->> 'nivel')::int, 'hito_comprometido',
          format('El hito «%s» se aleja del plan', a ->> 'title'),
          format('Plan publicado: %s. Ahora: %s.',
            public._hhmi(v_req.event_id, (a ->> 'planned_start')::timestamptz),
            public._hhmi(v_req.event_id, (a ->> 'new_start')::timestamptz)),
          'route_item', (a ->> 'item_id')::uuid, null);
      end if;
    end loop;
  end if;

  return v_affected;
end $$;

-- Marcas de un toque del Modo En Vivo: 'start' (empezó), 'finish' (terminó), 'at_risk' (en riesgo).
-- La hora la pone el servidor.
create or replace function public.mark_item(p_item uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare
  r route_items;
  v_actor uuid := auth.uid();
  v_now timestamptz := now();
  v_late int;
  v_rule jsonb;
  v_tolerance numeric;
  v_summary text;
  v_level int;
  m record;
begin
  select * into r from route_items where id = p_item for update;
  if not found then raise exception 'La actividad no existe.'; end if;
  perform public._require_team(r.event_id);

  if p_action = 'start' then
    if r.actual_start is not null then raise exception 'La actividad «%» ya empezó.', r.title; end if;
    if r.status in ('done', 'cancelled') then raise exception 'La actividad «%» ya terminó.', r.title; end if;
    update route_items set actual_start = v_now, status = 'in_progress' where id = p_item;
    v_late := round(extract(epoch from (v_now - r.current_start)) / 60);
    v_rule := public._rule(r.event_id, 'actividad_retrasada');
    v_tolerance := public._rule_param(v_rule, 'tolerancia_min', 10);
    v_summary := format('Empezó «%s» a las %s', r.title, public._hhmi(r.event_id, v_now));
    if v_late > v_tolerance then
      v_summary := v_summary || format(' (%s min tarde)', v_late);
    elsif r.is_milestone then
      v_level := 1;  -- Informativo: hito cumplido a tiempo.
      v_summary := v_summary || ', a tiempo';
    end if;
    perform public._log(r.event_id, 'status_changed', v_summary, v_level, 'route_item', p_item,
      jsonb_build_object('action', 'start', 'late_minutes', v_late), r.visible_to_viewer, v_actor);
    perform public._auto_resolve(r.event_id, 'actividad_retrasada', p_item, 'La actividad empezó.', v_actor);
    -- Los momentos críticos programados de esta actividad se abren al empezar (docs/05).
    for m in select id from critical_moments where route_item_id = p_item and status = 'scheduled' loop
      perform public.open_moment(m.id);
    end loop;

  elsif p_action = 'finish' then
    if r.status in ('done', 'cancelled') then raise exception 'La actividad «%» ya terminó.', r.title; end if;
    update route_items set actual_start = coalesce(actual_start, v_now), actual_end = v_now, status = 'done'
      where id = p_item;
    v_late := round(extract(epoch from (v_now - r.current_end)) / 60);
    v_summary := format('Terminó «%s» a las %s', r.title, public._hhmi(r.event_id, v_now));
    if v_late > 0 then v_summary := v_summary || format(' (%s min después de lo previsto)', v_late); end if;
    perform public._log(r.event_id, 'status_changed', v_summary, null, 'route_item', p_item,
      jsonb_build_object('action', 'finish', 'late_minutes', v_late), r.visible_to_viewer, v_actor);
    perform public._auto_resolve(r.event_id, 'actividad_retrasada', p_item, 'La actividad terminó.', v_actor);

  elsif p_action = 'at_risk' then
    if r.status in ('done', 'cancelled') then raise exception 'La actividad «%» ya terminó.', r.title; end if;
    update route_items set status = 'at_risk' where id = p_item;
    perform public._log(r.event_id, 'status_changed', format('«%s» quedó en riesgo', r.title), null,
      'route_item', p_item, jsonb_build_object('action', 'at_risk'), r.visible_to_viewer, v_actor);

  else
    raise exception 'Acción desconocida: %', p_action;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Momentos críticos y compromisos (internos del equipo: la bitácora no los muestra al cliente)
-- ---------------------------------------------------------------------------

create or replace function public.open_moment(p_moment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m critical_moments;
begin
  select * into m from critical_moments where id = p_moment for update;
  if not found then raise exception 'El momento crítico no existe.'; end if;
  perform public._require_team(m.event_id);
  if m.status = 'open' then return; end if;
  if m.status = 'resolved' then raise exception 'El momento «%» ya se resolvió.', m.title; end if;
  update critical_moments set status = 'open', opened_at = now(), opened_by = auth.uid() where id = p_moment;
  perform public._log(m.event_id, 'moment_opened', format('Se abrió el momento crítico «%s»', m.title),
    m.level, 'critical_moment', p_moment, '{}'::jsonb, false, auth.uid());
end $$;

-- Crea y abre un momento crítico desde una plantilla (config/plantillas-momentos.json, la lee la app).
create or replace function public.create_moment(
  p_event uuid, p_route_item uuid, p_template_key text, p_title text, p_questions text[]
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; i int;
begin
  perform public._require_team(p_event);
  if p_route_item is not null and not exists (select 1 from route_items where id = p_route_item and event_id = p_event) then
    raise exception 'La actividad no es de este evento.';
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Ponle un nombre al momento crítico.'; end if;
  insert into critical_moments (event_id, route_item_id, template_key, title, status, opened_by, opened_at)
  values (p_event, p_route_item, nullif(p_template_key, ''), trim(p_title), 'open', auth.uid(), now())
  returning id into v_id;
  for i in 1 .. coalesce(array_length(p_questions, 1), 0) loop
    insert into moment_checks (moment_id, question, sort_order) values (v_id, p_questions[i], i);
  end loop;
  perform public._log(p_event, 'moment_opened', format('Se abrió el momento crítico «%s»', trim(p_title)),
    1, 'critical_moment', v_id, jsonb_build_object('template', p_template_key), false, auth.uid());
  return v_id;
end $$;

create or replace function public.answer_check(p_check uuid, p_answer text) returns void
language plpgsql security definer set search_path = public as $$
declare c moment_checks; m critical_moments;
begin
  select * into c from moment_checks where id = p_check for update;
  if not found then raise exception 'La pregunta no existe.'; end if;
  select * into m from critical_moments where id = c.moment_id;
  perform public._require_team(m.event_id);
  if coalesce(trim(p_answer), '') = '' then raise exception 'Escribe una respuesta.'; end if;
  update moment_checks set answer_text = trim(p_answer), answered_by = auth.uid(), answered_at = now() where id = p_check;
  perform public._log(m.event_id, 'check_answered', format('%s — %s', c.question, trim(p_answer)), null,
    'critical_moment', m.id, jsonb_build_object('check_id', p_check), false, auth.uid());
end $$;

create or replace function public.add_commitment(p_moment uuid, p_label text, p_promised text) returns uuid
language plpgsql security definer set search_path = public as $$
declare m critical_moments; v_id uuid; v_provider uuid;
begin
  select * into m from critical_moments where id = p_moment;
  if not found then raise exception 'El momento crítico no existe.'; end if;
  perform public._require_team(m.event_id);
  if coalesce(trim(p_label), '') = '' or coalesce(trim(p_promised), '') = '' then
    raise exception 'Escribe qué es y qué se prometió.';
  end if;
  select provider_id into v_provider from route_items where id = m.route_item_id;
  insert into commitments (event_id, moment_id, provider_id, item_label, promised)
  values (m.event_id, p_moment, v_provider, trim(p_label), trim(p_promised))
  returning id into v_id;
  return v_id;
end $$;

-- Prometido contra entregado. Parcial o incumplido levanta compromiso_no_coincide; cumplido la resuelve.
create or replace function public.check_commitment(p_commitment uuid, p_found text, p_outcome commitment_outcome)
returns void
language plpgsql security definer set search_path = public as $$
declare
  c commitments;
  v_rule jsonb;
  v_level int;
  v_actor uuid := auth.uid();
  v_word text := case p_outcome when 'met' then 'cumplido' when 'partial' then 'parcial' else 'incumplido' end;
begin
  select * into c from commitments where id = p_commitment for update;
  if not found then raise exception 'El compromiso no existe.'; end if;
  perform public._require_team(c.event_id);
  if p_outcome is null then raise exception 'Marca si se cumplió, fue parcial o no se cumplió.'; end if;
  update commitments
    set found = nullif(trim(p_found), ''), outcome = p_outcome, matches = (p_outcome = 'met'),
        checked_by = v_actor, checked_at = now()
    where id = p_commitment;
  perform public._log(c.event_id, 'commitment_checked',
    format('%s: prometido %s, encontrado %s (%s)', c.item_label, c.promised, coalesce(nullif(trim(p_found), ''), '—'), v_word),
    null, 'commitment', p_commitment, jsonb_build_object('outcome', p_outcome), false, v_actor);

  if p_outcome = 'met' then
    perform public._auto_resolve(c.event_id, 'compromiso_no_coincide', p_commitment, 'Se cumplió lo prometido.', v_actor);
    return;
  end if;
  v_rule := public._rule(c.event_id, 'compromiso_no_coincide');
  if v_rule is null then return; end if;
  v_level := case when p_outcome = 'partial'
                  then public._rule_param(v_rule, 'nivel_parcial', (v_rule ->> 'nivel')::numeric)::int
                  else (v_rule ->> 'nivel')::int end;
  perform public._raise_alert(c.event_id, v_level, 'compromiso_no_coincide',
    format('%s no coincide con lo prometido', c.item_label),
    format('Prometido: %s. Encontrado: %s.', c.promised, coalesce(nullif(trim(p_found), ''), '—')),
    'commitment', p_commitment, null);
  if c.moment_id is not null then
    update critical_moments set level = greatest(level, v_level) where id = c.moment_id;
  end if;
end $$;

create or replace function public.resolve_moment(p_moment uuid, p_resolution text) returns void
language plpgsql security definer set search_path = public as $$
declare m critical_moments;
begin
  select * into m from critical_moments where id = p_moment for update;
  if not found then raise exception 'El momento crítico no existe.'; end if;
  perform public._require_team(m.event_id);
  if m.status = 'resolved' then raise exception 'El momento «%» ya se resolvió.', m.title; end if;
  if coalesce(trim(p_resolution), '') = '' then raise exception 'Cuenta cómo terminó.'; end if;
  update critical_moments set status = 'resolved', resolved_at = now(), resolution = trim(p_resolution) where id = p_moment;
  perform public._log(m.event_id, 'moment_resolved', format('Se resolvió «%s»: %s', m.title, trim(p_resolution)),
    m.level, 'critical_moment', p_moment, jsonb_build_object('resolved', true), false, auth.uid());
  perform public._auto_resolve(m.event_id, 'momento_critico_sin_resolver', p_moment, 'El momento se resolvió.', auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Evidencias: se agregan, nunca se editan ni se borran
-- ---------------------------------------------------------------------------
create or replace function public.add_evidence(
  p_event uuid,
  p_kind evidence_kind,
  p_file_path text default null,
  p_note text default null,
  p_sha256 text default null,
  p_captured_at timestamptz default null,
  p_route_item uuid default null,
  p_moment uuid default null,
  p_alert uuid default null,
  p_visible boolean default true
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_where text;
  v_word text := case p_kind when 'photo' then 'foto' when 'audio' then 'audio' when 'video' then 'video'
                             when 'document' then 'documento' else 'nota' end;
begin
  perform public._require_team(p_event);
  if p_kind = 'note' then
    if coalesce(trim(p_note), '') = '' then raise exception 'Escribe la nota.'; end if;
  else
    if p_file_path is null or split_part(p_file_path, '/', 1) <> p_event::text then
      raise exception 'El archivo no corresponde a este evento.';
    end if;
    if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
      raise exception 'Falta la huella del archivo (SHA-256).';
    end if;
  end if;
  if p_route_item is not null and not exists (select 1 from route_items where id = p_route_item and event_id = p_event) then
    raise exception 'La actividad no es de este evento.';
  end if;
  if p_moment is not null and not exists (select 1 from critical_moments where id = p_moment and event_id = p_event) then
    raise exception 'El momento crítico no es de este evento.';
  end if;
  if p_alert is not null and not exists (select 1 from alerts where id = p_alert and event_id = p_event) then
    raise exception 'La alerta no es de este evento.';
  end if;

  -- captured_at = hora del teléfono (puede venir de la cola sin señal); received_at la pone el servidor.
  insert into evidences (event_id, kind, file_path, note, sha256, moment_id, route_item_id, alert_id,
                         captured_at, captured_by, visible_to_viewer)
  values (p_event, p_kind, case when p_kind = 'note' then null else p_file_path end, nullif(trim(p_note), ''),
          p_sha256, p_moment, p_route_item, p_alert, coalesce(p_captured_at, now()), auth.uid(), coalesce(p_visible, true))
  returning id into v_id;

  v_where := coalesce(
    (select format(' en «%s»', title) from route_items where id = p_route_item),
    (select format(' en «%s»', title) from critical_moments where id = p_moment),
    '');
  perform public._log(p_event, 'evidence_added',
    format('Evidencia (%s)%s%s', v_word, v_where, coalesce(': ' || nullif(trim(p_note), ''), '')),
    null, 'evidence', v_id, jsonb_build_object('kind', p_kind), coalesce(p_visible, true), auth.uid());
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 6 · Alertas
-- ---------------------------------------------------------------------------

-- «Reportar problema»: alerta manual con nivel elegido por el equipo.
create or replace function public.raise_alert(
  p_event uuid, p_level int, p_title text, p_detail text default null,
  p_entity_type text default null, p_entity_id uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_team(p_event);
  if p_level not between 1 and 4 then raise exception 'El nivel va de 1 a 4.'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Describe el problema.'; end if;
  return public._raise_alert(p_event, p_level, null, trim(p_title), nullif(trim(p_detail), ''),
    p_entity_type, p_entity_id, auth.uid());
end $$;

create or replace function public.ack_alert(p_alert uuid) returns void
language plpgsql security definer set search_path = public as $$
declare a alerts;
begin
  select * into a from alerts where id = p_alert for update;
  if not found then raise exception 'La alerta no existe.'; end if;
  perform public._require_team(a.event_id);
  if a.status <> 'open' then return; end if;
  update alerts set status = 'acknowledged' where id = p_alert;
  perform public._log(a.event_id, 'alert_acknowledged',
    format('%s reconoció la alerta: %s', public._actor_name(auth.uid()), a.title),
    a.level, 'alert', p_alert, '{}'::jsonb, a.visible_to_viewer, auth.uid());
end $$;

create or replace function public.resolve_alert(p_alert uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a alerts;
begin
  select * into a from alerts where id = p_alert for update;
  if not found then raise exception 'La alerta no existe.'; end if;
  perform public._require_team(a.event_id);
  if a.status = 'resolved' then raise exception 'La alerta ya está resuelta.'; end if;
  update alerts set status = 'resolved', resolved_by = auth.uid(), resolved_at = now() where id = p_alert;
  perform public._log(a.event_id, 'alert_resolved',
    format('Resuelta: %s%s', a.title, coalesce('. ' || nullif(trim(p_note), ''), '')),
    a.level, 'alert', p_alert, '{}'::jsonb, a.visible_to_viewer, auth.uid());
end $$;

-- Reglas que dependen del reloj. La pantalla del equipo la llama cada minuto mientras está abierta.
-- Devuelve cuántas alertas nuevas o con nivel subido dejó.
create or replace function public.evaluate_clock_rules(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  e events;
  v_rule jsonb;
  v_now timestamptz := now();
  v_before int;
  v_after int;
  r record;
begin
  perform public._require_team(p_event);
  select * into e from events where id = p_event;
  select count(*) into v_before from log_entries where event_id = p_event and kind = 'alert_raised';

  v_rule := public._rule(p_event, 'actividad_retrasada');
  if v_rule is not null then
    for r in
      select * from route_items
      where event_id = p_event and actual_start is null and status in ('pending', 'moved', 'at_risk')
        and current_start + make_interval(mins => public._rule_param(v_rule, 'tolerancia_min', 10)::int) < v_now
    loop
      perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'actividad_retrasada',
        format('«%s» no ha empezado', r.title),
        format('Debía empezar a las %s.', public._hhmi(p_event, r.current_start)), 'route_item', r.id, null);
    end loop;
  end if;

  v_rule := public._rule(p_event, 'actividad_sin_responsable');
  if v_rule is not null then
    for r in
      select * from route_items
      where event_id = p_event and owner_id is null and status not in ('done', 'cancelled')
        and current_start > v_now
        and current_start - v_now <= make_interval(mins => public._rule_param(v_rule, 'minutos_antes', 120)::int)
    loop
      perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'actividad_sin_responsable',
        format('«%s» no tiene responsable', r.title),
        format('Empieza a las %s.', public._hhmi(p_event, r.current_start)), 'route_item', r.id, null);
    end loop;
  end if;

  v_rule := public._rule(p_event, 'momento_critico_sin_resolver');
  if v_rule is not null then
    for r in
      select * from critical_moments
      where event_id = p_event and status = 'open'
        and opened_at + make_interval(mins => public._rule_param(v_rule, 'minutos', 30)::int) < v_now
    loop
      perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'momento_critico_sin_resolver',
        format('«%s» sigue sin resolver', r.title),
        format('Abierto desde las %s.', public._hhmi(p_event, r.opened_at)), 'critical_moment', r.id, null);
    end loop;
  end if;

  if e.starts_at is not null then
    v_rule := public._rule(p_event, 'permiso_sin_aprobar_dia_del_evento');
    if v_rule is not null and (v_now at time zone e.timezone)::date >= (e.starts_at at time zone e.timezone)::date then
      for r in select * from permits where event_id = p_event and is_required and status <> 'approved' loop
        perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'permiso_sin_aprobar_dia_del_evento',
          format('«%s» sin aprobar el día del evento', r.title), null, 'permit', r.id, null);
      end loop;
    else
      v_rule := public._rule(p_event, 'permiso_sin_aprobar');
      if v_rule is not null and e.starts_at - v_now <= make_interval(days => public._rule_param(v_rule, 'dias_antes', 3)::int) then
        for r in select * from permits where event_id = p_event and is_required and status <> 'approved' loop
          perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'permiso_sin_aprobar',
            format('«%s» todavía no está aprobado', r.title), null, 'permit', r.id, null);
        end loop;
      end if;
    end if;
  end if;

  select count(*) into v_after from log_entries where event_id = p_event and kind = 'alert_raised';
  return v_after - v_before;
end $$;

-- ---------------------------------------------------------------------------
-- Quién puede llamar qué
-- ---------------------------------------------------------------------------
-- Las ayudas internas no se llaman desde la app.
revoke execute on function public._require_team(uuid) from public, anon, authenticated;
revoke execute on function public._rule(uuid, text) from public, anon, authenticated;
revoke execute on function public._rule_param(jsonb, text, numeric) from public, anon, authenticated;
revoke execute on function public._level_config(uuid, int) from public, anon, authenticated;
revoke execute on function public._level_name(uuid, int) from public, anon, authenticated;
revoke execute on function public._level_visible(uuid, int) from public, anon, authenticated;
revoke execute on function public._hhmi(uuid, timestamptz) from public, anon, authenticated;
revoke execute on function public._actor_name(uuid) from public, anon, authenticated;
revoke execute on function public._log(uuid, log_kind, text, int, text, uuid, jsonb, boolean, uuid) from public, anon, authenticated;
revoke execute on function public._raise_alert(uuid, int, text, text, text, text, uuid, uuid) from public, anon, authenticated;
revoke execute on function public._auto_resolve(uuid, text, uuid, text, uuid) from public, anon, authenticated;
revoke execute on function public._change_target(uuid, change_kind, int, timestamptz) from public, anon, authenticated;
revoke execute on function public._simulate_change(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- Las acciones: solo con sesión. Además, cada una valida el rol en el evento.
do $$
declare f text;
begin
  foreach f in array array[
    'public.request_change(uuid, change_kind, int, timestamptz, text, text, input_channel)',
    'public.confirm_change(uuid)',
    'public.mark_item(uuid, text)',
    'public.open_moment(uuid)',
    'public.create_moment(uuid, uuid, text, text, text[])',
    'public.answer_check(uuid, text)',
    'public.add_commitment(uuid, text, text)',
    'public.check_commitment(uuid, text, commitment_outcome)',
    'public.resolve_moment(uuid, text)',
    'public.add_evidence(uuid, evidence_kind, text, text, text, timestamptz, uuid, uuid, uuid, boolean)',
    'public.raise_alert(uuid, int, text, text, text, uuid)',
    'public.ack_alert(uuid)',
    'public.resolve_alert(uuid, text)',
    'public.evaluate_clock_rules(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 7 · Archivos de evidencia y tiempo real (solo si existen, como en Supabase)
-- ---------------------------------------------------------------------------

-- ¿Puede subir un archivo a esta ruta? Ruta: <id del evento>/<archivo>. Solo el equipo, evento abierto.
create or replace function public.can_upload_evidence_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) = '' then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  return public.is_event_team(v_event)
     and coalesce((select status from events where id = v_event) <> 'closed', false);
end $$;

-- ¿Puede ver este archivo? El equipo ve los de su evento; el cliente, solo los de evidencias visibles.
create or replace function public.can_read_evidence_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  return public.is_event_team(v_event)
      or exists (select 1 from evidences ev
                 where ev.file_path = p_name and ev.event_id = v_event
                   and public.can_view(ev.event_id, ev.visible_to_viewer));
end $$;

revoke execute on function public.can_upload_evidence_file(text) from public, anon;
revoke execute on function public.can_read_evidence_file(text) from public, anon;
grant execute on function public.can_upload_evidence_file(text) to authenticated;
grant execute on function public.can_read_evidence_file(text) to authenticated;

do $$
begin
  if to_regclass('storage.objects') is not null then
    -- Cubo privado. 50 MB por archivo. Sin políticas de update ni delete: un archivo subido no se cambia.
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('evidences', 'evidences', false, 52428800)
    on conflict (id) do nothing;

    drop policy if exists evidences_files_insert on storage.objects;
    create policy evidences_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'evidences' and public.can_upload_evidence_file(name));
    drop policy if exists evidences_files_read on storage.objects;
    create policy evidences_files_read on storage.objects for select to authenticated
      using (bucket_id = 'evidences' and public.can_read_evidence_file(name));
  end if;

  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    -- Qué filas recibe cada persona lo decide la seguridad por fila.
    begin alter publication supabase_realtime add table route_items; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table log_entries; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table alerts; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table evidences; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table critical_moments; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table moment_checks; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table commitments; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===================== 20261127000004_app_movil.sql =====================
-- MANDO · Migración 4 · App móvil (Etapa 2 del prompt maestro).
--
--   1. Cola sin señal: cada operación que llega desde el teléfono trae una referencia propia (client_ref).
--      Si llega dos veces (reintento), la segunda no hace nada: nada se duplica en la bitácora.
--      Las marcas Empezó / Terminó guardan la hora del teléfono (acotada a las últimas 12 horas) y la del servidor.
--   2. Teléfonos registrados para avisos (push_tokens): cada persona ve y borra solo los suyos.
--   3. Avisos: cuando se levanta una alerta (o sube de nivel), se arma un aviso para los roles que indica
--      events.criticality_config (campo «notifica» del nivel) y se envía con el servicio de Expo vía pg_net.
--      Sin pg_net (pruebas locales) el aviso queda guardado como pendiente.
--   4. Reglas de reloj en el servidor: pg_cron las evalúa cada minuto para los eventos en curso,
--      aunque nadie tenga la pantalla abierta.
-- La bitácora sigue sin poder editarse ni borrarse. Toda tabla nueva tiene seguridad por fila y su prueba.

-- ---------------------------------------------------------------------------
-- 1 · Esquema
-- ---------------------------------------------------------------------------

alter table evidences add column if not exists client_ref uuid;
create unique index if not exists evidences_client_ref_idx on evidences (captured_by, client_ref) where client_ref is not null;

-- Operaciones ya recibidas desde la cola del teléfono. Solo la usan las funciones del servidor.
create table if not exists client_operations (
  client_ref  uuid primary key,
  profile_id  uuid not null references profiles(id) on delete cascade,
  op          text not null,
  created_at  timestamptz not null default now()
);
alter table client_operations enable row level security;
-- Sin políticas: nadie la lee ni la escribe desde la app.

-- Teléfonos que reciben avisos. Un token pertenece a una sola persona (la última que inició sesión en ese teléfono).
create table if not exists push_tokens (
  token        text primary key,
  profile_id   uuid not null references profiles(id) on delete cascade,
  platform     text not null check (platform in ('ios', 'android')),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index if not exists push_tokens_profile_idx on push_tokens (profile_id);
alter table push_tokens enable row level security;
drop policy if exists push_tokens_read_own on push_tokens;
create policy push_tokens_read_own on push_tokens for select to authenticated using (profile_id = auth.uid());
drop policy if exists push_tokens_delete_own on push_tokens;
create policy push_tokens_delete_own on push_tokens for delete to authenticated using (profile_id = auth.uid());
-- Registrar o mover un token va por register_push_token (abajo): así un teléfono no puede quedarse con avisos ajenos.

-- Avisos armados por el servidor. La torre de control del evento puede revisarlos.
create table if not exists push_messages (
  id           bigint generated always as identity primary key,
  event_id     uuid not null references events(id) on delete cascade,
  alert_id     uuid references alerts(id) on delete set null,
  level        smallint not null check (level between 1 and 4),
  title        text not null,
  body         text not null,
  recipients   uuid[] not null default '{}',
  tokens       int not null default 0,
  status       text not null default 'pending' check (status in ('pending', 'sent', 'skipped')),
  request_id   bigint,
  created_at   timestamptz not null default now(),
  sent_at      timestamptz
);
create index if not exists push_messages_event_idx on push_messages (event_id, created_at);
alter table push_messages enable row level security;
drop policy if exists push_messages_read_backend on push_messages;
create policy push_messages_read_backend on push_messages for select to authenticated
  using (public.is_event_backend(event_id));

-- ---------------------------------------------------------------------------
-- 2 · Cola sin señal
-- ---------------------------------------------------------------------------

-- true = esta operación ya se recibió antes (es un reintento): la función que llama no hace nada más.
-- Si la operación falla después, la transacción se deshace y la referencia queda libre para reintentar.
create or replace function public._client_op_seen(p_ref uuid, p_op text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_owner uuid; v_rows int;
begin
  if p_ref is null then return false; end if;
  insert into client_operations (client_ref, profile_id, op) values (p_ref, auth.uid(), p_op)
  on conflict (client_ref) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 1 then return false; end if;
  select profile_id into v_owner from client_operations where client_ref = p_ref;
  if v_owner is distinct from auth.uid() then
    raise exception 'Referencia de operación inválida.' using errcode = '42501';
  end if;
  return true;
end $$;

drop function if exists public.mark_item(uuid, text);
drop function if exists public.answer_check(uuid, text);
drop function if exists public.add_evidence(uuid, evidence_kind, text, text, text, timestamptz, uuid, uuid, uuid, boolean);

create or replace function public.mark_item(
  p_item uuid, p_action text, p_occurred_at timestamptz default null, p_client_ref uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  r route_items;
  v_actor uuid := auth.uid();
  -- Hora de la marca: la del teléfono si vino de la cola sin señal, acotada a las últimas 12 horas y nunca en el futuro.
  v_now timestamptz := least(now(), greatest(coalesce(p_occurred_at, now()), now() - interval '12 hours'));
  v_late int;
  v_rule jsonb;
  v_tolerance numeric;
  v_summary text;
  v_level int;
  m record;
begin
  select * into r from route_items where id = p_item for update;
  if not found then raise exception 'La actividad no existe.'; end if;
  perform public._require_team(r.event_id);
  if public._client_op_seen(p_client_ref, 'mark_item') then return; end if;

  if p_action = 'start' then
    if r.actual_start is not null then raise exception 'La actividad «%» ya empezó.', r.title; end if;
    if r.status in ('done', 'cancelled') then raise exception 'La actividad «%» ya terminó.', r.title; end if;
    update route_items set actual_start = v_now, status = 'in_progress' where id = p_item;
    v_late := round(extract(epoch from (v_now - r.current_start)) / 60);
    v_rule := public._rule(r.event_id, 'actividad_retrasada');
    v_tolerance := public._rule_param(v_rule, 'tolerancia_min', 10);
    v_summary := format('Empezó «%s» a las %s', r.title, public._hhmi(r.event_id, v_now));
    if v_late > v_tolerance then
      v_summary := v_summary || format(' (%s min tarde)', v_late);
    elsif r.is_milestone then
      v_level := 1;  -- Informativo: hito cumplido a tiempo.
      v_summary := v_summary || ', a tiempo';
    end if;
    perform public._log(r.event_id, 'status_changed', v_summary, v_level, 'route_item', p_item,
      jsonb_build_object('action', 'start', 'late_minutes', v_late, 'phone_time', p_occurred_at, 'server_time', now()), r.visible_to_viewer, v_actor);
    perform public._auto_resolve(r.event_id, 'actividad_retrasada', p_item, 'La actividad empezó.', v_actor);
    -- Los momentos críticos programados de esta actividad se abren al empezar (docs/05).
    for m in select id from critical_moments where route_item_id = p_item and status = 'scheduled' loop
      perform public.open_moment(m.id);
    end loop;

  elsif p_action = 'finish' then
    if r.status in ('done', 'cancelled') then raise exception 'La actividad «%» ya terminó.', r.title; end if;
    update route_items set actual_start = coalesce(actual_start, v_now), actual_end = v_now, status = 'done'
      where id = p_item;
    v_late := round(extract(epoch from (v_now - r.current_end)) / 60);
    v_summary := format('Terminó «%s» a las %s', r.title, public._hhmi(r.event_id, v_now));
    if v_late > 0 then v_summary := v_summary || format(' (%s min después de lo previsto)', v_late); end if;
    perform public._log(r.event_id, 'status_changed', v_summary, null, 'route_item', p_item,
      jsonb_build_object('action', 'finish', 'late_minutes', v_late, 'phone_time', p_occurred_at, 'server_time', now()), r.visible_to_viewer, v_actor);
    perform public._auto_resolve(r.event_id, 'actividad_retrasada', p_item, 'La actividad terminó.', v_actor);

  elsif p_action = 'at_risk' then
    if r.status in ('done', 'cancelled') then raise exception 'La actividad «%» ya terminó.', r.title; end if;
    update route_items set status = 'at_risk' where id = p_item;
    perform public._log(r.event_id, 'status_changed', format('«%s» quedó en riesgo', r.title), null,
      'route_item', p_item, jsonb_build_object('action', 'at_risk'), r.visible_to_viewer, v_actor);

  else
    raise exception 'Acción desconocida: %', p_action;
  end if;
end $$;

create or replace function public.answer_check(p_check uuid, p_answer text, p_client_ref uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare c moment_checks; m critical_moments;
begin
  select * into c from moment_checks where id = p_check for update;
  if not found then raise exception 'La pregunta no existe.'; end if;
  select * into m from critical_moments where id = c.moment_id;
  perform public._require_team(m.event_id);
  if public._client_op_seen(p_client_ref, 'answer_check') then return; end if;
  if coalesce(trim(p_answer), '') = '' then raise exception 'Escribe una respuesta.'; end if;
  update moment_checks set answer_text = trim(p_answer), answered_by = auth.uid(), answered_at = now() where id = p_check;
  perform public._log(m.event_id, 'check_answered', format('%s — %s', c.question, trim(p_answer)), null,
    'critical_moment', m.id, jsonb_build_object('check_id', p_check), false, auth.uid());
end $$;

create or replace function public.add_evidence(
  p_event uuid,
  p_kind evidence_kind,
  p_file_path text default null,
  p_note text default null,
  p_sha256 text default null,
  p_captured_at timestamptz default null,
  p_route_item uuid default null,
  p_moment uuid default null,
  p_alert uuid default null,
  p_visible boolean default true,
  p_client_ref uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_where text;
  v_word text := case p_kind when 'photo' then 'foto' when 'audio' then 'audio' when 'video' then 'video'
                             when 'document' then 'documento' else 'nota' end;
begin
  perform public._require_team(p_event);
  -- Reintento desde la cola sin señal: devuelve la evidencia ya guardada, sin duplicarla.
  if p_client_ref is not null then
    select id into v_id from evidences where client_ref = p_client_ref and captured_by = auth.uid();
    if found then return v_id; end if;
  end if;
  if p_kind = 'note' then
    if coalesce(trim(p_note), '') = '' then raise exception 'Escribe la nota.'; end if;
  else
    if p_file_path is null or split_part(p_file_path, '/', 1) <> p_event::text then
      raise exception 'El archivo no corresponde a este evento.';
    end if;
    if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
      raise exception 'Falta la huella del archivo (SHA-256).';
    end if;
  end if;
  if p_route_item is not null and not exists (select 1 from route_items where id = p_route_item and event_id = p_event) then
    raise exception 'La actividad no es de este evento.';
  end if;
  if p_moment is not null and not exists (select 1 from critical_moments where id = p_moment and event_id = p_event) then
    raise exception 'El momento crítico no es de este evento.';
  end if;
  if p_alert is not null and not exists (select 1 from alerts where id = p_alert and event_id = p_event) then
    raise exception 'La alerta no es de este evento.';
  end if;

  -- captured_at = hora del teléfono (puede venir de la cola sin señal); received_at la pone el servidor.
  insert into evidences (event_id, kind, file_path, note, sha256, moment_id, route_item_id, alert_id,
                         captured_at, captured_by, visible_to_viewer, client_ref)
  values (p_event, p_kind, case when p_kind = 'note' then null else p_file_path end, nullif(trim(p_note), ''),
          p_sha256, p_moment, p_route_item, p_alert, coalesce(p_captured_at, now()), auth.uid(), coalesce(p_visible, true), p_client_ref)
  returning id into v_id;

  v_where := coalesce(
    (select format(' en «%s»', title) from route_items where id = p_route_item),
    (select format(' en «%s»', title) from critical_moments where id = p_moment),
    '');
  perform public._log(p_event, 'evidence_added',
    format('Evidencia (%s)%s%s', v_word, v_where, coalesce(': ' || nullif(trim(p_note), ''), '')),
    null, 'evidence', v_id, jsonb_build_object('kind', p_kind), coalesce(p_visible, true), auth.uid());
  return v_id;
end $$;


-- ---------------------------------------------------------------------------
-- 3 · Reglas de reloj en el servidor
-- ---------------------------------------------------------------------------

-- Mismas reglas de la Etapa 1, sin exigir sesión: la llaman evaluate_clock_rules (con sesión) y pg_cron.
create or replace function public._evaluate_clock_rules(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  e events;
  v_rule jsonb;
  v_now timestamptz := now();
  v_before int;
  v_after int;
  r record;
begin
  select * into e from events where id = p_event;
  select count(*) into v_before from log_entries where event_id = p_event and kind = 'alert_raised';

  v_rule := public._rule(p_event, 'actividad_retrasada');
  if v_rule is not null then
    for r in
      select * from route_items
      where event_id = p_event and actual_start is null and status in ('pending', 'moved', 'at_risk')
        and current_start + make_interval(mins => public._rule_param(v_rule, 'tolerancia_min', 10)::int) < v_now
    loop
      perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'actividad_retrasada',
        format('«%s» no ha empezado', r.title),
        format('Debía empezar a las %s.', public._hhmi(p_event, r.current_start)), 'route_item', r.id, null);
    end loop;
  end if;

  v_rule := public._rule(p_event, 'actividad_sin_responsable');
  if v_rule is not null then
    for r in
      select * from route_items
      where event_id = p_event and owner_id is null and status not in ('done', 'cancelled')
        and current_start > v_now
        and current_start - v_now <= make_interval(mins => public._rule_param(v_rule, 'minutos_antes', 120)::int)
    loop
      perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'actividad_sin_responsable',
        format('«%s» no tiene responsable', r.title),
        format('Empieza a las %s.', public._hhmi(p_event, r.current_start)), 'route_item', r.id, null);
    end loop;
  end if;

  v_rule := public._rule(p_event, 'momento_critico_sin_resolver');
  if v_rule is not null then
    for r in
      select * from critical_moments
      where event_id = p_event and status = 'open'
        and opened_at + make_interval(mins => public._rule_param(v_rule, 'minutos', 30)::int) < v_now
    loop
      perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'momento_critico_sin_resolver',
        format('«%s» sigue sin resolver', r.title),
        format('Abierto desde las %s.', public._hhmi(p_event, r.opened_at)), 'critical_moment', r.id, null);
    end loop;
  end if;

  if e.starts_at is not null then
    v_rule := public._rule(p_event, 'permiso_sin_aprobar_dia_del_evento');
    if v_rule is not null and (v_now at time zone e.timezone)::date >= (e.starts_at at time zone e.timezone)::date then
      for r in select * from permits where event_id = p_event and is_required and status <> 'approved' loop
        perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'permiso_sin_aprobar_dia_del_evento',
          format('«%s» sin aprobar el día del evento', r.title), null, 'permit', r.id, null);
      end loop;
    else
      v_rule := public._rule(p_event, 'permiso_sin_aprobar');
      if v_rule is not null and e.starts_at - v_now <= make_interval(days => public._rule_param(v_rule, 'dias_antes', 3)::int) then
        for r in select * from permits where event_id = p_event and is_required and status <> 'approved' loop
          perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'permiso_sin_aprobar',
            format('«%s» todavía no está aprobado', r.title), null, 'permit', r.id, null);
        end loop;
      end if;
    end if;
  end if;

  select count(*) into v_after from log_entries where event_id = p_event and kind = 'alert_raised';
  return v_after - v_before;
end $$;


create or replace function public.evaluate_clock_rules(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_team(p_event);
  return public._evaluate_clock_rules(p_event);
end $$;

-- Todos los eventos en curso (desde un día antes de empezar hasta un día después de terminar).
create or replace function public.run_clock_rules_all() returns int
language plpgsql security definer set search_path = public as $$
declare e record; v_total int := 0;
begin
  for e in
    select id from events
    where status in ('planned', 'live')
      and starts_at is not null and starts_at - interval '1 day' <= now()
      and coalesce(ends_at, starts_at) + interval '1 day' >= now()
  loop
    v_total := v_total + public._evaluate_clock_rules(e.id);
  end loop;
  return v_total;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Avisos al teléfono
-- ---------------------------------------------------------------------------

create or replace function public.register_push_token(p_token text, p_platform text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Inicia sesión primero.' using errcode = '42501'; end if;
  if coalesce(p_token, '') !~ '^(Expo|Exponent)PushToken\[[A-Za-z0-9_-]+\]$' then
    raise exception 'El identificador de avisos no es válido.';
  end if;
  if p_platform not in ('ios', 'android') then raise exception 'Plataforma desconocida.'; end if;
  insert into push_tokens (token, profile_id, platform) values (p_token, auth.uid(), p_platform)
  on conflict (token) do update set profile_id = auth.uid(), platform = excluded.platform, last_seen_at = now();
end $$;

create or replace function public.unregister_push_token(p_token text) returns void
language sql security definer set search_path = public as $$
  delete from push_tokens where token = p_token and profile_id = auth.uid();
$$;

-- Envía un aviso armado con el servicio de Expo (https://docs.expo.dev/push-notifications/sending-notifications/).
create or replace function public._deliver_push(p_message bigint) returns void
language plpgsql security definer set search_path = public as $$
declare
  m push_messages;
  v_body jsonb;
  v_request bigint;
begin
  select * into m from push_messages where id = p_message for update;
  if not found or m.status <> 'pending' then return; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'to', t.token, 'title', m.title, 'body', m.body, 'sound', 'default', 'priority', 'high',
           'channelId', 'alertas',
           'data', jsonb_build_object('event_id', m.event_id, 'alert_id', m.alert_id, 'level', m.level))), '[]'::jsonb)
    into v_body
    from push_tokens t where t.profile_id = any (m.recipients);
  if jsonb_array_length(v_body) = 0 then
    update push_messages set status = 'skipped', tokens = 0 where id = p_message;
    return;
  end if;
  update push_messages set tokens = jsonb_array_length(v_body) where id = p_message;
  if to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is null then
    return;  -- Sin pg_net (pruebas locales): queda pendiente.
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    into v_request
    using 'https://exp.host/--/api/v2/push/send', v_body,
          jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json');
  update push_messages set status = 'sent', request_id = v_request, sent_at = now() where id = p_message;
end $$;

-- Al levantarse una alerta, o al subir de nivel, se avisa a los roles del nivel (campo «notifica»).
-- Quien la provocó no recibe aviso de su propia acción. El cliente solo recibe avisos de alertas visibles para él.
create or replace function public._alerts_push() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_roles text[];
  v_recipients uuid[];
  v_event_name text;
  v_id bigint;
begin
  if tg_op = 'UPDATE' and new.level <= old.level then return new; end if;
  if new.status = 'resolved' then return new; end if;
  select array(select jsonb_array_elements_text(coalesce(public._level_config(new.event_id, new.level) -> 'notifica', '[]'::jsonb)))
    into v_roles;
  if coalesce(array_length(v_roles, 1), 0) = 0 then return new; end if;
  select array_agg(em.profile_id) into v_recipients
    from event_members em
    where em.event_id = new.event_id and em.role::text = any (v_roles)
      and (em.role <> 'viewer' or new.visible_to_viewer)
      and em.profile_id is distinct from new.raised_by;
  if v_recipients is null then return new; end if;
  select name into v_event_name from events where id = new.event_id;
  insert into push_messages (event_id, alert_id, level, title, body, recipients)
  values (new.event_id, new.id, new.level,
          format('%s · %s', public._level_name(new.event_id, new.level), v_event_name),
          new.title || coalesce('. ' || new.detail, ''), v_recipients)
  returning id into v_id;
  perform public._deliver_push(v_id);
  return new;
end $$;

drop trigger if exists alerts_push on alerts;
create trigger alerts_push after insert or update of level on alerts
  for each row execute function public._alerts_push();

-- ---------------------------------------------------------------------------
-- Quién puede llamar qué
-- ---------------------------------------------------------------------------
revoke execute on function public._client_op_seen(uuid, text) from public, anon, authenticated;
revoke execute on function public._evaluate_clock_rules(uuid) from public, anon, authenticated;
revoke execute on function public.run_clock_rules_all() from public, anon, authenticated;
revoke execute on function public._deliver_push(bigint) from public, anon, authenticated;
revoke execute on function public._alerts_push() from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.mark_item(uuid, text, timestamptz, uuid)',
    'public.answer_check(uuid, text, uuid)',
    'public.add_evidence(uuid, evidence_kind, text, text, text, timestamptz, uuid, uuid, uuid, boolean, uuid)',
    'public.evaluate_clock_rules(uuid)',
    'public.register_push_token(text, text)',
    'public.unregister_push_token(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Extensiones de Supabase (solo si existen; las pruebas locales corren sin ellas)
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    begin
      create extension if not exists pg_net;
    exception when others then
      raise notice 'No se pudo activar pg_net (%): los avisos quedarán pendientes.', sqlerrm;
    end;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    begin
      create extension if not exists pg_cron;
      perform cron.schedule('mando-reglas-de-reloj', '* * * * *', 'select public.run_clock_rules_all()');
    exception when others then
      raise notice 'No se pudo programar pg_cron (%): las reglas de reloj corren solo con la pantalla abierta.', sqlerrm;
    end;
  end if;
end $$;


-- ===================== 20261128000005_invitaciones_y_tipos.sql =====================
-- MANDO · Migración 5 · Eventos por invitación y tipo de evento (decisiones 17 a 20).
--
--   1. Tipo de evento: el evento guarda su plantilla (config/tipos-de-evento.json) y su tamaño.
--      La hoja de ruta inicial nace de las piezas de la plantilla, contadas desde la hora clave.
--   2. Jerarquía: cada miembro tiene un cargo (title) y un nivel: 1 productor general, 2 productor de campo,
--      3 coordinación, 4 técnicos y proveedores. El cliente no tiene nivel.
--   3. Invitaciones: solo el productor general (backend del evento) invita. Si la persona ya tiene cuenta,
--      entra al equipo de inmediato; si no, la invitación queda pendiente y se une al validar su código.
--      Solo un correo con invitación pendiente puede crear su cuenta.
--   4. Bienvenida: cada miembro ve una vez la pantalla de bienvenida antes de tomar el mando (welcomed_at).
-- Toda tabla nueva tiene seguridad por fila y su prueba en tests/db. La bitácora sigue sin poder editarse.

-- ---------------------------------------------------------------------------
-- 1 · Esquema
-- ---------------------------------------------------------------------------

alter type log_kind add value if not exists 'member_invited';
alter type log_kind add value if not exists 'member_joined';

alter table events add column if not exists kind text;                                   -- clave de la plantilla
alter table events add column if not exists tier text check (tier in ('ligero', 'medio', 'mayor'));
alter table events add column if not exists template jsonb not null default '{}'::jsonb;  -- copia de la plantilla

alter table event_members add column if not exists level smallint check (level between 1 and 4);
alter table event_members add column if not exists welcomed_at timestamptz;

-- Quienes ya eran miembros antes de esta migración no pasan por la bienvenida, y reciben su nivel según su rol.
update event_members set welcomed_at = created_at where welcomed_at is null;
update event_members set level = case role when 'backend' then 1 when 'producer' then 2 end where level is null and role <> 'viewer';

create table if not exists invitations (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  email       text not null check (email = lower(email) and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  full_name   text not null check (length(trim(full_name)) > 0),
  role        event_role not null,
  title       text not null check (length(trim(title)) > 0),
  level       smallint check (level between 1 and 4),
  invited_by  uuid references profiles(id),
  created_at  timestamptz not null default now(),
  accepted_at timestamptz,
  accepted_by uuid references profiles(id),
  revoked_at  timestamptz,
  check (
    (role = 'viewer' and level is null) or
    (role = 'backend' and level = 1) or
    (role = 'producer' and level between 2 and 4)
  )
);
create unique index if not exists invitations_active_idx on invitations (event_id, email) where revoked_at is null;
create index if not exists invitations_email_idx on invitations (email) where accepted_at is null and revoked_at is null;

alter table invitations enable row level security;
-- Solo el productor general del evento ve sus invitaciones. Se escriben únicamente con las funciones de abajo.
drop policy if exists invitations_read on invitations;
create policy invitations_read on invitations for select to authenticated
  using (public.is_event_backend(event_id));

-- ---------------------------------------------------------------------------
-- 2 · Ayudas
-- ---------------------------------------------------------------------------

create or replace function public._email_of(p_profile uuid) returns text
language sql stable security definer set search_path = public, auth as $$
  select lower(email) from auth.users where id = p_profile
$$;

create or replace function public._check_role_level(p_role event_role, p_level smallint) returns void
language plpgsql immutable as $$
begin
  if (p_role = 'viewer' and p_level is not null)
     or (p_role = 'backend' and p_level is distinct from 1)
     or (p_role = 'producer' and (p_level is null or p_level not between 2 and 4)) then
    raise exception 'El cargo no coincide con su nivel.' using errcode = '22023';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Crear un evento desde su plantilla
-- ---------------------------------------------------------------------------

create or replace function public.create_event_from_template(
  p_org uuid, p_name text, p_client text, p_venue text, p_timezone text,
  p_key_time timestamptz, p_template jsonb, p_criticality jsonb, p_brief text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_event uuid;
  v_piece jsonb;
  v_i int := 0;
  v_start timestamptz;
  v_end timestamptz;
  v_last timestamptz := p_key_time;
begin
  if v_me is null or not public.is_org_admin(p_org) then
    raise exception 'Solo un productor general de la organización puede crear eventos.' using errcode = '42501';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Escribe el nombre del evento.' using errcode = '22023';
  end if;
  if p_key_time is null then
    raise exception 'Falta la fecha y hora clave del evento.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_template -> 'piezas') is distinct from 'array' or jsonb_array_length(p_template -> 'piezas') = 0 then
    raise exception 'La plantilla del tipo de evento no tiene piezas.' using errcode = '22023';
  end if;
  if coalesce(p_template ->> 'tamano', '') not in ('ligero', 'medio', 'mayor') then
    raise exception 'La plantilla del tipo de evento no tiene un tamaño válido.' using errcode = '22023';
  end if;
  if p_timezone is null or not exists (select 1 from pg_timezone_names where name = p_timezone) then
    raise exception 'Zona horaria desconocida.' using errcode = '22023';
  end if;

  insert into events (organization_id, name, event_type, kind, tier, template, client_name, venue_name, timezone,
                      starts_at, ends_at, status, criticality_config, created_by)
  values (p_org, trim(p_name), p_template ->> 'nombre', p_template ->> 'clave', p_template ->> 'tamano', p_template,
          nullif(trim(p_client), ''), nullif(trim(p_venue), ''), p_timezone,
          p_key_time, p_key_time, 'planned', coalesce(p_criticality, '{}'::jsonb), v_me)
  returning id into v_event;

  insert into event_members (event_id, profile_id, role, title, level, welcomed_at)
  values (v_event, v_me, 'backend', 'Productor general', 1, now());

  for v_piece in select value from jsonb_array_elements(p_template -> 'piezas') loop
    v_i := v_i + 1;
    if coalesce(trim(v_piece ->> 'titulo'), '') = '' then
      raise exception 'La pieza % de la plantilla no tiene título.', v_i using errcode = '22023';
    end if;
    v_start := p_key_time + make_interval(mins => (v_piece ->> 'inicio_min')::int);
    v_end := v_start + make_interval(mins => greatest((v_piece ->> 'duracion_min')::int, 0));
    v_last := greatest(v_last, v_end);
    insert into route_items (event_id, title, planned_start, planned_end, current_start, current_end,
                             is_milestone, visible_to_viewer, sort_order)
    values (v_event, trim(v_piece ->> 'titulo'), v_start, v_end, v_start, v_end,
            coalesce((v_piece ->> 'clave')::boolean, false), coalesce((v_piece ->> 'visible_cliente')::boolean, true), v_i);
  end loop;

  update events set ends_at = v_last where id = v_event;

  if coalesce(trim(p_brief), '') <> '' then
    insert into briefs (event_id, body, channel, created_by) values (v_event, trim(p_brief), 'text', v_me);
  end if;

  perform public._log(v_event, 'event_created',
    format('%s creó el evento «%s» (%s) con %s piezas.', public._actor_name(v_me), trim(p_name), p_template ->> 'nombre', v_i),
    1, 'event', v_event, jsonb_build_object('kind', p_template ->> 'clave', 'tier', p_template ->> 'tamano'), true, v_me);

  return v_event;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Invitar, revocar, aceptar
-- ---------------------------------------------------------------------------

create or replace function public.invite_to_event(
  p_event uuid, p_email text, p_full_name text, p_title text, p_role event_role, p_level smallint default null
) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  v_me uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user uuid;
  v_inv uuid;
  v_event_name text;
begin
  if p_event is null or not public.is_event_backend(p_event) then
    raise exception 'Solo el productor general del evento puede invitar.' using errcode = '42501';
  end if;
  if (select status from events where id = p_event) = 'closed' then
    raise exception 'El evento está cerrado: ya no acepta cambios.' using errcode = '42501';
  end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Escribe un correo válido.' using errcode = '22023';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Escribe el nombre de la persona.' using errcode = '22023';
  end if;
  if coalesce(trim(p_title), '') = '' then
    raise exception 'Elige el cargo de la persona.' using errcode = '22023';
  end if;
  perform public._check_role_level(p_role, p_level);

  if exists (select 1 from invitations where event_id = p_event and email = v_email and revoked_at is null) then
    raise exception 'Esa persona ya tiene una invitación a este evento.' using errcode = '23505';
  end if;

  select id into v_user from auth.users where lower(email) = v_email limit 1;
  if v_user is not null and exists (select 1 from event_members where event_id = p_event and profile_id = v_user) then
    raise exception 'Esa persona ya es parte del equipo.' using errcode = '23505';
  end if;

  insert into invitations (event_id, email, full_name, role, title, level, invited_by, accepted_at, accepted_by)
  values (p_event, v_email, trim(p_full_name), p_role, trim(p_title), p_level, v_me,
          case when v_user is not null then now() end, v_user)
  returning id into v_inv;

  if v_user is not null then
    insert into event_members (event_id, profile_id, role, title, level, invited_by)
    values (p_event, v_user, p_role, trim(p_title), p_level, v_me);
  end if;

  select name into v_event_name from events where id = p_event;
  perform public._log(p_event, 'member_invited',
    format('%s invitó a %s como %s.', public._actor_name(v_me), trim(p_full_name), trim(p_title)),
    1, 'invitation', v_inv, jsonb_build_object('role', p_role, 'level', p_level), false, v_me);

  return jsonb_build_object('invitation_id', v_inv, 'joined', v_user is not null, 'event_name', v_event_name);
end $$;

create or replace function public.revoke_invitation(p_invitation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_event uuid;
begin
  select event_id into v_event from invitations where id = p_invitation;
  if v_event is null or not public.is_event_backend(v_event) then
    raise exception 'Solo el productor general del evento puede retirar invitaciones.' using errcode = '42501';
  end if;
  update invitations set revoked_at = now()
   where id = p_invitation and accepted_at is null and revoked_at is null;
  if not found then
    raise exception 'Esa invitación ya fue aceptada o retirada.' using errcode = '22023';
  end if;
end $$;

-- ¿Puede este correo pedir un código? Solo si tiene una invitación pendiente. No dice a qué evento.
create or replace function public.invitation_pending(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from invitations
                  where email = lower(trim(coalesce(p_email, ''))) and accepted_at is null and revoked_at is null)
$$;

-- Al entrar con su código, la persona se une a todos los eventos a los que la invitaron.
create or replace function public.claim_invitations() returns int
language plpgsql security definer set search_path = public, auth as $$
declare
  v_me uuid := auth.uid();
  v_email text;
  v_inv record;
  v_count int := 0;
begin
  if v_me is null then
    raise exception 'Inicia sesión primero.' using errcode = '42501';
  end if;
  v_email := public._email_of(v_me);
  if v_email is null then return 0; end if;

  for v_inv in
    select * from invitations where email = v_email and accepted_at is null and revoked_at is null
    order by created_at
  loop
    -- El perfil nace con la parte del correo antes de la @; si es así, toma el nombre de la invitación.
    insert into profiles (id, full_name) values (v_me, v_inv.full_name)
    on conflict (id) do update set full_name = excluded.full_name
      where profiles.full_name = split_part(v_email, '@', 1);

    insert into event_members (event_id, profile_id, role, title, level, invited_by)
    values (v_inv.event_id, v_me, v_inv.role, v_inv.title, v_inv.level, v_inv.invited_by)
    on conflict (event_id, profile_id) do nothing;

    update invitations set accepted_at = now(), accepted_by = v_me where id = v_inv.id;
    perform public._log(v_inv.event_id, 'member_joined',
      format('%s activó su mando como %s.', public._actor_name(v_me), v_inv.title),
      1, 'invitation', v_inv.id, '{}'::jsonb, false, v_me);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- La persona vio la bienvenida y tomó el mando. Solo marca su propia fila.
create or replace function public.mark_welcomed(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update event_members set welcomed_at = coalesce(welcomed_at, now())
   where event_id = p_event and profile_id = auth.uid();
  if not found then
    raise exception 'No eres parte de este evento.' using errcode = '42501';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Permisos de ejecución
-- ---------------------------------------------------------------------------

revoke execute on function public._email_of(uuid) from public, anon, authenticated;
revoke execute on function public._check_role_level(event_role, smallint) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.create_event_from_template(uuid, text, text, text, text, timestamptz, jsonb, jsonb, text)',
    'public.invite_to_event(uuid, text, text, text, event_role, smallint)',
    'public.revoke_invitation(uuid)',
    'public.claim_invitations()',
    'public.mark_welcomed(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

revoke execute on function public.invitation_pending(text) from public;
grant execute on function public.invitation_pending(text) to anon, authenticated;


-- ===================== 20261129000006_meritos_y_cierre.sql =====================
-- MANDO · Migración 6 · Méritos y cierre del evento (decisión 22).
--
--   1. Criterios del evento: los no negociables y los hitos estrella de la plantilla se copian al evento
--      al crearlo, y el equipo los marca: cumplido / falló (o logrado / no logrado).
--      Un no negociable fallado levanta una Red Flag y deja el evento sin estrellas.
--   2. Valoración: al cierre, cada persona del equipo de campo valora la producción de 1 a 5.
--   3. Cuenta de estrellas: la base entrega solo números (event_score_inputs) y la cuenta se hace con las
--      reglas de config/meritos.json. Así el cliente y el equipo ven las mismas estrellas sin que el cliente
--      lea nada interno.
--   4. Cierre: el productor general cierra el evento cuando todos los no negociables están marcados.
--   5. Citados (decisión 23, pensado para el podcast): hosts e invitados que no usan MANDO, con su hora de
--      citación, el recordatorio que se les mandó y su hora de llegada. Su puntualidad cuenta para las estrellas.
--   6. Enlace de publicación: dónde quedó publicado el resultado (por ejemplo, el episodio en YouTube).
-- Toda tabla nueva tiene seguridad por fila y su prueba en tests/db. La bitácora sigue sin poder editarse.

-- ---------------------------------------------------------------------------
-- 1 · Esquema
-- ---------------------------------------------------------------------------

alter type log_kind add value if not exists 'criterion_checked';
alter type log_kind add value if not exists 'production_rated';

alter table events add column if not exists closed_at timestamptz;
alter table events add column if not exists closed_by uuid references profiles(id);

create table if not exists event_criteria (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  kind        text not null check (kind in ('no_negociable', 'hito_estrella')),
  title       text not null check (length(trim(title)) > 0),
  status      text not null default 'pending' check (status in ('pending', 'ok', 'failed')),
  note        text,
  checked_by  uuid references profiles(id),
  checked_at  timestamptz,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  unique (event_id, kind, title)
);
create index if not exists event_criteria_event_idx on event_criteria (event_id, kind, sort_order);

alter table event_criteria enable row level security;
-- Todo miembro del evento ve los criterios y su estado: el cliente también sabe qué no se negocia.
-- Se escriben únicamente con mark_criterion.
drop policy if exists event_criteria_read on event_criteria;
create policy event_criteria_read on event_criteria for select to authenticated
  using (public.is_event_member(event_id));

create table if not exists event_ratings (
  event_id    uuid not null references events(id) on delete cascade,
  profile_id  uuid not null references profiles(id) on delete cascade,
  stars       smallint not null check (stars between 1 and 5),
  comment     text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (event_id, profile_id)
);

alter table event_ratings enable row level security;
-- Cada persona ve su propia valoración; el productor general ve todas. El cliente no ve ninguna.
drop policy if exists event_ratings_read on event_ratings;
create policy event_ratings_read on event_ratings for select to authenticated
  using (profile_id = auth.uid() or public.is_event_backend(event_id));

alter type log_kind add value if not exists 'guest_updated';
alter type log_kind add value if not exists 'published';

alter table events add column if not exists publish_url text;

create table if not exists event_guests (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  full_name   text not null check (length(trim(full_name)) > 0),
  guest_role  text not null default 'Invitado' check (length(trim(guest_role)) > 0),   -- Host, Invitado...
  phone       text,
  email       text,
  call_at     timestamptz not null,           -- hora de citación
  reminded_at timestamptz,                    -- último recordatorio enviado
  reminders   int not null default 0,
  arrived_at  timestamptz,
  removed_at  timestamptz,                    -- se retira, no se borra: la bitácora lo sigue nombrando
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now()
);
create index if not exists event_guests_event_idx on event_guests (event_id, call_at);

alter table event_guests enable row level security;
-- Tiene teléfonos y correos: solo el equipo lo ve. El cliente ve la puntualidad en las estrellas, no los datos.
drop policy if exists event_guests_read on event_guests;
create policy event_guests_read on event_guests for select to authenticated
  using (public.is_event_team(event_id));

-- ---------------------------------------------------------------------------
-- 2 · Los criterios nacen con el evento
-- ---------------------------------------------------------------------------

create or replace function public._seed_event_criteria(p_event uuid, p_template jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if jsonb_typeof(p_template -> 'no_negociables') = 'array' then
    insert into event_criteria (event_id, kind, title, sort_order)
    select p_event, 'no_negociable', trim(t.value), t.ordinality
    from jsonb_array_elements_text(p_template -> 'no_negociables') with ordinality t
    where trim(t.value) <> ''
    on conflict do nothing;
  end if;
  if jsonb_typeof(p_template -> 'hitos_estrella') = 'array' then
    insert into event_criteria (event_id, kind, title, sort_order)
    select p_event, 'hito_estrella', trim(t.value), t.ordinality
    from jsonb_array_elements_text(p_template -> 'hitos_estrella') with ordinality t
    where trim(t.value) <> ''
    on conflict do nothing;
  end if;
end $$;

create or replace function public._events_seed_criteria() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._seed_event_criteria(new.id, new.template);
  return new;
end $$;

drop trigger if exists events_seed_criteria on events;
create trigger events_seed_criteria after insert on events
  for each row execute function public._events_seed_criteria();

-- Eventos creados antes de esta migración.
do $$
declare e record;
begin
  for e in select id, template from events loop
    perform public._seed_event_criteria(e.id, e.template);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Marcar un criterio
-- ---------------------------------------------------------------------------

-- Lo marcan el productor general y el productor de campo (niveles 1 y 2).
create or replace function public.mark_criterion(p_criterion uuid, p_ok boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_criteria;
  v_level smallint;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_status text;
  v_summary text;
begin
  select * into v from event_criteria where id = p_criterion for update;
  if not found or v_me is null or not public.is_event_team(v.event_id) then
    raise exception 'No tienes permiso para marcar esto.' using errcode = '42501';
  end if;
  select level into v_level from event_members where event_id = v.event_id and profile_id = v_me;
  if v_level is null or v_level > 2 then
    raise exception 'Esto lo marca el productor general o el productor de campo.' using errcode = '42501';
  end if;
  if (select status from events where id = v.event_id) = 'closed' then
    raise exception 'El evento está cerrado: ya no acepta cambios.' using errcode = '42501';
  end if;
  if p_ok is null then
    raise exception 'Indica si se cumplió o no.' using errcode = '22023';
  end if;
  if v.kind = 'no_negociable' and not p_ok and v_note is null then
    raise exception 'Cuenta qué pasó: un no negociable fallado necesita una explicación.' using errcode = '22023';
  end if;

  v_status := case when p_ok then 'ok' else 'failed' end;
  if v.status = v_status and v.note is not distinct from v_note then
    return;
  end if;

  update event_criteria
    set status = v_status, note = v_note, checked_by = v_me, checked_at = now()
    where id = v.id;

  if v.kind = 'no_negociable' then
    v_summary := format('%s marcó el no negociable «%s» como %s.', public._actor_name(v_me), v.title,
                        case when p_ok then 'cumplido' else 'FALLADO' end);
  else
    v_summary := format('%s marcó el hito estrella «%s» como %s.', public._actor_name(v_me), v.title,
                        case when p_ok then 'logrado' else 'no logrado' end);
  end if;
  -- Los no negociables son públicos para el cliente; los hitos estrella solo cuando se logran.
  perform public._log(v.event_id, 'criterion_checked', v_summary,
    case when v.kind = 'no_negociable' and not p_ok then 4 else 1 end,
    'criterion', v.id, jsonb_build_object('kind', v.kind, 'status', v_status, 'note', v_note),
    v.kind = 'no_negociable' or p_ok, v_me);

  if v.kind = 'no_negociable' then
    if p_ok then
      perform public._auto_resolve(v.event_id, 'no_negociable_fallado', v.id, 'El no negociable quedó cumplido.', v_me);
    else
      perform public._raise_alert(v.event_id, 4, 'no_negociable_fallado',
        format('No negociable fallado: %s', v.title), v_note, 'criterion', v.id, v_me);
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Valorar la producción
-- ---------------------------------------------------------------------------

-- Valora el equipo de campo (niveles 2 a 4). El productor general no se valora a sí mismo y el cliente no valora aquí.
create or replace function public.rate_production(p_event uuid, p_stars int, p_comment text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_level smallint;
  v_new boolean;
begin
  if v_me is null or not public.is_event_team(p_event) then
    raise exception 'No tienes permiso para valorar este evento.' using errcode = '42501';
  end if;
  select level into v_level from event_members where event_id = p_event and profile_id = v_me;
  if v_level is null or v_level < 2 then
    raise exception 'La valoración la da el equipo de campo, no el productor general.' using errcode = '42501';
  end if;
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'La valoración va de 1 a 5.' using errcode = '22023';
  end if;

  insert into event_ratings (event_id, profile_id, stars, comment)
  values (p_event, v_me, p_stars, nullif(trim(coalesce(p_comment, '')), ''))
  on conflict (event_id, profile_id) do update
    set stars = excluded.stars, comment = excluded.comment, updated_at = now()
  returning (xmax = 0) into v_new;

  -- En la bitácora queda que valoró, no cuánto: la nota de cada persona es reservada.
  perform public._log(p_event, 'production_rated',
    format('%s %s la producción.', public._actor_name(v_me), case when v_new then 'valoró' else 'actualizó su valoración de' end),
    1, 'event', p_event, '{}'::jsonb, false, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Números para la cuenta de estrellas
-- ---------------------------------------------------------------------------

-- Devuelve solo números (sin títulos ni textos internos), para que cualquier miembro, incluido el cliente,
-- vea las mismas estrellas. p_min_level: desde qué nivel una alerta cuenta como incidente.
create or replace function public.event_score_inputs(p_event uuid, p_min_level int default 3) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_now timestamptz := now();
  v_result jsonb;
begin
  if auth.uid() is null or not public.is_event_member(p_event) then
    raise exception 'No tienes permiso para ver este evento.' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'is_milestone', i.is_milestone,
        'start_delay_min', case when i.actual_start is null then null
                                else round(extract(epoch from (i.actual_start - i.planned_start)) / 60)::int end
      ) order by i.planned_start)
      from route_items i
      where i.event_id = p_event and i.status <> 'cancelled'
        and (i.actual_start is not null or i.planned_start <= v_now)
    ), '[]'::jsonb) || coalesce((
      -- Cada citado cuenta como una pieza: llegó a su hora o no.
      select jsonb_agg(jsonb_build_object(
        'is_milestone', false,
        'start_delay_min', case when g.arrived_at is null then null
                                else round(extract(epoch from (g.arrived_at - g.call_at)) / 60)::int end
      ) order by g.call_at)
      from event_guests g
      where g.event_id = p_event and g.removed_at is null
        and (g.arrived_at is not null or g.call_at <= v_now)
    ), '[]'::jsonb),
    'commitments', (
      select jsonb_build_object(
        'met', count(*) filter (where c.outcome = 'met'),
        'partial', count(*) filter (where c.outcome = 'partial'),
        'unmet', count(*) filter (where c.outcome = 'unmet'),
        'unchecked', count(*) filter (where c.outcome is null))
      from commitments c where c.event_id = p_event
    ),
    'incidents', coalesce((
      select jsonb_agg(jsonb_build_object(
        'level', a.level,
        'resolve_min', case when a.resolved_at is null then null
                            else greatest(round(extract(epoch from (a.resolved_at - a.raised_at)) / 60)::int, 0) end
      ) order by a.raised_at)
      from alerts a where a.event_id = p_event and a.level >= p_min_level
    ), '[]'::jsonb),
    'mandatories', (
      select jsonb_build_object(
        'ok', count(*) filter (where status = 'ok'),
        'failed', count(*) filter (where status = 'failed'),
        'pending', count(*) filter (where status = 'pending'))
      from event_criteria where event_id = p_event and kind = 'no_negociable'
    ),
    'star_milestones', (
      select jsonb_build_object(
        'ok', count(*) filter (where status = 'ok'),
        'failed', count(*) filter (where status = 'failed'),
        'pending', count(*) filter (where status = 'pending'))
      from event_criteria where event_id = p_event and kind = 'hito_estrella'
    ),
    'rating', (
      select jsonb_build_object('average', round(avg(stars)::numeric, 2), 'count', count(*))
      from event_ratings where event_id = p_event
    ),
    'red_flags', (select count(*) from alerts where event_id = p_event and level = 4),
    'started', exists (select 1 from route_items where event_id = p_event and actual_start is not null),
    'summary', jsonb_build_object(
      'items_total', (select count(*) from route_items where event_id = p_event and status <> 'cancelled'),
      'items_done', (select count(*) from route_items where event_id = p_event and status = 'done'),
      'changes', (select count(*) from log_entries where event_id = p_event and kind = 'change_applied'),
      'alerts', (select count(*) from alerts where event_id = p_event),
      'alerts_open', (select count(*) from alerts where event_id = p_event and status <> 'resolved'),
      'evidences', (select count(*) from evidences where event_id = p_event),
      'guests', (select count(*) from event_guests where event_id = p_event and removed_at is null),
      'guests_on_time', (select count(*) from event_guests where event_id = p_event and removed_at is null
                           and arrived_at is not null and arrived_at <= call_at + interval '10 minutes')
    )
  ) into v_result;
  return v_result;
end $$;

-- ---------------------------------------------------------------------------
-- 6 · Cerrar el evento
-- ---------------------------------------------------------------------------

create or replace function public.close_event(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_status event_status;
  v_pending int;
begin
  if v_me is null or not public.is_event_backend(p_event) then
    raise exception 'Solo el productor general cierra el evento.' using errcode = '42501';
  end if;
  select status into v_status from events where id = p_event for update;
  if v_status = 'closed' then
    raise exception 'El evento ya está cerrado.' using errcode = '22023';
  end if;
  select count(*) into v_pending from event_criteria
    where event_id = p_event and kind = 'no_negociable' and status = 'pending';
  if v_pending > 0 then
    raise exception 'Antes de cerrar, marca los no negociables que faltan (%).', v_pending using errcode = '22023';
  end if;

  update events set status = 'closed', closed_at = now(), closed_by = v_me where id = p_event;
  perform public._log(p_event, 'event_closed',
    format('%s cerró el evento.', public._actor_name(v_me)), 1, 'event', p_event, '{}'::jsonb, true, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 7 · Citados y enlace de publicación
-- ---------------------------------------------------------------------------

-- Los maneja quien coordina: niveles 1 a 3.
create or replace function public._require_coordinator(p_event uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_level smallint;
begin
  perform public._require_team(p_event);
  select level into v_level from event_members where event_id = p_event and profile_id = auth.uid();
  if v_level is null or v_level > 3 then
    raise exception 'Esto lo maneja quien coordina el evento.' using errcode = '42501';
  end if;
end $$;

create or replace function public.add_guest(
  p_event uuid, p_full_name text, p_guest_role text, p_call_at timestamptz, p_phone text default null, p_email text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
begin
  perform public._require_coordinator(p_event);
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Escribe el nombre de la persona citada.' using errcode = '22023';
  end if;
  if p_call_at is null then
    raise exception 'Falta la hora de citación.' using errcode = '22023';
  end if;
  if v_email is not null and v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'El correo no parece válido.' using errcode = '22023';
  end if;
  insert into event_guests (event_id, full_name, guest_role, phone, email, call_at, created_by)
  values (p_event, trim(p_full_name), coalesce(nullif(trim(p_guest_role), ''), 'Invitado'), v_phone, v_email, p_call_at, v_me)
  returning id into v_id;
  perform public._log(p_event, 'guest_updated',
    format('%s citó a %s (%s) para las %s.', public._actor_name(v_me), trim(p_full_name),
           coalesce(nullif(trim(p_guest_role), ''), 'Invitado'), public._hhmi(p_event, p_call_at)),
    1, 'guest', v_id, '{}'::jsonb, false, v_me);
  return v_id;
end $$;

-- p_action: 'reminded' (se le mandó recordatorio), 'arrived' (llegó ahora), 'undo_arrived', 'remove'.
create or replace function public.update_guest(p_guest uuid, p_action text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_guests;
  v_delay int;
begin
  select * into v from event_guests where id = p_guest and removed_at is null for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_coordinator(v.event_id);

  if p_action = 'reminded' then
    update event_guests set reminded_at = now(), reminders = reminders + 1 where id = v.id;
    perform public._log(v.event_id, 'guest_updated',
      format('%s le mandó un recordatorio a %s.', public._actor_name(v_me), v.full_name), 1, 'guest', v.id, '{}'::jsonb, false, v_me);
  elsif p_action = 'arrived' then
    if v.arrived_at is not null then return; end if;
    update event_guests set arrived_at = now() where id = v.id;
    v_delay := round(extract(epoch from (now() - v.call_at)) / 60)::int;
    perform public._log(v.event_id, 'guest_updated',
      format('%s llegó %s.', v.full_name,
             case when v_delay > 0 then format('%s min después de su citación', v_delay)
                  when v_delay < 0 then format('%s min antes de su citación', -v_delay)
                  else 'a su hora' end),
      1, 'guest', v.id, jsonb_build_object('delay_min', v_delay), true, v_me);
  elsif p_action = 'undo_arrived' then
    if v.arrived_at is null then return; end if;
    update event_guests set arrived_at = null where id = v.id;
    perform public._log(v.event_id, 'correction',
      format('%s corrigió: %s todavía no llega.', public._actor_name(v_me), v.full_name), 1, 'guest', v.id, '{}'::jsonb, true, v_me);
  elsif p_action = 'remove' then
    update event_guests set removed_at = now() where id = v.id;
    perform public._log(v.event_id, 'guest_updated',
      format('%s retiró la citación de %s.', public._actor_name(v_me), v.full_name), 1, 'guest', v.id, '{}'::jsonb, false, v_me);
  else
    raise exception 'Acción desconocida.' using errcode = '22023';
  end if;
end $$;

-- Dónde quedó publicado el resultado (el episodio en YouTube, el video del evento...). Niveles 1 y 2.
create or replace function public.set_publish_url(p_event uuid, p_url text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_level smallint;
  v_url text := nullif(trim(coalesce(p_url, '')), '');
begin
  if v_me is null or not public.is_event_team(p_event) then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  select level into v_level from event_members where event_id = p_event and profile_id = v_me;
  if v_level is null or v_level > 2 then
    raise exception 'Esto lo marca el productor general o el productor de campo.' using errcode = '42501';
  end if;
  if v_url is not null and (v_url !~ '^https://[^[:space:]]+\.[^[:space:]]+$' or length(v_url) > 500) then
    raise exception 'Pega el enlace completo, empezando con https://' using errcode = '22023';
  end if;
  if v_url is not distinct from (select publish_url from events where id = p_event) then
    return;
  end if;
  update events set publish_url = v_url where id = p_event;
  perform public._log(p_event, 'published',
    case when v_url is null then format('%s quitó el enlace de publicación.', public._actor_name(v_me))
         else format('%s registró la publicación: %s', public._actor_name(v_me), v_url) end,
    1, 'event', p_event, jsonb_build_object('url', v_url), true, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 8 · Permisos de las funciones y tiempo real
-- ---------------------------------------------------------------------------

revoke execute on function public._seed_event_criteria(uuid, jsonb) from public, anon, authenticated;
revoke execute on function public._events_seed_criteria() from public, anon, authenticated;
revoke execute on function public._require_coordinator(uuid) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.mark_criterion(uuid, boolean, text)',
    'public.rate_production(uuid, int, text)',
    'public.event_score_inputs(uuid, int)',
    'public.close_event(uuid)',
    'public.add_guest(uuid, text, text, timestamptz, text, text)',
    'public.update_guest(uuid, text)',
    'public.set_publish_url(uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table event_criteria; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table event_guests; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===================== 20261130000007_expediente_y_locacion.sql =====================
-- MANDO · Migración 7 · Expediente y locación del evento (decisiones 25 y 26).
--
--   1. Expediente: los documentos que el evento necesita (seguridad, permisos, proveedores, logística,
--      administración y eventualidades). La lista sale de config/expediente.json según el tipo de evento,
--      viaja dentro de la plantilla y se copia al evento al crearlo. Cada documento nace pendiente, con plazo
--      contado desde la hora clave. La productora marca «no aplica» lo que ese evento no necesita.
--   2. Recordatorios: las reglas de reloj avisan cuando a un documento le quedan pocos días (Atención),
--      cuando venció (Crítico) y, si es no negociable y el evento ya llegó a su hora clave, Red Flag.
--   3. Locación: punto de encuentro con mapa, quién coordina, transporte y placa, antecedentes del lugar,
--      zonas killer y puntos ciegos.
-- Toda tabla nueva tiene seguridad por fila y su prueba en tests/db. La bitácora sigue sin poder editarse.

-- ---------------------------------------------------------------------------
-- 1 · Esquema
-- ---------------------------------------------------------------------------

alter type log_kind add value if not exists 'requirement_updated';
alter type log_kind add value if not exists 'location_updated';

create table if not exists event_requirements (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  key         text,                                   -- clave del catálogo; null si se agregó a mano
  category    text not null default 'administracion'
              check (category in ('seguridad', 'permisos', 'proveedores', 'logistica', 'administracion', 'eventualidades')),
  title       text not null check (length(trim(title)) > 0),
  mandatory   boolean not null default false,         -- no negociable
  due_at      timestamptz,
  status      text not null default 'pending' check (status in ('pending', 'done', 'not_applicable')),
  owner_id    uuid references profiles(id),           -- quién debe subirlo
  file_path   text,
  file_name   text,
  sha256      text,
  note        text,
  done_by     uuid references profiles(id),
  done_at     timestamptz,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
create unique index if not exists event_requirements_key_idx on event_requirements (event_id, key) where key is not null;
create index if not exists event_requirements_event_idx on event_requirements (event_id, status, due_at);

alter table event_requirements enable row level security;
-- Contratos, facturas y seguros son internos: solo el equipo los ve. Se escriben con las funciones de abajo.
drop policy if exists event_requirements_read on event_requirements;
create policy event_requirements_read on event_requirements for select to authenticated
  using (public.is_event_team(event_id));

create table if not exists event_locations (
  event_id          uuid primary key references events(id) on delete cascade,
  meeting_point     text,
  map_url           text,
  coordinator       text,
  coordinator_phone text,
  transport_plate   text,
  transport_detail  text,
  antecedents       jsonb not null default '[]'::jsonb,   -- lo que ya pasó antes en este lugar
  killer_zones      text,
  blind_spots       text,
  updated_by        uuid references profiles(id),
  updated_at        timestamptz not null default now()
);

alter table event_locations enable row level security;
drop policy if exists event_locations_read on event_locations;
create policy event_locations_read on event_locations for select to authenticated
  using (public.is_event_team(event_id));

-- ---------------------------------------------------------------------------
-- 2 · El expediente nace con el evento
-- ---------------------------------------------------------------------------

create or replace function public._seed_event_requirements(p_event uuid, p_template jsonb, p_key_time timestamptz) returns void
language plpgsql security definer set search_path = public as $$
begin
  if jsonb_typeof(p_template -> 'documentos') is distinct from 'array' then
    return;
  end if;
  insert into event_requirements (event_id, key, category, title, mandatory, due_at, sort_order)
  select p_event, d.value ->> 'clave',
         coalesce(d.value ->> 'categoria', 'administracion'),
         trim(d.value ->> 'titulo'),
         coalesce((d.value ->> 'no_negociable')::boolean, false),
         case when p_key_time is null then null
              else p_key_time + make_interval(days => coalesce((d.value ->> 'plazo_dias')::int, 0)) end,
         d.ordinality
  from jsonb_array_elements(p_template -> 'documentos') with ordinality d
  where coalesce(trim(d.value ->> 'titulo'), '') <> '' and coalesce(d.value ->> 'clave', '') <> ''
  on conflict do nothing;
end $$;

create or replace function public._events_seed_criteria() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._seed_event_criteria(new.id, new.template);
  perform public._seed_event_requirements(new.id, new.template, new.starts_at);
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Ayudas
-- ---------------------------------------------------------------------------

-- Nivel de quien llama dentro del equipo del evento. Falla si no es del equipo.
create or replace function public._my_level(p_event uuid) returns smallint
language plpgsql stable security definer set search_path = public as $$
declare v_level smallint;
begin
  if auth.uid() is null or p_event is null or not public.is_event_team(p_event) then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  select level into v_level from event_members where event_id = p_event and profile_id = auth.uid();
  return coalesce(v_level, 4);
end $$;

create or replace function public._resolve_requirement_alerts(p_req event_requirements, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._auto_resolve(p_req.event_id, 'documento_pendiente', p_req.id, p_reason, auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Acciones del expediente
-- ---------------------------------------------------------------------------

-- Cualquiera del equipo sube un documento, también después del cierre (facturas, cobranza).
create or replace function public.complete_requirement(
  p_requirement uuid, p_file_path text default null, p_file_name text default null,
  p_sha256 text default null, p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_requirements;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
begin
  select * into v from event_requirements where id = p_requirement for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._my_level(v.event_id);
  if v_path is null and v_note is null then
    raise exception 'Sube el archivo o escribe el dato.' using errcode = '22023';
  end if;
  if v_path is not null and v_path not like v.event_id::text || '/expediente/%' then
    raise exception 'El archivo no pertenece al expediente de este evento.' using errcode = '22023';
  end if;

  update event_requirements
    set status = 'done', file_path = coalesce(v_path, file_path), file_name = case when v_path is null then file_name else nullif(trim(p_file_name), '') end,
        sha256 = case when v_path is null then sha256 else p_sha256 end, note = coalesce(v_note, note),
        done_by = v_me, done_at = now()
    where id = v.id;

  perform public._log(v.event_id, 'requirement_updated',
    format('%s subió «%s» al expediente.', public._actor_name(v_me), v.title),
    1, 'requirement', v.id, jsonb_build_object('status', 'done', 'sha256', p_sha256), false, v_me);
  perform public._resolve_requirement_alerts(v, 'El documento ya está en el expediente.');
end $$;

-- «No aplica» o volver a pendiente: lo deciden los niveles 1 y 2.
create or replace function public.set_requirement_status(p_requirement uuid, p_status text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_requirements;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into v from event_requirements where id = p_requirement for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  if public._my_level(v.event_id) > 2 then
    raise exception 'Esto lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  if p_status not in ('pending', 'not_applicable') then
    raise exception 'Estado desconocido.' using errcode = '22023';
  end if;
  if v.status = p_status then
    return;
  end if;
  if p_status = 'not_applicable' and v.mandatory and v_note is null then
    raise exception 'Es no negociable: explica por qué no aplica en este evento.' using errcode = '22023';
  end if;

  update event_requirements set status = p_status, note = coalesce(v_note, note), done_by = v_me, done_at = now() where id = v.id;
  perform public._log(v.event_id, 'requirement_updated',
    format('%s marcó «%s» como %s.', public._actor_name(v_me), v.title,
           case p_status when 'not_applicable' then 'no aplica' else 'pendiente' end),
    1, 'requirement', v.id, jsonb_build_object('status', p_status, 'note', v_note), false, v_me);
  if p_status = 'not_applicable' then
    perform public._resolve_requirement_alerts(v, 'El documento no aplica en este evento.');
  end if;
end $$;

-- Quién debe subirlo y para cuándo. Niveles 1 y 2.
create or replace function public.plan_requirement(p_requirement uuid, p_owner uuid, p_due_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_requirements;
begin
  select * into v from event_requirements where id = p_requirement for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  if public._my_level(v.event_id) > 2 then
    raise exception 'Esto lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  if p_owner is not null and not exists (
    select 1 from event_members where event_id = v.event_id and profile_id = p_owner and role <> 'viewer') then
    raise exception 'Esa persona no es del equipo de este evento.' using errcode = '22023';
  end if;
  if v.owner_id is not distinct from p_owner and v.due_at is not distinct from p_due_at then
    return;
  end if;
  update event_requirements set owner_id = p_owner, due_at = p_due_at where id = v.id;
  perform public._log(v.event_id, 'requirement_updated',
    format('%s dejó «%s» a cargo de %s%s.', public._actor_name(v_me), v.title,
           coalesce(public._actor_name(p_owner), 'nadie'),
           case when p_due_at is null then '' else format(', con plazo hasta el %s', to_char(p_due_at at time zone (select timezone from events where id = v.event_id), 'DD/MM')) end),
    1, 'requirement', v.id, jsonb_build_object('owner', p_owner, 'due_at', p_due_at), false, v_me);
end $$;

create or replace function public.add_requirement(
  p_event uuid, p_title text, p_category text, p_due_at timestamptz default null, p_mandatory boolean default false
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
begin
  if public._my_level(p_event) > 2 then
    raise exception 'Esto lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  if coalesce(trim(p_title), '') = '' then
    raise exception 'Escribe el nombre del documento.' using errcode = '22023';
  end if;
  insert into event_requirements (event_id, category, title, mandatory, due_at, sort_order)
  values (p_event, coalesce(nullif(p_category, ''), 'administracion'), trim(p_title), coalesce(p_mandatory, false), p_due_at,
          coalesce((select max(sort_order) from event_requirements where event_id = p_event), 0) + 1)
  returning id into v_id;
  perform public._log(p_event, 'requirement_updated',
    format('%s agregó «%s» al expediente.', public._actor_name(v_me), trim(p_title)),
    1, 'requirement', v_id, '{}'::jsonb, false, v_me);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Recordatorios por reloj
-- ---------------------------------------------------------------------------

-- Una sola alerta por documento, que va subiendo de nivel: por vencer → vencido → no negociable vencido.
create or replace function public._evaluate_requirement_rules(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  e events;
  v_now timestamptz := now();
  v_soon jsonb := public._rule(p_event, 'documento_por_vencer');
  v_late jsonb := public._rule(p_event, 'documento_vencido');
  v_flag jsonb := public._rule(p_event, 'documento_no_negociable_vencido');
  v_days int := public._rule_param(v_soon, 'dias_antes', 2)::int;
  v_before int;
  v_after int;
  v_left int;
  v_who text;
  r event_requirements;
begin
  select * into e from events where id = p_event;
  if not found or e.status = 'closed' then
    return 0;
  end if;
  select count(*) into v_before from log_entries where event_id = p_event and kind = 'alert_raised';

  for r in
    select * from event_requirements
    where event_id = p_event and status = 'pending' and due_at is not null
      and due_at - make_interval(days => v_days) <= v_now
  loop
    v_who := case when r.owner_id is null then '' else format(' Responsable: %s.', public._actor_name(r.owner_id)) end;
    if r.due_at < v_now then
      if r.mandatory and e.starts_at is not null and e.starts_at <= v_now then
        perform public._raise_alert(p_event, coalesce((v_flag ->> 'nivel')::int, 4), 'documento_pendiente',
          format('No negociable sin documento: %s', r.title),
          'El evento ya llegó a su hora clave y el documento no está en el expediente.' || v_who, 'requirement', r.id, null);
      else
        perform public._raise_alert(p_event, coalesce((v_late ->> 'nivel')::int, 3), 'documento_pendiente',
          format('Documento vencido: %s', r.title),
          format('Su plazo era el %s.', to_char(r.due_at at time zone e.timezone, 'DD/MM')) ||
            case when r.mandatory then ' Es un requisito no negociable.' else '' end || v_who, 'requirement', r.id, null);
      end if;
    else
      v_left := ceil(extract(epoch from (r.due_at - v_now)) / 86400)::int;
      perform public._raise_alert(p_event, coalesce((v_soon ->> 'nivel')::int, 2), 'documento_pendiente',
        format('Falta subir: %s', r.title),
        format('%s para su plazo.', case when v_left <= 1 then 'Queda menos de 1 día' else format('Quedan %s días', v_left) end) ||
          case when r.mandatory then ' Es un requisito no negociable.' else '' end || v_who, 'requirement', r.id, null);
    end if;
  end loop;

  select count(*) into v_after from log_entries where event_id = p_event and kind = 'alert_raised';
  return v_after - v_before;
end $$;

create or replace function public.evaluate_clock_rules(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_team(p_event);
  return public._evaluate_clock_rules(p_event) + public._evaluate_requirement_rules(p_event);
end $$;

-- Las reglas de la hoja de ruta corren cerca del evento; las del expediente, desde antes y hasta después.
create or replace function public.run_clock_rules_all() returns int
language plpgsql security definer set search_path = public as $$
declare e record; v_total int := 0;
begin
  for e in
    select id,
           (starts_at is not null and starts_at - interval '1 day' <= now()
            and coalesce(ends_at, starts_at) + interval '1 day' >= now()) as near
    from events
    where status in ('planned', 'live')
  loop
    if e.near then
      v_total := v_total + public._evaluate_clock_rules(e.id);
    end if;
    v_total := v_total + public._evaluate_requirement_rules(e.id);
  end loop;
  return v_total;
end $$;

-- ---------------------------------------------------------------------------
-- 6 · Locación
-- ---------------------------------------------------------------------------

-- p_data: meeting_point, map_url, coordinator, coordinator_phone, transport_plate, transport_detail,
--         antecedents (lista de textos), killer_zones, blind_spots. Niveles 1 y 2.
create or replace function public.set_location(p_event uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_url text := nullif(trim(coalesce(p_data ->> 'map_url', '')), '');
  v_antecedents jsonb;
begin
  if public._my_level(p_event) > 2 then
    raise exception 'Esto lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  if (select status from events where id = p_event) = 'closed' then
    raise exception 'El evento está cerrado: ya no acepta cambios.' using errcode = '42501';
  end if;
  if v_url is not null and (v_url !~ '^https://[^[:space:]]+\.[^[:space:]]+$' or length(v_url) > 500) then
    raise exception 'Pega el enlace del mapa completo, empezando con https://' using errcode = '22023';
  end if;
  select coalesce(jsonb_agg(trim(a.value)), '[]'::jsonb) into v_antecedents
  from jsonb_array_elements_text(case when jsonb_typeof(p_data -> 'antecedents') = 'array' then p_data -> 'antecedents' else '[]'::jsonb end) a
  where trim(a.value) <> '';
  if jsonb_array_length(v_antecedents) > 10 then
    raise exception 'Deja como máximo 10 antecedentes.' using errcode = '22023';
  end if;

  insert into event_locations (event_id, meeting_point, map_url, coordinator, coordinator_phone, transport_plate,
                               transport_detail, antecedents, killer_zones, blind_spots, updated_by, updated_at)
  values (p_event,
          nullif(trim(coalesce(p_data ->> 'meeting_point', '')), ''), v_url,
          nullif(trim(coalesce(p_data ->> 'coordinator', '')), ''),
          nullif(regexp_replace(coalesce(p_data ->> 'coordinator_phone', ''), '[^0-9+]', '', 'g'), ''),
          nullif(upper(trim(coalesce(p_data ->> 'transport_plate', ''))), ''),
          nullif(trim(coalesce(p_data ->> 'transport_detail', '')), ''),
          v_antecedents,
          nullif(trim(coalesce(p_data ->> 'killer_zones', '')), ''),
          nullif(trim(coalesce(p_data ->> 'blind_spots', '')), ''),
          v_me, now())
  on conflict (event_id) do update set
    meeting_point = excluded.meeting_point, map_url = excluded.map_url, coordinator = excluded.coordinator,
    coordinator_phone = excluded.coordinator_phone, transport_plate = excluded.transport_plate,
    transport_detail = excluded.transport_detail, antecedents = excluded.antecedents,
    killer_zones = excluded.killer_zones, blind_spots = excluded.blind_spots,
    updated_by = excluded.updated_by, updated_at = excluded.updated_at;

  perform public._log(p_event, 'location_updated',
    format('%s actualizó los datos de la locación.', public._actor_name(v_me)),
    1, 'event', p_event, '{}'::jsonb, false, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 7 · Archivos del expediente, permisos y tiempo real
-- ---------------------------------------------------------------------------

-- Los archivos del expediente van al mismo cubo privado, en <evento>/expediente/. Los sube el equipo,
-- también con el evento cerrado (facturas y cobranza llegan después). Leerlos sigue siendo solo del equipo.
create or replace function public.can_upload_requirement_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) <> 'expediente' or split_part(p_name, '/', 3) = '' then
    return false;
  end if;
  return public.is_event_team(split_part(p_name, '/', 1)::uuid);
end $$;

revoke execute on function public.can_upload_requirement_file(text) from public, anon;
grant execute on function public.can_upload_requirement_file(text) to authenticated;

revoke execute on function public._seed_event_requirements(uuid, jsonb, timestamptz) from public, anon, authenticated;
revoke execute on function public._my_level(uuid) from public, anon, authenticated;
revoke execute on function public._resolve_requirement_alerts(event_requirements, text) from public, anon, authenticated;
revoke execute on function public._evaluate_requirement_rules(uuid) from public, anon, authenticated;
revoke execute on function public.run_clock_rules_all() from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.complete_requirement(uuid, text, text, text, text)',
    'public.set_requirement_status(uuid, text, text)',
    'public.plan_requirement(uuid, uuid, timestamptz)',
    'public.add_requirement(uuid, text, text, timestamptz, boolean)',
    'public.evaluate_clock_rules(uuid)',
    'public.set_location(uuid, jsonb)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists expediente_files_insert on storage.objects;
    create policy expediente_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'evidences' and public.can_upload_requirement_file(name));
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table event_requirements; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table event_locations; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===================== 20261201000008_aprobaciones_del_cliente.sql =====================
-- MANDO · Migración 8 · Aprobaciones del cliente (decisiones 28 y 29).
--
--   1. Elementos base: casting, uniforme, utilería y referencias visuales. La productora sube cada elemento
--      con su foto; el cliente lo aprueba o pide un cambio, en vivo. Cada decisión queda en la bitácora.
--   2. Grupos por evento: salen del tipo de evento (config/aprobaciones.json) y la productora los ajusta
--      según el brief.
--   3. Sin todo aprobado no se empieza: mientras un grupo prendido no tenga elementos o quede algo sin
--      aprobar, las piezas clave del evento no se pueden marcar como empezadas.
-- Toda tabla nueva tiene seguridad por fila y su prueba en tests/db. La bitácora sigue sin poder editarse.

-- ---------------------------------------------------------------------------
-- 1 · Esquema
-- ---------------------------------------------------------------------------

alter type log_kind add value if not exists 'approval_updated';

alter table events add column if not exists approval_groups text[] not null default '{}';

create table if not exists event_approvals (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  group_key   text not null check (group_key in ('casting', 'uniforme', 'utileria', 'referencias')),
  code        text not null,                           -- código corto: C-01, U-02...
  name        text not null check (length(trim(name)) > 0),
  detail      text,
  file_path   text,
  sha256      text,
  version     int not null default 1,                  -- sube cada vez que se reemplaza
  status      text not null default 'pending' check (status in ('pending', 'approved', 'changes_requested')),
  decision_note text,
  decided_by  uuid references profiles(id),
  decided_at  timestamptz,
  created_by  uuid references profiles(id),
  created_at  timestamptz not null default now(),
  removed_at  timestamptz,
  unique (event_id, code)
);
create index if not exists event_approvals_event_idx on event_approvals (event_id, group_key, created_at);

alter table event_approvals enable row level security;
-- El cliente es quien aprueba: todo miembro del evento ve los elementos. Se escriben con las funciones de abajo.
drop policy if exists event_approvals_read on event_approvals;
create policy event_approvals_read on event_approvals for select to authenticated
  using (public.is_event_member(event_id));

-- ---------------------------------------------------------------------------
-- 2 · Los grupos nacen con el evento
-- ---------------------------------------------------------------------------

create or replace function public._events_seed_criteria() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._seed_event_criteria(new.id, new.template);
  perform public._seed_event_requirements(new.id, new.template, new.starts_at);
  if jsonb_typeof(new.template -> 'aprobaciones') = 'array' then
    update events set approval_groups = coalesce((
      select array_agg(a.value ->> 'clave' order by a.ordinality)
      from jsonb_array_elements(new.template -> 'aprobaciones') with ordinality a
      where a.value ->> 'clave' in ('casting', 'uniforme', 'utileria', 'referencias')
    ), '{}') where id = new.id;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Acciones de la productora (niveles 1 a 3)
-- ---------------------------------------------------------------------------

create or replace function public._approval_prefix(p_group text) returns text
language sql immutable as $$
  select case p_group when 'casting' then 'C' when 'uniforme' then 'U' when 'utileria' then 'T' when 'referencias' then 'R' end
$$;

create or replace function public._check_approval_file(p_event uuid, p_path text) returns void
language plpgsql immutable as $$
begin
  if p_path is not null and p_path not like p_event::text || '/aprobaciones/%' then
    raise exception 'La foto no pertenece a las aprobaciones de este evento.' using errcode = '22023';
  end if;
end $$;

-- Qué grupos pide este evento, según el brief. Niveles 1 y 2.
create or replace function public.set_approval_groups(p_event uuid, p_groups text[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_groups text[];
begin
  if public._my_level(p_event) > 2 then
    raise exception 'Esto lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  perform public._require_team(p_event);
  select coalesce(array_agg(g order by array_position(array['casting', 'uniforme', 'utileria', 'referencias'], g)), '{}')
    into v_groups
  from (select distinct unnest(coalesce(p_groups, '{}')) as g) x
  where g in ('casting', 'uniforme', 'utileria', 'referencias');
  if v_groups = (select approval_groups from events where id = p_event) then
    return;
  end if;
  update events set approval_groups = v_groups where id = p_event;
  perform public._log(p_event, 'approval_updated',
    format('%s definió lo que el cliente aprueba antes de empezar: %s.', public._actor_name(v_me),
           case when cardinality(v_groups) = 0 then 'nada' else array_to_string(v_groups, ', ') end),
    1, 'event', p_event, jsonb_build_object('groups', v_groups), true, v_me);
end $$;

create or replace function public.add_approval_item(
  p_event uuid, p_group text, p_name text, p_detail text default null, p_file_path text default null, p_sha256 text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  v_n int;
  v_code text;
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
begin
  perform public._require_coordinator(p_event);
  if public._approval_prefix(p_group) is null then
    raise exception 'Grupo desconocido.' using errcode = '22023';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Escribe el nombre del elemento.' using errcode = '22023';
  end if;
  perform public._check_approval_file(p_event, v_path);
  perform 1 from events where id = p_event for update;   -- un código a la vez
  select count(*) + 1 into v_n from event_approvals where event_id = p_event and group_key = p_group;
  v_code := public._approval_prefix(p_group) || '-' || lpad(v_n::text, 2, '0');

  insert into event_approvals (event_id, group_key, code, name, detail, file_path, sha256, created_by)
  values (p_event, p_group, v_code, trim(p_name), nullif(trim(coalesce(p_detail, '')), ''), v_path, p_sha256, v_me)
  returning id into v_id;
  perform public._log(p_event, 'approval_updated',
    format('%s subió %s «%s» para aprobación.', public._actor_name(v_me), v_code, trim(p_name)),
    1, 'approval', v_id, jsonb_build_object('group', p_group, 'status', 'pending'), true, v_me);
  return v_id;
end $$;

-- Reemplazar vuelve el elemento a «por aprobar». p_action: 'replace' | 'remove'.
create or replace function public.update_approval_item(
  p_item uuid, p_action text, p_name text default null, p_detail text default null,
  p_file_path text default null, p_sha256 text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_approvals;
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
begin
  select * into v from event_approvals where id = p_item and removed_at is null for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_coordinator(v.event_id);

  if p_action = 'replace' then
    perform public._check_approval_file(v.event_id, v_path);
    update event_approvals
      set name = coalesce(nullif(trim(coalesce(p_name, '')), ''), name),
          detail = coalesce(nullif(trim(coalesce(p_detail, '')), ''), detail),
          file_path = coalesce(v_path, file_path), sha256 = case when v_path is null then sha256 else p_sha256 end,
          version = version + 1, status = 'pending', decided_by = null, decided_at = null
      where id = v.id;
    perform public._log(v.event_id, 'approval_updated',
      format('%s reemplazó %s «%s»: vuelve a estar por aprobar.', public._actor_name(v_me), v.code, v.name),
      1, 'approval', v.id, jsonb_build_object('group', v.group_key, 'status', 'pending', 'version', v.version + 1), true, v_me);
  elsif p_action = 'remove' then
    update event_approvals set removed_at = now() where id = v.id;
    perform public._log(v.event_id, 'approval_updated',
      format('%s retiró %s «%s».', public._actor_name(v_me), v.code, v.name),
      1, 'approval', v.id, jsonb_build_object('group', v.group_key, 'removed', true), true, v_me);
  else
    raise exception 'Acción desconocida.' using errcode = '22023';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · La decisión del cliente
-- ---------------------------------------------------------------------------

-- Aprueba el cliente. El productor general puede registrar una aprobación que el cliente dio por otro medio,
-- y debe decir cómo la recibió. Pedir un cambio siempre lleva el motivo.
create or replace function public.decide_approval(p_item uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_approvals;
  v_role event_role;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_status text;
begin
  select * into v from event_approvals where id = p_item and removed_at is null for update;
  if not found or v_me is null then
    raise exception 'No tienes permiso para decidir esto.' using errcode = '42501';
  end if;
  v_role := public.my_event_role(v.event_id);
  if v_role is null or v_role = 'producer' then
    raise exception 'La aprobación la da el cliente.' using errcode = '42501';
  end if;
  if (select status from events where id = v.event_id) = 'closed' then
    raise exception 'El evento está cerrado: ya no acepta cambios.' using errcode = '42501';
  end if;
  if p_approve is null then
    raise exception 'Indica si apruebas o pides un cambio.' using errcode = '22023';
  end if;
  if not p_approve and v_note is null then
    raise exception 'Cuenta qué hay que cambiar.' using errcode = '22023';
  end if;
  if v_role = 'backend' and v_note is null then
    raise exception 'Anota cómo te dio el cliente su aprobación (llamada, correo, WhatsApp).' using errcode = '22023';
  end if;

  v_status := case when p_approve then 'approved' else 'changes_requested' end;
  update event_approvals set status = v_status, decision_note = v_note, decided_by = v_me, decided_at = now() where id = v.id;
  perform public._log(v.event_id, 'approval_updated',
    case
      when v_role = 'backend' then format('%s registró que el cliente %s %s «%s»: %s', public._actor_name(v_me),
                                          case when p_approve then 'aprobó' else 'pidió un cambio en' end, v.code, v.name, v_note)
      when p_approve then format('%s aprobó %s «%s».', public._actor_name(v_me), v.code, v.name)
      else format('%s pidió un cambio en %s «%s»: %s', public._actor_name(v_me), v.code, v.name, v_note)
    end,
    case when p_approve then 1 else 2 end, 'approval', v.id,
    jsonb_build_object('group', v.group_key, 'status', v_status, 'version', v.version, 'on_behalf', v_role = 'backend'), true, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Sin todo aprobado no se empieza
-- ---------------------------------------------------------------------------

-- Texto con lo que falta, o null si el evento está listo. La misma cuenta que usa la pantalla.
create or replace function public._approvals_missing(p_event uuid) returns text
language sql stable security definer set search_path = public as $$
  select string_agg(
           case when t.total = 0 then g.name || ': falta subirlo' else g.name || ': ' || t.open || ' por aprobar' end,
           '; ' order by g.ord)
  from events e
  cross join lateral unnest(e.approval_groups) with ordinality as u(key, ord0)
  join (values ('casting', 'Casting', 1), ('uniforme', 'Uniforme', 2), ('utileria', 'Utilería', 3), ('referencias', 'Referencias visuales', 4))
       as g(key, name, ord) on g.key = u.key
  cross join lateral (
    select count(*) as total, count(*) filter (where a.status <> 'approved') as open
    from event_approvals a where a.event_id = e.id and a.group_key = u.key and a.removed_at is null
  ) t
  where e.id = p_event and (t.total = 0 or t.open > 0)
$$;

create or replace function public._route_items_approval_gate() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_missing text;
begin
  if new.is_milestone and old.actual_start is null and new.actual_start is not null then
    v_missing := public._approvals_missing(new.event_id);
    if v_missing is not null then
      raise exception 'No se puede empezar «%»: falta la aprobación del cliente (%).', new.title, v_missing using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists route_items_approval_gate on route_items;
create trigger route_items_approval_gate before update of actual_start on route_items
  for each row execute function public._route_items_approval_gate();

-- ---------------------------------------------------------------------------
-- 6 · Fotos, permisos y tiempo real
-- ---------------------------------------------------------------------------

-- Las fotos van al cubo privado, en <evento>/aprobaciones/. Las sube el equipo; las ve todo miembro del evento,
-- porque el cliente tiene que verlas para aprobar.
create or replace function public.can_upload_approval_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) <> 'aprobaciones' or split_part(p_name, '/', 3) = '' then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  return public.is_event_team(v_event) and coalesce((select status from events where id = v_event) <> 'closed', false);
end $$;

create or replace function public.can_read_approval_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) <> 'aprobaciones' then
    return false;
  end if;
  return public.is_event_member(split_part(p_name, '/', 1)::uuid);
end $$;

revoke execute on function public.can_upload_approval_file(text) from public, anon;
revoke execute on function public.can_read_approval_file(text) from public, anon;
grant execute on function public.can_upload_approval_file(text) to authenticated;
grant execute on function public.can_read_approval_file(text) to authenticated;

revoke execute on function public._approval_prefix(text) from public, anon, authenticated;
revoke execute on function public._check_approval_file(uuid, text) from public, anon, authenticated;
revoke execute on function public._approvals_missing(uuid) from public, anon, authenticated;
revoke execute on function public._route_items_approval_gate() from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.set_approval_groups(uuid, text[])',
    'public.add_approval_item(uuid, text, text, text, text, text)',
    'public.update_approval_item(uuid, text, text, text, text, text)',
    'public.decide_approval(uuid, boolean, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists aprobaciones_files_insert on storage.objects;
    create policy aprobaciones_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'evidences' and public.can_upload_approval_file(name));
    drop policy if exists aprobaciones_files_read on storage.objects;
    create policy aprobaciones_files_read on storage.objects for select to authenticated
      using (bucket_id = 'evidences' and public.can_read_approval_file(name));
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table event_approvals; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===================== 20261202000009_planificacion.sql =====================
-- MANDO · Migración 9 · Planificación: los 5 elementos y el candado del timeline (decisiones 30 a 33).
--
--   1. Base de personas de la organización: se registran una vez (nombre, DNI, vigencia, foto) y en cada evento
--      se eligen con un check.
--   2. Lista técnica del evento, con obligatorios y «por completar» hasta 24 o 2 horas antes.
--   3. Presupuesto: monto global que el cliente aprueba; el desglose lo ve la productora solo si el productor
--      general lo habilita.
--   4. Los 5 elementos (legal, personal, técnico, presupuesto, aprobaciones): mientras falte uno, las piezas clave
--      no se pueden marcar como empezadas.
-- Toda tabla nueva tiene seguridad por fila y su prueba en tests/db. La bitácora sigue sin poder editarse.

alter type log_kind add value if not exists 'planning_updated';

alter table events add column if not exists planning_gate boolean not null default false;

-- ---------------------------------------------------------------------------
-- 1 · Personas
-- ---------------------------------------------------------------------------

create table if not exists people (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  full_name       text not null check (length(trim(full_name)) > 0),
  doc_number      text,                       -- DNI o carné de extranjería
  doc_expires_on  date,
  doc_path        text,                       -- copia del DNI, en el cubo privado
  photo_path      text,
  phone           text,
  default_role    text,
  created_by      uuid references profiles(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, doc_number)
);

create table if not exists event_people (
  event_id   uuid not null references events(id) on delete cascade,
  person_id  uuid not null references people(id) on delete cascade,
  role       text not null check (length(trim(role)) > 0),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  primary key (event_id, person_id)
);

-- Quién maneja la base de personas: el administrador de la organización y los niveles 1 y 2 de sus eventos.
create or replace function public.can_manage_people(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_org_admin(p_org)
      or exists (select 1 from event_members m join events e on e.id = m.event_id
                 where e.organization_id = p_org and m.profile_id = auth.uid()
                   and m.role <> 'viewer' and coalesce(m.level, 4) <= 2)
$$;

alter table people enable row level security;
alter table event_people enable row level security;
-- Los datos personales (DNI, teléfono) solo los leen quienes manejan la base. El resto del equipo ve nombre,
-- rol y foto a través de event_people_board().
drop policy if exists people_read on people;
create policy people_read on people for select to authenticated using (public.can_manage_people(organization_id));
drop policy if exists event_people_read on event_people;
create policy event_people_read on event_people for select to authenticated using (public.is_event_team(event_id));

create or replace function public._person_doc_state(p people, p_date date) returns text
language sql immutable as $$
  select case
    when p.doc_number is null or p.doc_path is null then 'sin_dni'
    when p.doc_expires_on is null then 'sin_vigencia'
    when p.doc_expires_on < p_date then 'vencido'
    else 'vigente' end
$$;

-- Fecha contra la que se revisa la vigencia: el día del evento.
create or replace function public._event_day(p_event uuid) returns date
language sql stable security definer set search_path = public as $$
  select coalesce((starts_at at time zone timezone)::date, current_date) from events where id = p_event
$$;

create or replace function public._check_person_file(p_org uuid, p_path text) returns void
language plpgsql immutable as $$
begin
  if p_path is not null and p_path not like 'personas/' || p_org::text || '/%' then
    raise exception 'El archivo no pertenece a la base de personas de esta organización.' using errcode = '22023';
  end if;
end $$;

create or replace function public._require_planner(p_event uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if public._my_level(p_event) > 2 then
    raise exception 'Esto lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  perform public._require_team(p_event);
end $$;

-- Registrar o corregir a una persona. Si el DNI ya está en la base, se actualiza esa ficha: nadie se registra dos veces.
create or replace function public.save_person(
  p_event uuid, p_person uuid, p_full_name text, p_doc_number text default null, p_doc_expires_on date default null,
  p_phone text default null, p_default_role text default null, p_photo_path text default null, p_doc_path text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_org uuid;
  v_id uuid := p_person;
  v_doc text := nullif(regexp_replace(coalesce(p_doc_number, ''), '\s', '', 'g'), '');
  v_photo text := nullif(trim(coalesce(p_photo_path, '')), '');
  v_copy text := nullif(trim(coalesce(p_doc_path, '')), '');
begin
  perform public._require_planner(p_event);
  select organization_id into v_org from events where id = p_event;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Escribe el nombre completo.' using errcode = '22023';
  end if;
  perform public._check_person_file(v_org, v_photo);
  perform public._check_person_file(v_org, v_copy);
  if v_id is null and v_doc is not null then
    select id into v_id from people where organization_id = v_org and doc_number = v_doc;
  end if;
  if v_id is null then
    insert into people (organization_id, full_name, doc_number, doc_expires_on, phone, default_role, photo_path, doc_path, created_by)
    values (v_org, trim(p_full_name), v_doc, p_doc_expires_on, nullif(trim(coalesce(p_phone, '')), ''),
            nullif(trim(coalesce(p_default_role, '')), ''), v_photo, v_copy, v_me)
    returning id into v_id;
  else
    update people set
      full_name = trim(p_full_name),
      doc_number = coalesce(v_doc, doc_number),
      doc_expires_on = coalesce(p_doc_expires_on, doc_expires_on),
      phone = coalesce(nullif(trim(coalesce(p_phone, '')), ''), phone),
      default_role = coalesce(nullif(trim(coalesce(p_default_role, '')), ''), default_role),
      photo_path = coalesce(v_photo, photo_path),
      doc_path = coalesce(v_copy, doc_path),
      updated_at = now()
    where id = v_id and organization_id = v_org;
    if not found then
      raise exception 'Esa persona no está en la base de esta organización.' using errcode = '42501';
    end if;
  end if;
  return v_id;
end $$;

-- Elegir (o quitar) a una persona para este evento.
create or replace function public.assign_person(p_event uuid, p_person uuid, p_role text, p_assigned boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_person people;
  v_role text;
begin
  perform public._require_planner(p_event);
  select p.* into v_person from people p join events e on e.organization_id = p.organization_id where p.id = p_person and e.id = p_event;
  if not found then
    raise exception 'Esa persona no está en la base de esta organización.' using errcode = '42501';
  end if;
  if not coalesce(p_assigned, true) then
    delete from event_people where event_id = p_event and person_id = p_person;
    if found then
      perform public._log(p_event, 'planning_updated', format('%s quitó a %s del personal.', public._actor_name(v_me), v_person.full_name),
        1, 'person', p_person, '{}'::jsonb, false, v_me);
    end if;
    return;
  end if;
  v_role := coalesce(nullif(trim(coalesce(p_role, '')), ''), v_person.default_role);
  if v_role is null then
    raise exception 'Indica qué hace esta persona en el evento.' using errcode = '22023';
  end if;
  insert into event_people (event_id, person_id, role, created_by) values (p_event, p_person, v_role, v_me)
  on conflict (event_id, person_id) do update set role = excluded.role;
  perform public._log(p_event, 'planning_updated', format('%s sumó a %s como %s.', public._actor_name(v_me), v_person.full_name, v_role),
    1, 'person', p_person, jsonb_build_object('role', v_role), false, v_me);
end $$;

-- La lista que ve la pantalla. Niveles 1 y 2: toda la base, con DNI. Niveles 3 y 4: solo el personal del evento, sin datos personales.
create or replace function public.event_people_board(p_event uuid)
returns table (person_id uuid, full_name text, default_role text, role text, assigned boolean, photo_path text,
               doc_state text, doc_number text, doc_expires_on date, doc_path text, phone text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_full boolean := public._my_level(p_event) <= 2;   -- también exige ser del equipo
  v_day date := public._event_day(p_event);
begin
  return query
    select p.id, p.full_name, p.default_role, ep.role, ep.person_id is not null, p.photo_path,
           public._person_doc_state(p, v_day),
           case when v_full then p.doc_number end, case when v_full then p.doc_expires_on end,
           case when v_full then p.doc_path end, case when v_full then p.phone end
    from people p
    join events e on e.id = p_event and e.organization_id = p.organization_id
    left join event_people ep on ep.event_id = p_event and ep.person_id = p.id
    where v_full or ep.person_id is not null
    order by (ep.person_id is null), p.full_name;
end $$;

-- ---------------------------------------------------------------------------
-- 2 · Lista técnica
-- ---------------------------------------------------------------------------

create table if not exists event_tech_items (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references events(id) on delete cascade,
  category     text not null default 'otros',
  title        text not null check (length(trim(title)) > 0),
  detail       text,                         -- modelo, medidas, cantidad de canales...
  quantity     int not null default 1 check (quantity > 0),
  mandatory    boolean not null default false,
  due_hours    int check (due_hours in (24, 2)),   -- lo no obligatorio se completa hasta tantas horas antes
  status       text not null default 'pending' check (status in ('pending', 'confirmed', 'not_applicable')),
  confirmed_by uuid references profiles(id),
  confirmed_at timestamptz,
  sort_order   int not null default 0,
  created_by   uuid references profiles(id),
  created_at   timestamptz not null default now()
);
create index if not exists event_tech_items_event_idx on event_tech_items (event_id, sort_order);

alter table event_tech_items enable row level security;
drop policy if exists event_tech_items_read on event_tech_items;
create policy event_tech_items_read on event_tech_items for select to authenticated using (public.is_event_team(event_id));

create or replace function public.add_tech_item(
  p_event uuid, p_category text, p_title text, p_detail text default null, p_quantity int default 1,
  p_mandatory boolean default false, p_due_hours int default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_me uuid := auth.uid();
begin
  perform public._require_coordinator(p_event);
  if coalesce(trim(p_title), '') = '' then
    raise exception 'Escribe qué equipo es.' using errcode = '22023';
  end if;
  if p_due_hours is not null and p_due_hours not in (24, 2) then
    raise exception 'El plazo es de 24 o de 2 horas antes.' using errcode = '22023';
  end if;
  insert into event_tech_items (event_id, category, title, detail, quantity, mandatory, due_hours, sort_order, created_by)
  values (p_event, coalesce(nullif(trim(p_category), ''), 'otros'), trim(p_title), nullif(trim(coalesce(p_detail, '')), ''),
          greatest(coalesce(p_quantity, 1), 1), coalesce(p_mandatory, false),
          case when coalesce(p_mandatory, false) then null else p_due_hours end,
          (select coalesce(max(sort_order), 0) + 1 from event_tech_items where event_id = p_event), v_me)
  returning id into v_id;
  perform public._log(p_event, 'planning_updated', format('%s agregó a la lista técnica: %s.', public._actor_name(v_me), trim(p_title)),
    1, 'tech_item', v_id, '{}'::jsonb, false, v_me);
  return v_id;
end $$;

-- Confirmar, volver a pendiente o marcar «no aplica». Sacar un obligatorio lo deciden los niveles 1 y 2.
create or replace function public.set_tech_item(p_item uuid, p_status text, p_detail text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v event_tech_items; v_me uuid := auth.uid();
begin
  select * into v from event_tech_items where id = p_item for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_coordinator(v.event_id);
  if p_status not in ('pending', 'confirmed', 'not_applicable') then
    raise exception 'Estado desconocido.' using errcode = '22023';
  end if;
  if p_status = 'not_applicable' and v.mandatory and public._my_level(v.event_id) > 2 then
    raise exception 'Sacar un obligatorio lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  update event_tech_items
    set status = p_status, detail = coalesce(nullif(trim(coalesce(p_detail, '')), ''), detail),
        confirmed_by = case when p_status = 'confirmed' then v_me end,
        confirmed_at = case when p_status = 'confirmed' then now() end
    where id = v.id;
  if p_status <> v.status then
    perform public._log(v.event_id, 'planning_updated',
      format('%s %s en la lista técnica: %s.', public._actor_name(v_me),
             case p_status when 'confirmed' then 'confirmó' when 'not_applicable' then 'marcó «no aplica»' else 'volvió a pendiente' end, v.title),
      1, 'tech_item', v.id, jsonb_build_object('status', p_status), false, v_me);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Presupuesto
-- ---------------------------------------------------------------------------

create table if not exists event_budgets (
  event_id          uuid primary key references events(id) on delete cascade,
  currency          text not null default 'PEN',
  total             numeric(12, 2) not null check (total > 0),
  breakdown_visible boolean not null default false,   -- ¿la productora ve el desglose?
  status            text not null default 'sent' check (status in ('sent', 'approved', 'changes_requested')),
  decision_note     text,
  decided_by        uuid references profiles(id),
  decided_at        timestamptz,
  updated_by        uuid references profiles(id),
  updated_at        timestamptz not null default now()
);

create table if not exists event_budget_lines (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  concept_key text,                            -- clave de config/costos-referencia.json, si aplica
  title       text not null check (length(trim(title)) > 0),
  quantity    numeric(10, 2) not null default 1 check (quantity > 0),
  unit_cost   numeric(12, 2) not null check (unit_cost >= 0),
  created_at  timestamptz not null default now()
);
create index if not exists event_budget_lines_event_idx on event_budget_lines (event_id, created_at);

-- El monto global lo ven el cliente (lo aprueba) y los niveles 1 y 2. El desglose, el productor general siempre
-- y el productor de campo solo si se le habilitó. Coordinación y técnicos no ven montos.
create or replace function public.can_see_budget(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_members m where m.event_id = p_event and m.profile_id = auth.uid()
                 and (m.role = 'viewer' or coalesce(m.level, 4) <= 2))
$$;
create or replace function public.can_see_budget_lines(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_members m where m.event_id = p_event and m.profile_id = auth.uid()
                 and (m.role = 'backend'
                      or (m.role = 'producer' and coalesce(m.level, 4) <= 2
                          and coalesce((select breakdown_visible from event_budgets b where b.event_id = p_event), false))))
$$;

alter table event_budgets enable row level security;
alter table event_budget_lines enable row level security;
drop policy if exists event_budgets_read on event_budgets;
create policy event_budgets_read on event_budgets for select to authenticated using (public.can_see_budget(event_id));
drop policy if exists event_budget_lines_read on event_budget_lines;
create policy event_budget_lines_read on event_budget_lines for select to authenticated using (public.can_see_budget_lines(event_id));

create or replace function public._require_backend(p_event uuid) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'El presupuesto lo maneja el productor general.' using errcode = '42501';
  end if;
end $$;

-- Cargar o cambiar el monto. Si el monto cambia, el cliente tiene que aprobarlo de nuevo.
create or replace function public.set_budget(p_event uuid, p_total numeric, p_breakdown_visible boolean default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_old event_budgets;
begin
  perform public._require_backend(p_event);
  if p_total is null or p_total <= 0 then
    raise exception 'Escribe el monto del presupuesto.' using errcode = '22023';
  end if;
  select * into v_old from event_budgets where event_id = p_event for update;
  if not found then
    insert into event_budgets (event_id, total, breakdown_visible, updated_by)
    values (p_event, p_total, coalesce(p_breakdown_visible, false), v_me);
    perform public._log(p_event, 'planning_updated', format('%s cargó el presupuesto para aprobación del cliente.', public._actor_name(v_me)),
      1, 'budget', p_event, '{}'::jsonb, true, v_me);
    return;
  end if;
  update event_budgets set
    total = p_total, breakdown_visible = coalesce(p_breakdown_visible, breakdown_visible),
    status = case when p_total <> v_old.total then 'sent' else status end,
    decision_note = case when p_total <> v_old.total then null else decision_note end,
    decided_by = case when p_total <> v_old.total then null else decided_by end,
    decided_at = case when p_total <> v_old.total then null else decided_at end,
    updated_by = v_me, updated_at = now()
  where event_id = p_event;
  if p_total <> v_old.total then
    perform public._log(p_event, 'planning_updated', format('%s cambió el presupuesto: vuelve a estar por aprobar.', public._actor_name(v_me)),
      1, 'budget', p_event, '{}'::jsonb, true, v_me);
  elsif coalesce(p_breakdown_visible, v_old.breakdown_visible) <> v_old.breakdown_visible then
    perform public._log(p_event, 'planning_updated',
      format('%s %s el desglose del presupuesto a la productora.', public._actor_name(v_me),
             case when p_breakdown_visible then 'habilitó' else 'ocultó' end),
      1, 'budget', p_event, '{}'::jsonb, false, v_me);
  end if;
end $$;

create or replace function public.add_budget_line(p_event uuid, p_title text, p_quantity numeric, p_unit_cost numeric, p_concept_key text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform public._require_backend(p_event);
  if coalesce(trim(p_title), '') = '' or p_quantity is null or p_quantity <= 0 or p_unit_cost is null or p_unit_cost < 0 then
    raise exception 'Completa la partida: qué es, cuántos y cuánto cuesta cada uno.' using errcode = '22023';
  end if;
  insert into event_budget_lines (event_id, concept_key, title, quantity, unit_cost)
  values (p_event, nullif(trim(coalesce(p_concept_key, '')), ''), trim(p_title), p_quantity, p_unit_cost)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.remove_budget_line(p_line uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_event uuid;
begin
  select event_id into v_event from event_budget_lines where id = p_line;
  if v_event is null then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_backend(v_event);
  delete from event_budget_lines where id = p_line;
end $$;

-- Aprueba el cliente. El productor general puede registrar una aprobación recibida por otro medio, diciendo cómo.
create or replace function public.decide_budget(p_event uuid, p_approve boolean, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_role event_role := public.my_event_role(p_event);
  v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  if v_me is null or v_role is null or v_role = 'producer' then
    raise exception 'El presupuesto lo aprueba el cliente.' using errcode = '42501';
  end if;
  if (select status from events where id = p_event) = 'closed' then
    raise exception 'El evento está cerrado: ya no acepta cambios.' using errcode = '42501';
  end if;
  if p_approve is null or (not p_approve and v_note is null) then
    raise exception 'Cuenta qué hay que cambiar.' using errcode = '22023';
  end if;
  if v_role = 'backend' and v_note is null then
    raise exception 'Anota cómo te dio el cliente su aprobación (llamada, correo, WhatsApp).' using errcode = '22023';
  end if;
  update event_budgets set status = case when p_approve then 'approved' else 'changes_requested' end,
         decision_note = v_note, decided_by = v_me, decided_at = now()
  where event_id = p_event;
  if not found then
    raise exception 'Todavía no hay un presupuesto cargado.' using errcode = '22023';
  end if;
  perform public._log(p_event, 'planning_updated',
    case
      when v_role = 'backend' then format('%s registró que el cliente %s el presupuesto: %s', public._actor_name(v_me),
                                          case when p_approve then 'aprobó' else 'pidió un cambio en' end, v_note)
      when p_approve then format('%s aprobó el presupuesto.', public._actor_name(v_me))
      else format('%s pidió un cambio en el presupuesto: %s', public._actor_name(v_me), v_note)
    end,
    case when p_approve then 1 else 2 end, 'budget', p_event, jsonb_build_object('approved', p_approve), true, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Los 5 elementos y el candado
-- ---------------------------------------------------------------------------

create or replace function public._planning_status(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_day date := public._event_day(p_event);
  v_docs_total int; v_docs_open int; v_people int; v_people_bad int;
  v_tech_total int; v_tech_must int; v_tech_open int;
  v_budget text; v_approvals text;
  v_missing text[];
  v_out jsonb := '[]'::jsonb;
begin
  -- Legal: documentos no negociables y la identidad del equipo.
  select count(*), count(*) filter (where status = 'pending') into v_docs_total, v_docs_open
    from event_requirements where event_id = p_event and mandatory and status <> 'not_applicable';
  select count(*), count(*) filter (where public._person_doc_state(p, v_day) <> 'vigente' or p.photo_path is null)
    into v_people, v_people_bad
    from event_people ep join people p on p.id = ep.person_id where ep.event_id = p_event;
  v_missing := '{}';
  if v_docs_open > 0 then v_missing := v_missing || case when v_docs_open = 1 then '1 documento no negociable por subir' else format('%s documentos no negociables por subir', v_docs_open) end; end if;
  if v_people_bad > 0 then v_missing := v_missing || case when v_people_bad = 1 then '1 persona sin foto o sin DNI vigente' else format('%s personas sin foto o sin DNI vigente', v_people_bad) end; end if;
  v_out := v_out || jsonb_build_object('key', 'legal', 'ready', cardinality(v_missing) = 0,
    'done', (v_docs_total - v_docs_open) + (v_people - v_people_bad), 'total', v_docs_total + v_people, 'missing', to_jsonb(v_missing));

  -- Personal: al menos una persona elegida.
  v_out := v_out || jsonb_build_object('key', 'personal', 'ready', v_people > 0, 'done', v_people, 'total', greatest(v_people, 1),
    'missing', case when v_people > 0 then '[]'::jsonb else '["Falta elegir al personal"]'::jsonb end);

  -- Técnico: los obligatorios confirmados.
  select count(*) filter (where status <> 'not_applicable'),
         count(*) filter (where mandatory and status <> 'not_applicable'),
         count(*) filter (where mandatory and status = 'pending')
    into v_tech_total, v_tech_must, v_tech_open from event_tech_items where event_id = p_event;
  v_missing := '{}';
  if v_tech_total = 0 then v_missing := v_missing || 'Falta la lista técnica'::text;
  elsif v_tech_open > 0 then v_missing := v_missing || case when v_tech_open = 1 then '1 obligatorio por confirmar' else format('%s obligatorios por confirmar', v_tech_open) end; end if;
  v_out := v_out || jsonb_build_object('key', 'tecnico', 'ready', cardinality(v_missing) = 0,
    'done', v_tech_must - v_tech_open, 'total', greatest(v_tech_must, 1), 'missing', to_jsonb(v_missing));

  -- Presupuesto: aprobado por el cliente.
  select status into v_budget from event_budgets where event_id = p_event;
  v_out := v_out || jsonb_build_object('key', 'presupuesto', 'ready', coalesce(v_budget = 'approved', false),
    'done', case when v_budget = 'approved' then 1 else 0 end, 'total', 1,
    'missing', case v_budget when 'approved' then '[]'::jsonb
                 when 'sent' then '["Falta la aprobación del cliente"]'::jsonb
                 when 'changes_requested' then '["El cliente pidió un cambio"]'::jsonb
                 else '["Falta cargar el presupuesto"]'::jsonb end);

  -- Aprobaciones del cliente: la misma cuenta de la migración 8.
  v_approvals := public._approvals_missing(p_event);
  v_out := v_out || jsonb_build_object('key', 'aprobaciones', 'ready', v_approvals is null,
    'done', (select count(*) from event_approvals a join events e on e.id = a.event_id
             where a.event_id = p_event and a.removed_at is null and a.status = 'approved' and a.group_key = any (e.approval_groups)),
    'total', greatest((select count(*) from event_approvals a join events e on e.id = a.event_id
             where a.event_id = p_event and a.removed_at is null and a.group_key = any (e.approval_groups)), 1),
    'missing', case when v_approvals is null then '[]'::jsonb else to_jsonb(string_to_array(v_approvals, '; ')) end);
  return v_out;
end $$;

-- Lo que lee la pantalla. La ve todo miembro del evento: el cliente también necesita saber qué falta.
create or replace function public.planning_status(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_event_member(p_event) then
    raise exception 'No tienes permiso para ver este evento.' using errcode = '42501';
  end if;
  return jsonb_build_object('gate', (select planning_gate from events where id = p_event), 'elements', public._planning_status(p_event));
end $$;

-- Texto con lo que falta para empezar, o null. Eventos con candado: los 5 elementos. El resto: solo aprobaciones.
create or replace function public._planning_missing(p_event uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when (select planning_gate from events where id = p_event) then (
    select string_agg((case e ->> 'key' when 'legal' then 'Legal' when 'personal' then 'Personal' when 'tecnico' then 'Técnico' when 'presupuesto' then 'Presupuesto' else 'Aprobaciones' end) || ': ' || (select string_agg(m, ', ') from jsonb_array_elements_text(e -> 'missing') m), '; ')
    from jsonb_array_elements(public._planning_status(p_event)) e where not (e ->> 'ready')::boolean
  ) else public._approvals_missing(p_event) end
$$;

create or replace function public._route_items_approval_gate() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_missing text;
begin
  if new.is_milestone and old.actual_start is null and new.actual_start is not null then
    v_missing := public._planning_missing(new.event_id);
    if v_missing is not null then
      raise exception 'No se puede empezar «%»: falta completar la planificación (%).', new.title, v_missing using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- Los eventos nuevos nacen con el candado y con su lista técnica.
create or replace function public._events_seed_criteria() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform public._seed_event_criteria(new.id, new.template);
  perform public._seed_event_requirements(new.id, new.template, new.starts_at);
  if jsonb_typeof(new.template -> 'aprobaciones') = 'array' then
    update events set approval_groups = coalesce((
      select array_agg(a.value ->> 'clave' order by a.ordinality)
      from jsonb_array_elements(new.template -> 'aprobaciones') with ordinality a
      where a.value ->> 'clave' in ('casting', 'uniforme', 'utileria', 'referencias')
    ), '{}') where id = new.id;
  end if;
  if jsonb_typeof(new.template -> 'tecnica') = 'array' then
    insert into event_tech_items (event_id, category, title, mandatory, due_hours, sort_order)
    select new.id, coalesce(t.value ->> 'categoria', 'otros'), trim(t.value ->> 'titulo'),
           coalesce((t.value ->> 'obligatorio')::boolean, false),
           case when (t.value ->> 'plazo_horas') in ('24', '2') and not coalesce((t.value ->> 'obligatorio')::boolean, false)
                then (t.value ->> 'plazo_horas')::int end,
           t.ordinality
    from jsonb_array_elements(new.template -> 'tecnica') with ordinality t
    where coalesce(trim(t.value ->> 'titulo'), '') <> '';
  end if;
  if (new.template ->> 'planificacion') = 'true' then
    update events set planning_gate = true where id = new.id;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Archivos, permisos y tiempo real
-- ---------------------------------------------------------------------------

-- Fotos y copias de DNI: personas/<organización>/foto|dni/<archivo>. Las suben quienes manejan la base.
-- La foto la ve el equipo de los eventos de esa organización; la copia del DNI, solo quienes manejan la base.
create or replace function public.can_upload_person_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if split_part(p_name, '/', 1) <> 'personas' or split_part(p_name, '/', 3) not in ('foto', 'dni') or split_part(p_name, '/', 4) = ''
     or split_part(p_name, '/', 2) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.can_manage_people(split_part(p_name, '/', 2)::uuid);
end $$;

create or replace function public.can_read_person_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid;
begin
  if split_part(p_name, '/', 1) <> 'personas' or split_part(p_name, '/', 3) not in ('foto', 'dni')
     or split_part(p_name, '/', 2) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_org := split_part(p_name, '/', 2)::uuid;
  if public.can_manage_people(v_org) then return true; end if;
  return split_part(p_name, '/', 3) = 'foto'
     and exists (select 1 from event_members m join events e on e.id = m.event_id
                 where e.organization_id = v_org and m.profile_id = auth.uid() and m.role <> 'viewer');
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public._person_doc_state(people, date)', 'public._event_day(uuid)', 'public._check_person_file(uuid, text)',
    'public._require_planner(uuid)', 'public._require_backend(uuid)', 'public._planning_status(uuid)', 'public._planning_missing(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.can_manage_people(uuid)', 'public.can_see_budget(uuid)', 'public.can_see_budget_lines(uuid)',
    'public.can_upload_person_file(text)', 'public.can_read_person_file(text)',
    'public.save_person(uuid, uuid, text, text, date, text, text, text, text)',
    'public.assign_person(uuid, uuid, text, boolean)', 'public.event_people_board(uuid)',
    'public.add_tech_item(uuid, text, text, text, int, boolean, int)', 'public.set_tech_item(uuid, text, text)',
    'public.set_budget(uuid, numeric, boolean)', 'public.add_budget_line(uuid, text, numeric, numeric, text)',
    'public.remove_budget_line(uuid)', 'public.decide_budget(uuid, boolean, text)', 'public.planning_status(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

do $$
declare t text;
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists personas_files_insert on storage.objects;
    create policy personas_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'evidences' and public.can_upload_person_file(name));
    drop policy if exists personas_files_read on storage.objects;
    create policy personas_files_read on storage.objects for select to authenticated
      using (bucket_id = 'evidences' and public.can_read_person_file(name));
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['event_people', 'event_tech_items', 'event_budgets'] loop
      begin execute format('alter publication supabase_realtime add table %I', t); exception when duplicate_object then null; end;
    end loop;
  end if;
end $$;


-- ===================== 20261203000010_tiempos_del_timeline.sql =====================
-- Tiempos del timeline (decisión 34).
-- La productora estima cuánto toma cada actividad. La estimación no mueve la hoja de ruta:
-- el plan solo cambia con una solicitud de cambio. MANDO compara ambas y avisa lo que no cuadra.

alter table route_items
  add column if not exists estimated_minutes int check (estimated_minutes between 5 and 1440),
  add column if not exists estimated_by uuid references profiles(id),
  add column if not exists estimated_at timestamptz;

create or replace function public.set_estimate(p_item uuid, p_minutes int) returns void
language plpgsql security definer set search_path = public as $$
declare v route_items; v_me uuid := auth.uid(); v_status text;
begin
  select * into v from route_items where id = p_item for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_team(v.event_id);
  if public._my_level(v.event_id) > 2 then
    raise exception 'Los tiempos los estima el productor general o el productor de campo.' using errcode = '42501';
  end if;
  select status::text into v_status from events where id = v.event_id;
  if v_status = 'closed' then
    raise exception 'El evento ya cerró.' using errcode = '22023';
  end if;
  if p_minutes is null or p_minutes < 5 or p_minutes > 1440 then
    raise exception 'El tiempo va de 5 minutos a 24 horas.' using errcode = '22023';
  end if;
  if v.estimated_minutes is not distinct from p_minutes then
    return;
  end if;
  update route_items set estimated_minutes = p_minutes, estimated_by = v_me, estimated_at = now() where id = v.id;
  perform public._log(v.event_id, 'planning_updated',
    format('%s estimó %s min para «%s».', public._actor_name(v_me), p_minutes, v.title),
    1, 'route_item', v.id, jsonb_build_object('estimated_minutes', p_minutes), false, v_me);
end $$;

revoke execute on function public.set_estimate(uuid, int) from public, anon;
grant execute on function public.set_estimate(uuid, int) to authenticated;


-- ===================== 20261204000011_aprendizajes_y_satisfaccion.sql =====================
-- Encuesta de cierre (decisión 36): aprendizajes del equipo y ficha de satisfacción del cliente.

alter type log_kind add value if not exists 'feedback_shared';

create table if not exists event_feedback (
  event_id    uuid not null references events(id) on delete cascade,
  profile_id  uuid not null references profiles(id) on delete cascade,
  kind        text not null check (kind in ('learnings', 'satisfaction')),
  stars       smallint check (stars between 1 and 5),
  items       text[] not null default '{}' check (coalesce(array_length(items, 1), 0) <= 10),
  extra       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (event_id, profile_id),
  check (kind <> 'satisfaction' or stars is not null)
);

-- ¿Puede leer lo que dejaron los demás? Solo el productor general y el productor de campo.
create or replace function public.can_read_feedback(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from event_members
    where event_id = p_event and profile_id = auth.uid() and role <> 'viewer' and level is not null and level <= 2
  );
$$;

alter table event_feedback enable row level security;
-- Cada persona ve lo suyo; los niveles 1 y 2 ven todo. Se escribe solo con las funciones de abajo.
drop policy if exists event_feedback_read on event_feedback;
create policy event_feedback_read on event_feedback for select to authenticated
  using (profile_id = auth.uid() or public.can_read_feedback(event_id));

create or replace function public.save_learnings(p_event uuid, p_items text[], p_extra text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_items text[];
  v_extra text := nullif(trim(coalesce(p_extra, '')), '');
  v_new boolean;
begin
  if v_me is null or not public.is_event_team(p_event) then
    raise exception 'Los aprendizajes los deja el equipo del evento.' using errcode = '42501';
  end if;
  select coalesce(array_agg(left(trim(x), 300) order by ord), '{}') into v_items
    from unnest(coalesce(p_items, '{}')) with ordinality as t(x, ord)
    where trim(coalesce(x, '')) <> '';
  if coalesce(array_length(v_items, 1), 0) > 6 then
    raise exception 'Son hasta 6 aprendizajes.' using errcode = '22023';
  end if;
  if coalesce(array_length(v_items, 1), 0) = 0 and v_extra is null then
    raise exception 'Escribe al menos un aprendizaje.' using errcode = '22023';
  end if;

  insert into event_feedback (event_id, profile_id, kind, items, extra)
  values (p_event, v_me, 'learnings', v_items, left(v_extra, 1000))
  on conflict (event_id, profile_id) do update
    set kind = 'learnings', items = excluded.items, extra = excluded.extra, stars = null, updated_at = now()
  returning (xmax = 0) into v_new;

  -- En la bitácora queda que los compartió, no qué escribió.
  perform public._log(p_event, 'feedback_shared',
    format('%s %s sus aprendizajes.', public._actor_name(v_me), case when v_new then 'compartió' else 'actualizó' end),
    1, 'event', p_event, '{}'::jsonb, false, v_me);
end $$;

create or replace function public.save_satisfaction(p_event uuid, p_stars int, p_comment text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_new boolean;
begin
  if v_me is null or not exists (select 1 from event_members where event_id = p_event and profile_id = v_me and role = 'viewer') then
    raise exception 'La ficha de satisfacción la llena el cliente.' using errcode = '42501';
  end if;
  if p_stars is null or p_stars not between 1 and 5 then
    raise exception 'La satisfacción va de 1 a 5.' using errcode = '22023';
  end if;

  insert into event_feedback (event_id, profile_id, kind, stars, extra)
  values (p_event, v_me, 'satisfaction', p_stars, left(nullif(trim(coalesce(p_comment, '')), ''), 1000))
  on conflict (event_id, profile_id) do update
    set kind = 'satisfaction', stars = excluded.stars, extra = excluded.extra, updated_at = now()
  returning (xmax = 0) into v_new;

  perform public._log(p_event, 'feedback_shared',
    format('%s %s su ficha de satisfacción.', public._actor_name(v_me), case when v_new then 'dejó' else 'actualizó' end),
    1, 'event', p_event, '{}'::jsonb, true, v_me);
end $$;

-- Lo que dejó cada persona, con su nombre, para el productor general y el productor de campo.
create or replace function public.event_feedback_board(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_read_feedback(p_event) then
    return '[]'::jsonb;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'name', coalesce(p.full_name, 'Sin nombre'), 'title', m.title, 'kind', f.kind,
      'stars', f.stars, 'items', to_jsonb(f.items), 'extra', f.extra, 'updated_at', f.updated_at
    ) order by f.kind desc, f.updated_at)
    from event_feedback f
    join profiles p on p.id = f.profile_id
    left join event_members m on m.event_id = f.event_id and m.profile_id = f.profile_id
    where f.event_id = p_event
  ), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.can_read_feedback(uuid)', 'public.save_learnings(uuid, text[], text)',
    'public.save_satisfaction(uuid, int, text)', 'public.event_feedback_board(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;


-- ===================== 20261205000012_brief_y_aceptacion.sql =====================
-- MANDO · Aceptación del cargo y brief del evento (decisiones 40 y 41).
--
-- 1. La persona convocada ACEPTA su cargo antes de entrar al evento.
-- 2. El backend carga el brief (el guion del evento). Cada persona del equipo lo lee y responde
--    «estoy enterado», o deja una duda. Con una duda abierta no avanza: la duda llega al backend
--    como alerta y solo el backend la responde, confirmando o corrigiendo el brief.
-- 3. Sin brief leído no se toma el mando.
--
-- Todo queda en la bitácora. Nada se edita ni se borra: las dudas se responden, el brief se versiona.

alter type log_kind add value if not exists 'role_accepted';
alter type log_kind add value if not exists 'brief_updated';
alter type log_kind add value if not exists 'brief_acknowledged';
alter type log_kind add value if not exists 'brief_doubt';

-- ---------------------------------------------------------------------------
-- 1 · Aceptación del cargo
-- ---------------------------------------------------------------------------

alter table event_members add column if not exists accepted_at timestamptz;
-- Quien ya había tomado el mando antes de esta regla, ya aceptó.
update event_members set accepted_at = welcomed_at where accepted_at is null and welcomed_at is not null;

create or replace function public.accept_role(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_members;
begin
  select * into v from event_members where event_id = p_event and profile_id = v_me for update;
  if not found then
    raise exception 'No eres parte de este evento.' using errcode = '42501';
  end if;
  if v.accepted_at is not null then
    return;
  end if;
  update event_members set accepted_at = now() where event_id = p_event and profile_id = v_me;
  perform public._log(p_event, 'role_accepted',
    format('%s aceptó su cargo%s.', public._actor_name(v_me), coalesce(' de ' || v.title, '')),
    1, 'member', v_me, jsonb_build_object('role', v.role), false, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 2 · Brief del evento
-- ---------------------------------------------------------------------------

create table if not exists event_briefs (
  event_id   uuid primary key references events(id) on delete cascade,
  version    int  not null default 1 check (version >= 1),
  summary    text not null check (length(trim(summary)) between 1 and 4000),
  objective  text check (objective is null or length(objective) <= 1000),
  attendees  text check (attendees is null or length(attendees) <= 200),
  updated_by uuid references profiles(id),
  updated_at timestamptz not null default now()
);

create table if not exists brief_acks (
  event_id   uuid not null references events(id) on delete cascade,
  profile_id uuid not null references profiles(id),
  version    int  not null,
  acked_at   timestamptz not null default now(),
  primary key (event_id, profile_id, version)
);

create table if not exists brief_doubts (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  profile_id  uuid not null references profiles(id),
  version     int  not null,
  question    text not null check (length(trim(question)) between 1 and 1000),
  status      text not null default 'open' check (status in ('open', 'answered')),
  answer      text check (answer is null or length(answer) <= 1000),
  corrected   boolean not null default false,   -- el backend corrigió el brief al responder
  answered_by uuid references profiles(id),
  answered_at timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists brief_doubts_event_idx on brief_doubts (event_id, status);

alter table event_briefs enable row level security;
alter table brief_acks   enable row level security;
alter table brief_doubts enable row level security;

-- El brief lo lee el equipo. El cliente no: su vista es aparte.
drop policy if exists event_briefs_read on event_briefs;
create policy event_briefs_read on event_briefs for select to authenticated using (public.is_event_team(event_id));
-- Cada quien ve su propio «enterado» y sus dudas; el backend ve los de todo el evento.
drop policy if exists brief_acks_read on brief_acks;
create policy brief_acks_read on brief_acks for select to authenticated
  using (profile_id = auth.uid() or public.is_event_backend(event_id));
drop policy if exists brief_doubts_read on brief_doubts;
create policy brief_doubts_read on brief_doubts for select to authenticated
  using (profile_id = auth.uid() or public.is_event_backend(event_id));
-- Sin políticas de escritura: todo entra por las funciones de abajo.

-- El backend carga o corrige el brief. Cada cambio sube la versión y hay que volver a leerlo.
create or replace function public.set_brief(
  p_event uuid, p_summary text, p_objective text default null, p_attendees text default null
) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_summary text := nullif(trim(coalesce(p_summary, '')), '');
  v_version int;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'El brief lo carga el backend.' using errcode = '42501';
  end if;
  if v_summary is null then
    raise exception 'Escribe el brief del evento.' using errcode = '22023';
  end if;
  insert into event_briefs (event_id, summary, objective, attendees, updated_by)
  values (p_event, v_summary, nullif(trim(coalesce(p_objective, '')), ''), nullif(trim(coalesce(p_attendees, '')), ''), v_me)
  on conflict (event_id) do update
    set version = event_briefs.version + 1, summary = excluded.summary, objective = excluded.objective,
        attendees = excluded.attendees, updated_by = v_me, updated_at = now()
  returning version into v_version;
  perform public._log(p_event, 'brief_updated',
    format('%s %s el brief (versión %s).', public._actor_name(v_me),
           case when v_version = 1 then 'cargó' else 'corrigió' end, v_version),
    1, 'brief', p_event, jsonb_build_object('version', v_version), false, v_me);
  return v_version;
end $$;

-- «Estoy enterado del brief». No se puede con una duda propia sin responder.
create or replace function public.ack_brief(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_version int;
begin
  perform public._require_team(p_event);
  select version into v_version from event_briefs where event_id = p_event;
  if v_version is null then
    raise exception 'El backend todavía no carga el brief.' using errcode = '22023';
  end if;
  if exists (select 1 from brief_doubts where event_id = p_event and profile_id = v_me and status = 'open') then
    raise exception 'Tienes una duda sin responder. Espera la confirmación del backend.' using errcode = '42501';
  end if;
  insert into brief_acks (event_id, profile_id, version) values (p_event, v_me, v_version)
  on conflict do nothing;
  if found then
    perform public._log(p_event, 'brief_acknowledged',
      format('%s confirmó que está enterado del brief (versión %s).', public._actor_name(v_me), v_version),
      1, 'brief', p_event, jsonb_build_object('version', v_version), false, v_me);
  end if;
end $$;

-- Una duda sobre el brief: llega al backend como alerta y la persona no avanza hasta la respuesta.
create or replace function public.raise_brief_doubt(p_event uuid, p_question text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_q text := nullif(trim(coalesce(p_question, '')), '');
  v_version int;
  v_id uuid;
begin
  perform public._require_team(p_event);
  select version into v_version from event_briefs where event_id = p_event;
  if v_version is null then
    raise exception 'El backend todavía no carga el brief.' using errcode = '22023';
  end if;
  if v_q is null then
    raise exception 'Cuenta qué no coincide con lo que sabías.' using errcode = '22023';
  end if;
  if exists (select 1 from brief_doubts where event_id = p_event and profile_id = v_me and status = 'open') then
    raise exception 'Ya tienes una duda esperando respuesta.' using errcode = '22023';
  end if;
  insert into brief_doubts (event_id, profile_id, version, question) values (p_event, v_me, v_version, v_q)
  returning id into v_id;
  perform public._log(p_event, 'brief_doubt',
    format('%s dejó una duda sobre el brief: %s', public._actor_name(v_me), v_q),
    2, 'brief_doubt', v_id, jsonb_build_object('version', v_version), false, v_me);
  perform public._raise_alert(p_event, 2, 'brief_doubt',
    format('Duda sobre el brief de %s', public._actor_name(v_me)), v_q, 'brief_doubt', v_id, v_me);
  return v_id;
end $$;

-- El backend responde la duda. Si hace falta corregir el brief, primero lo corrige con set_brief.
create or replace function public.answer_brief_doubt(p_doubt uuid, p_answer text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v brief_doubts;
  v_a text := nullif(trim(coalesce(p_answer, '')), '');
  v_version int;
begin
  select * into v from brief_doubts where id = p_doubt for update;
  if not found or v_me is null or not public.is_event_backend(v.event_id) then
    raise exception 'Las dudas del brief las responde el backend.' using errcode = '42501';
  end if;
  perform public._require_team(v.event_id);
  if v.status <> 'open' then
    raise exception 'Esa duda ya fue respondida.' using errcode = '22023';
  end if;
  if v_a is null then
    raise exception 'Escribe la respuesta.' using errcode = '22023';
  end if;
  select version into v_version from event_briefs where event_id = v.event_id;
  update brief_doubts
     set status = 'answered', answer = v_a, corrected = coalesce(v_version, v.version) > v.version,
         answered_by = v_me, answered_at = now()
   where id = v.id;
  update alerts set status = 'resolved', resolved_at = now(), resolved_by = v_me
   where event_id = v.event_id and rule_key = 'brief_doubt' and entity_id = v.id and status <> 'resolved';
  perform public._log(v.event_id, 'brief_doubt',
    format('%s respondió la duda de %s sobre el brief: %s', public._actor_name(v_me), public._actor_name(v.profile_id), v_a),
    1, 'brief_doubt', v.id, jsonb_build_object('corrected', coalesce(v_version, v.version) > v.version), false, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Sin cargo aceptado y brief leído no se toma el mando
-- ---------------------------------------------------------------------------

create or replace function public.mark_welcomed(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_members;
  v_version int;
begin
  select * into v from event_members where event_id = p_event and profile_id = v_me for update;
  if not found then
    raise exception 'No eres parte de este evento.' using errcode = '42501';
  end if;
  if v.welcomed_at is not null then
    return;
  end if;
  if v.role <> 'viewer' then
    select version into v_version from event_briefs where event_id = p_event;
    if v_version is not null and not exists (
      select 1 from brief_acks where event_id = p_event and profile_id = v_me and version = v_version
    ) then
      raise exception 'Primero confirma que estás enterado del brief.' using errcode = '42501';
    end if;
  end if;
  update event_members set welcomed_at = now(), accepted_at = coalesce(accepted_at, now())
   where event_id = p_event and profile_id = v_me;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Permisos de ejecución
-- ---------------------------------------------------------------------------

do $$
declare f text;
begin
  foreach f in array array[
    'public.accept_role(uuid)',
    'public.set_brief(uuid, text, text, text)',
    'public.ack_brief(uuid)',
    'public.raise_brief_doubt(uuid, text)',
    'public.answer_brief_doubt(uuid, text)',
    'public.mark_welcomed(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;


-- ===================== 20261206000013_ajustes_de_planificacion.sql =====================
-- MANDO · Ajustes de la planificación dictados por Fer (decisiones 42 a 45).
--
-- 1. Técnico: cada concepto lleva su documento adjunto (presupuesto del proveedor, en PDF, Excel o foto).
--    «No aplica» ya no lo decide quien está en campo: lo pide y el backend lo revisa.
-- 2. Presupuesto: llega asignado desde el backend. Si hace falta, el backend abre «adicionales»
--    y el productor los solicita con un check.
-- 3. Plazo: lo que no es obligatorio se completa hasta N horas antes (5 por defecto, lo fija el backend).
--    Si al vencer falta algo, se levanta una Red Flag.

-- ---------------------------------------------------------------------------
-- 1 · Técnico: documento por concepto y «No aplica» con revisión
-- ---------------------------------------------------------------------------

alter table event_tech_items add column if not exists doc_path text;
alter table event_tech_items add column if not exists doc_name text;
alter table event_tech_items add column if not exists na_requested_at timestamptz;
alter table event_tech_items add column if not exists na_requested_by uuid references profiles(id);
alter table event_tech_items add column if not exists na_rejected_at timestamptz;

-- Adjuntar el documento confirma el concepto.
create or replace function public.attach_tech_doc(p_item uuid, p_path text, p_name text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v event_tech_items; v_me uuid := auth.uid(); v_path text := nullif(trim(coalesce(p_path, '')), '');
begin
  select * into v from event_tech_items where id = p_item for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_coordinator(v.event_id);
  if v_path is null or v_path not like v.event_id::text || '/expediente/%' then
    raise exception 'El archivo no pertenece a este evento.' using errcode = '22023';
  end if;
  update event_tech_items
     set doc_path = v_path, doc_name = nullif(trim(coalesce(p_name, '')), ''), status = 'confirmed',
         confirmed_by = v_me, confirmed_at = now(), na_requested_at = null, na_requested_by = null, na_rejected_at = null
   where id = v.id;
  update alerts set status = 'resolved', resolved_at = now(), resolved_by = v_me
   where event_id = v.event_id and rule_key in ('tech_na', 'tech_na_rejected') and entity_id = v.id and status <> 'resolved';
  perform public._log(v.event_id, 'planning_updated',
    format('%s adjuntó el documento de %s.', public._actor_name(v_me), v.title),
    1, 'tech_item', v.id, jsonb_build_object('status', 'confirmed', 'document', true), false, v_me);
end $$;

-- Pedir «No aplica». El backend lo marca directo; el resto lo pide y espera la revisión.
create or replace function public.request_tech_na(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v event_tech_items; v_me uuid := auth.uid();
begin
  select * into v from event_tech_items where id = p_item for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_coordinator(v.event_id);
  if v.status <> 'pending' then
    raise exception 'Solo se pide «No aplica» en un concepto pendiente.' using errcode = '22023';
  end if;
  if public.is_event_backend(v.event_id) then
    update event_tech_items set status = 'not_applicable', na_requested_at = null, na_requested_by = null, na_rejected_at = null where id = v.id;
    perform public._log(v.event_id, 'planning_updated',
      format('%s marcó «no aplica» en la lista técnica: %s.', public._actor_name(v_me), v.title),
      1, 'tech_item', v.id, jsonb_build_object('status', 'not_applicable'), false, v_me);
    return;
  end if;
  if v.na_requested_at is not null then
    return;
  end if;
  update event_tech_items set na_requested_at = now(), na_requested_by = v_me, na_rejected_at = null where id = v.id;
  perform public._log(v.event_id, 'planning_updated',
    format('%s marcó «No aplica» en %s. Falta la revisión del backend.', public._actor_name(v_me), v.title),
    2, 'tech_item', v.id, jsonb_build_object('na', 'requested'), false, v_me);
  perform public._raise_alert(v.event_id, 2, 'tech_na', format('«No aplica» por revisar: %s', v.title),
    format('%s dice que %s no va en este evento.', public._actor_name(v_me), v.title), 'tech_item', v.id, v_me);
end $$;

-- El backend revisa: si sí aplica, el concepto sigue pendiente (y bloquea si es obligatorio).
create or replace function public.review_tech_na(p_item uuid, p_applies boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v event_tech_items; v_me uuid := auth.uid();
begin
  select * into v from event_tech_items where id = p_item for update;
  if not found or v_me is null or not public.is_event_backend(v.event_id) then
    raise exception '«No aplica» lo revisa el backend.' using errcode = '42501';
  end if;
  perform public._require_team(v.event_id);
  if v.na_requested_at is null then
    raise exception 'Ese concepto no tiene un «No aplica» por revisar.' using errcode = '22023';
  end if;
  if p_applies is null then
    raise exception 'Indica si aplica o no.' using errcode = '22023';
  end if;
  update alerts set status = 'resolved', resolved_at = now(), resolved_by = v_me
   where event_id = v.event_id and rule_key = 'tech_na' and entity_id = v.id and status <> 'resolved';
  if p_applies then
    update event_tech_items set na_requested_at = null, na_requested_by = null, na_rejected_at = now() where id = v.id;
    perform public._log(v.event_id, 'planning_updated',
      format('%s revisó: %s sí aplica en este evento.', public._actor_name(v_me), v.title),
      case when v.mandatory then 3 else 2 end, 'tech_item', v.id, jsonb_build_object('na', 'rejected'), false, v_me);
    perform public._raise_alert(v.event_id, case when v.mandatory then 3 else 2 end, 'tech_na_rejected',
      format('%s sí aplica en este evento', v.title),
      case when v.mandatory then 'Es obligatorio: el acceso sigue bloqueado hasta adjuntar su documento.' else 'Adjunta su documento antes del plazo.' end,
      'tech_item', v.id, v_me);
  else
    update event_tech_items set status = 'not_applicable', na_requested_at = null, na_requested_by = null, na_rejected_at = null where id = v.id;
    perform public._log(v.event_id, 'planning_updated',
      format('%s aceptó que %s no aplica.', public._actor_name(v_me), v.title),
      1, 'tech_item', v.id, jsonb_build_object('status', 'not_applicable'), false, v_me);
  end if;
end $$;

-- Confirmar o volver a pendiente sigue igual. «No aplica» directo queda solo para el backend.
create or replace function public.set_tech_item(p_item uuid, p_status text, p_detail text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v event_tech_items; v_me uuid := auth.uid();
begin
  select * into v from event_tech_items where id = p_item for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_coordinator(v.event_id);
  if p_status not in ('pending', 'confirmed', 'not_applicable') then
    raise exception 'Estado desconocido.' using errcode = '22023';
  end if;
  if p_status = 'not_applicable' and not public.is_event_backend(v.event_id) then
    raise exception '«No aplica» lo revisa el backend: pídelo desde el concepto.' using errcode = '42501';
  end if;
  update event_tech_items
    set status = p_status, detail = coalesce(nullif(trim(coalesce(p_detail, '')), ''), detail),
        confirmed_by = case when p_status = 'confirmed' then v_me end,
        confirmed_at = case when p_status = 'confirmed' then now() end,
        na_requested_at = null, na_requested_by = null,
        na_rejected_at = case when p_status = 'pending' then na_rejected_at end
    where id = v.id;
  if p_status <> v.status then
    perform public._log(v.event_id, 'planning_updated',
      format('%s %s en la lista técnica: %s.', public._actor_name(v_me),
             case p_status when 'confirmed' then 'confirmó' when 'not_applicable' then 'marcó «no aplica»' else 'volvió a pendiente' end, v.title),
      1, 'tech_item', v.id, jsonb_build_object('status', p_status), false, v_me);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 2 · Presupuesto: adicionales que abre el backend
-- ---------------------------------------------------------------------------

alter table event_budgets add column if not exists extras_open boolean not null default false;

create table if not exists event_budget_extras (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references events(id) on delete cascade,
  kind         text not null check (kind in ('personal', 'tecnico', 'locacion', 'otro')),
  note         text check (note is null or length(note) <= 500),
  status       text not null default 'requested' check (status in ('requested', 'approved', 'rejected')),
  requested_by uuid references profiles(id),
  requested_at timestamptz not null default now(),
  decided_by   uuid references profiles(id),
  decided_at   timestamptz
);
create index if not exists event_budget_extras_event_idx on event_budget_extras (event_id, requested_at);

alter table event_budget_extras enable row level security;
-- Los ve quien ve el presupuesto y es del equipo. El cliente no: es un tema interno hasta que el backend decida.
drop policy if exists event_budget_extras_read on event_budget_extras;
create policy event_budget_extras_read on event_budget_extras for select to authenticated
  using (public.is_event_team(event_id) and public.can_see_budget(event_id));

create or replace function public.open_budget_extras(p_event uuid, p_open boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  perform public._require_backend(p_event);
  update event_budgets set extras_open = coalesce(p_open, true) where event_id = p_event;
  if not found then
    raise exception 'Primero carga el presupuesto.' using errcode = '22023';
  end if;
  perform public._log(p_event, 'planning_updated',
    format('%s %s la opción de adicionales del presupuesto.', public._actor_name(v_me), case when coalesce(p_open, true) then 'abrió' else 'cerró' end),
    1, 'budget', p_event, jsonb_build_object('extras_open', coalesce(p_open, true)), false, v_me);
end $$;

create or replace function public.request_budget_extra(p_event uuid, p_kind text, p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_id uuid;
begin
  if public._my_level(p_event) > 2 then
    raise exception 'Los adicionales los pide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  perform public._require_team(p_event);
  if not coalesce((select extras_open from event_budgets where event_id = p_event), false) then
    raise exception 'El backend todavía no abre la opción de adicionales.' using errcode = '42501';
  end if;
  if p_kind not in ('personal', 'tecnico', 'locacion', 'otro') then
    raise exception 'Tipo de adicional desconocido.' using errcode = '22023';
  end if;
  if exists (select 1 from event_budget_extras where event_id = p_event and kind = p_kind and status = 'requested') then
    raise exception 'Ese adicional ya está solicitado.' using errcode = '22023';
  end if;
  insert into event_budget_extras (event_id, kind, note, requested_by)
  values (p_event, p_kind, nullif(trim(coalesce(p_note, '')), ''), v_me) returning id into v_id;
  perform public._log(p_event, 'planning_updated',
    format('%s solicitó un adicional de presupuesto.', public._actor_name(v_me)),
    2, 'budget_extra', v_id, jsonb_build_object('kind', p_kind), false, v_me);
  perform public._raise_alert(p_event, 2, 'budget_extra', 'Adicional de presupuesto por revisar',
    format('%s solicitó un adicional.', public._actor_name(v_me)), 'budget_extra', v_id, v_me);
  return v_id;
end $$;

create or replace function public.decide_budget_extra(p_extra uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v event_budget_extras; v_me uuid := auth.uid();
begin
  select * into v from event_budget_extras where id = p_extra for update;
  if not found or v_me is null or not public.is_event_backend(v.event_id) then
    raise exception 'Los adicionales los decide el backend.' using errcode = '42501';
  end if;
  perform public._require_team(v.event_id);
  if v.status <> 'requested' or p_approve is null then
    raise exception 'Ese adicional ya fue decidido.' using errcode = '22023';
  end if;
  update event_budget_extras set status = case when p_approve then 'approved' else 'rejected' end, decided_by = v_me, decided_at = now() where id = v.id;
  update alerts set status = 'resolved', resolved_at = now(), resolved_by = v_me
   where event_id = v.event_id and rule_key = 'budget_extra' and entity_id = v.id and status <> 'resolved';
  perform public._log(v.event_id, 'planning_updated',
    format('%s %s un adicional de presupuesto.', public._actor_name(v_me), case when p_approve then 'aprobó' else 'rechazó' end),
    1, 'budget_extra', v.id, jsonb_build_object('kind', v.kind, 'approved', p_approve), false, v_me);
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Plazo de la planificación
-- ---------------------------------------------------------------------------

alter table events add column if not exists planning_deadline_hours int not null default 5
  check (planning_deadline_hours between 1 and 72);

create or replace function public.set_planning_deadline(p_event uuid, p_hours int) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  perform public._require_backend(p_event);
  if p_hours is null or p_hours not between 1 and 72 then
    raise exception 'El plazo va de 1 a 72 horas antes del evento.' using errcode = '22023';
  end if;
  update events set planning_deadline_hours = p_hours where id = p_event;
  perform public._log(p_event, 'planning_updated',
    format('%s fijó el plazo de la planificación en %s h antes del evento.', public._actor_name(v_me), p_hours),
    1, 'event', p_event, jsonb_build_object('hours', p_hours), false, v_me);
end $$;

-- El backend aplica el plazo. Si falta algo, Red Flag; devuelve true cuando la levantó.
create or replace function public.apply_planning_deadline(p_event uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_missing text; v_hours int;
begin
  perform public._require_backend(p_event);
  select planning_deadline_hours into v_hours from events where id = p_event;
  select string_agg((case e ->> 'key' when 'legal' then 'Legal' when 'personal' then 'Personal' when 'tecnico' then 'Técnico'
                       when 'presupuesto' then 'Presupuesto' else 'Aprobaciones' end), ', ')
    into v_missing
    from jsonb_array_elements(public._planning_status(p_event)) e where not (e ->> 'ready')::boolean;
  if v_missing is null then
    perform public._log(p_event, 'planning_updated', format('Venció el plazo de %s h con todo completo.', v_hours),
      1, 'event', p_event, '{}'::jsonb, false, v_me);
    return false;
  end if;
  perform public._raise_alert(p_event, 4, 'planning_deadline', 'La productora no cumplió con los 5 elementos mínimos',
    format('A %s h del evento falta: %s. Eso pone en riesgo el evento.', v_hours, v_missing), 'event', p_event, v_me);
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Permisos de ejecución
-- ---------------------------------------------------------------------------

do $$
declare f text;
begin
  foreach f in array array[
    'public.attach_tech_doc(uuid, text, text)', 'public.request_tech_na(uuid)', 'public.review_tech_na(uuid, boolean)',
    'public.set_tech_item(uuid, text, text)',
    'public.open_budget_extras(uuid, boolean)', 'public.request_budget_extra(uuid, text, text)', 'public.decide_budget_extra(uuid, boolean)',
    'public.set_planning_deadline(uuid, int)', 'public.apply_planning_deadline(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;


-- ===================== 20261207000014_backend_y_express.sql =====================
-- MANDO · Backend y MANDO Express (decisiones 46 a 48).
--
-- En MANDO hay dos lados: el productor y el backend. El cliente sale a MANDO Express, donde solo
-- le llegan sus avisos: «Todo OK» (lo decide el sistema según el avance), «Observación»
-- (lo que impide completar) y «Sin confirmación». Las ocurrencias internas se quedan en la bitácora.
--
-- El backend también manda instrucciones al productor: le llegan como aviso y quedan en la bitácora.

alter type log_kind add value if not exists 'instruction_sent';
alter type log_kind add value if not exists 'client_notice';

create table if not exists client_notices (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references events(id) on delete cascade,
  kind       text not null check (kind in ('ok', 'observation', 'unconfirmed')),
  body       text not null check (length(trim(body)) between 1 and 500),
  source     text not null default 'backend' check (source in ('system', 'backend')),
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create index if not exists client_notices_event_idx on client_notices (event_id, created_at desc);

alter table client_notices enable row level security;
-- Los lee el cliente del evento y el equipo. Nadie los escribe directo ni los cambia: solo se agregan.
drop policy if exists client_notices_read on client_notices;
create policy client_notices_read on client_notices for select to authenticated using (public.is_event_member(event_id));

-- Aviso del sistema: «Todo OK». No se repite el mismo texto en el mismo evento.
create or replace function public._system_notice(p_event uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from client_notices where event_id = p_event and source = 'system' and body = p_body) then
    return;
  end if;
  insert into client_notices (event_id, kind, body, source) values (p_event, 'ok', p_body, 'system');
  perform public._log(p_event, 'client_notice', format('Sistema avisó al cliente (todo OK): %s', p_body),
    1, 'event', p_event, jsonb_build_object('kind', 'ok', 'source', 'system'), false, null);
end $$;

-- Aviso del backend al cliente. «Todo OK» también puede salir de aquí, pero lo normal es que lo marque el sistema.
create or replace function public.send_client_notice(p_event uuid, p_kind text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_body text := nullif(trim(coalesce(p_body, '')), ''); v_id uuid;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'Al cliente le informa el backend.' using errcode = '42501';
  end if;
  if p_kind not in ('ok', 'observation', 'unconfirmed') then
    raise exception 'Tipo de aviso desconocido.' using errcode = '22023';
  end if;
  if v_body is null then
    raise exception 'Escribe el aviso.' using errcode = '22023';
  end if;
  insert into client_notices (event_id, kind, body, source, created_by) values (p_event, p_kind, v_body, 'backend', v_me)
  returning id into v_id;
  perform public._log(p_event, 'client_notice',
    format('%s informó al cliente (%s): %s', public._actor_name(v_me),
           case p_kind when 'ok' then 'todo OK' when 'observation' then 'observación' else 'sin confirmación' end, v_body),
    1, 'client_notice', v_id, jsonb_build_object('kind', p_kind), false, v_me);
  return v_id;
end $$;

-- Instrucción del backend al productor.
create or replace function public.send_instruction(p_event uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_body text := nullif(trim(coalesce(p_body, '')), ''); v_id uuid;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'Las instrucciones las da el backend.' using errcode = '42501';
  end if;
  if v_body is null or length(v_body) > 500 then
    raise exception 'Escribe la instrucción (hasta 500 letras).' using errcode = '22023';
  end if;
  v_id := public._raise_alert(p_event, 1, null, 'Instrucción del backend', v_body, 'event', p_event, v_me);
  perform public._log(p_event, 'instruction_sent',
    format('%s dio una instrucción al productor: %s', public._actor_name(v_me), v_body),
    1, 'alert', v_id, '{}'::jsonb, false, v_me);
  return v_id;
end $$;

-- El sistema marca «Todo OK» cuando se cumple una actividad que el cliente puede ver.
create or replace function public._route_items_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'done' and old.status is distinct from new.status and (new.is_milestone or new.visible_to_viewer) then
    perform public._system_notice(new.event_id, format('Se cumplió «%s».', new.title));
  end if;
  return new;
end $$;
drop trigger if exists route_items_notice on route_items;
create trigger route_items_notice after update of status on route_items
  for each row execute function public._route_items_notice();

-- Y cuando el cliente termina de aprobar: todo aprobado y, si ya no falta nada, planificación completa.
create or replace function public._approvals_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' and old.status is distinct from new.status and public._approvals_missing(new.event_id) is null then
    perform public._system_notice(new.event_id, 'Aprobaste todo. El evento puede arrancar.');
    if not exists (select 1 from jsonb_array_elements(public._planning_status(new.event_id)) e where not (e ->> 'ready')::boolean) then
      perform public._system_notice(new.event_id, 'Planificación completa. El evento quedó desbloqueado.');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists event_approvals_notice on event_approvals;
create trigger event_approvals_notice after update of status on event_approvals
  for each row execute function public._approvals_notice();

revoke execute on function public._system_notice(uuid, text) from public, anon, authenticated;
revoke execute on function public._route_items_notice() from public, anon, authenticated;
revoke execute on function public._approvals_notice() from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array['public.send_client_notice(uuid, text, text)', 'public.send_instruction(uuid, text)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;


-- ===================== 20261208000015_permisos_explicitos.sql =====================
-- MANDO · Permisos explícitos para el rol «authenticated» (decisión 49).
--
-- Los proyectos nuevos de Supabase ya no dan acceso automático a las tablas del esquema public:
-- sin estos permisos la app responde «permission denied for table …» aunque la persona haya entrado.
--
-- Esto NO relaja la seguridad por fila: cada tabla sigue con RLS y sin políticas de escritura,
-- así que solo se lee lo que las políticas dejan y todo se escribe por las funciones.
-- Quien no ha iniciado sesión (anon) no recibe ningún permiso sobre las tablas.

grant usage on schema public to anon, authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;

-- Funciones que usa la app. Quedan fuera las internas (empiezan con «_»), los disparadores
-- y las dos que ya estaban cerradas a propósito.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as fn
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prokind = 'f'
       and p.proname not like '\_%'
       and p.proname not in ('event_role_of', 'run_clock_rules_all')
       and p.prorettype <> 'trigger'::regtype
       and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  loop
    execute format('grant execute on function %s to authenticated', r.fn);
  end loop;
end $$;
grant execute on function public.invitation_pending(text) to anon;

-- Lo que se cree más adelante nace con los mismos permisos.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant usage, select on sequences to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;


-- ===================== 20261209000016_casting_ficha_documento_cargos.sql =====================
-- MANDO · Migración 16 · Semáforo de casting, mini ficha, tipo de documento y catálogo de cargos (decisiones 50 a 53).
--
--   1. Casting con semáforo: cada persona queda Aprobada (verde), Backup (ámbar) o No admitida (rojo).
--      Nadie se retira del casting: la persona queda guardada con su veredicto.
--   2. Mini ficha: edad, talla, estatura, habilidad y demás datos de selección viajan con cada elemento.
--   3. Tipo de documento: DNI (8 dígitos exactos), carnet de extranjería o pasaporte.
--   4. Catálogo de cargos: la productora propone un cargo nuevo y el backend lo aprueba para toda la organización.
-- Toda tabla nueva tiene seguridad por fila y su prueba en tests/db. La bitácora sigue sin poder editarse.

-- ---------------------------------------------------------------------------
-- 1 · Casting: veredicto y mini ficha
-- ---------------------------------------------------------------------------

alter table event_approvals drop constraint if exists event_approvals_status_check;
alter table event_approvals add constraint event_approvals_status_check
  check (status in ('pending', 'approved', 'changes_requested', 'backup', 'rejected'));
alter table event_approvals add column if not exists profile jsonb not null default '{}'::jsonb;

-- La ficha es un objeto chico de textos: nada de listas ni objetos anidados.
create or replace function public._clean_profile(p_profile jsonb) returns jsonb
language plpgsql immutable as $$
declare v_out jsonb;
begin
  if p_profile is null or jsonb_typeof(p_profile) <> 'object' then
    return '{}'::jsonb;
  end if;
  select coalesce(jsonb_object_agg(left(trim(e.key), 40), left(trim(e.value #>> '{}'), 120)), '{}'::jsonb) into v_out
  from jsonb_each(p_profile) e
  where jsonb_typeof(e.value) in ('string', 'number', 'boolean') and trim(e.key) <> '' and trim(e.value #>> '{}') <> '';
  if (select count(*) from jsonb_object_keys(v_out)) > 30 then
    raise exception 'La ficha tiene demasiados datos.' using errcode = '22023';
  end if;
  return v_out;
end $$;

drop function if exists public.add_approval_item(uuid, text, text, text, text, text);
create or replace function public.add_approval_item(
  p_event uuid, p_group text, p_name text, p_detail text default null, p_file_path text default null,
  p_sha256 text default null, p_profile jsonb default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  v_n int;
  v_code text;
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
begin
  perform public._require_coordinator(p_event);
  if public._approval_prefix(p_group) is null then
    raise exception 'Grupo desconocido.' using errcode = '22023';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Escribe el nombre del elemento.' using errcode = '22023';
  end if;
  perform public._check_approval_file(p_event, v_path);
  perform 1 from events where id = p_event for update;   -- un código a la vez
  select count(*) + 1 into v_n from event_approvals where event_id = p_event and group_key = p_group;
  v_code := public._approval_prefix(p_group) || '-' || lpad(v_n::text, 2, '0');

  insert into event_approvals (event_id, group_key, code, name, detail, file_path, sha256, profile, created_by)
  values (p_event, p_group, v_code, trim(p_name), nullif(trim(coalesce(p_detail, '')), ''), v_path, p_sha256,
          public._clean_profile(p_profile), v_me)
  returning id into v_id;
  perform public._log(p_event, 'approval_updated',
    format('%s subió %s «%s» para aprobación.', public._actor_name(v_me), v_code, trim(p_name)),
    1, 'approval', v_id, jsonb_build_object('group', p_group, 'status', 'pending'), true, v_me);
  return v_id;
end $$;

-- Corregir la mini ficha no cambia el veredicto.
create or replace function public.set_approval_profile(p_item uuid, p_profile jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_approvals;
begin
  select * into v from event_approvals where id = p_item and removed_at is null for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_coordinator(v.event_id);
  update event_approvals set profile = public._clean_profile(p_profile) where id = v.id;
  perform public._log(v.event_id, 'approval_updated',
    format('%s actualizó la ficha de %s «%s».', public._actor_name(v_me), v.code, v.name),
    1, 'approval', v.id, jsonb_build_object('group', v.group_key, 'profile', true), false, v_me);
end $$;

-- Reemplazar vuelve el elemento a «por aprobar». En casting nadie se retira: se marca No admitido.
create or replace function public.update_approval_item(
  p_item uuid, p_action text, p_name text default null, p_detail text default null,
  p_file_path text default null, p_sha256 text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_approvals;
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
begin
  select * into v from event_approvals where id = p_item and removed_at is null for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_coordinator(v.event_id);

  if p_action = 'replace' then
    perform public._check_approval_file(v.event_id, v_path);
    update event_approvals
      set name = coalesce(nullif(trim(coalesce(p_name, '')), ''), name),
          detail = coalesce(nullif(trim(coalesce(p_detail, '')), ''), detail),
          file_path = coalesce(v_path, file_path), sha256 = case when v_path is null then sha256 else p_sha256 end,
          version = version + 1, status = 'pending', decided_by = null, decided_at = null
      where id = v.id;
    perform public._log(v.event_id, 'approval_updated',
      format('%s reemplazó %s «%s»: vuelve a estar por aprobar.', public._actor_name(v_me), v.code, v.name),
      1, 'approval', v.id, jsonb_build_object('group', v.group_key, 'status', 'pending', 'version', v.version + 1), true, v_me);
  elsif p_action = 'remove' then
    if v.group_key = 'casting' then
      raise exception 'En casting nadie se retira: la persona queda guardada. Márcala como No admitido.' using errcode = '22023';
    end if;
    update event_approvals set removed_at = now() where id = v.id;
    perform public._log(v.event_id, 'approval_updated',
      format('%s retiró %s «%s».', public._actor_name(v_me), v.code, v.name),
      1, 'approval', v.id, jsonb_build_object('group', v.group_key, 'removed', true), true, v_me);
  else
    raise exception 'Acción desconocida.' using errcode = '22023';
  end if;
end $$;

-- El semáforo. Decide el cliente, o el backend en su nombre. p_verdict: 'approved' | 'backup' | 'rejected'.
create or replace function public.decide_casting(p_item uuid, p_verdict text, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_approvals;
  v_role event_role;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_word text;
begin
  select * into v from event_approvals where id = p_item and removed_at is null for update;
  if not found or v_me is null then
    raise exception 'No tienes permiso para decidir esto.' using errcode = '42501';
  end if;
  v_role := public.my_event_role(v.event_id);
  if v_role is null then
    raise exception 'No tienes permiso para decidir esto.' using errcode = '42501';
  end if;
  if v_role = 'producer' then
    raise exception 'El veredicto lo da el cliente.' using errcode = '42501';
  end if;
  if (select status from events where id = v.event_id) = 'closed' then
    raise exception 'El evento está cerrado: ya no acepta cambios.' using errcode = '42501';
  end if;
  if v.group_key <> 'casting' then
    raise exception 'El semáforo es solo para el casting.' using errcode = '22023';
  end if;
  v_word := case p_verdict when 'approved' then 'Aprobado' when 'backup' then 'Backup' when 'rejected' then 'No admitido' end;
  if v_word is null then
    raise exception 'Elige Aprobado, Backup o No admitido.' using errcode = '22023';
  end if;
  if v.status = p_verdict then
    return;
  end if;

  update event_approvals set status = p_verdict, decision_note = v_note, decided_by = v_me, decided_at = now() where id = v.id;
  perform public._log(v.event_id, 'approval_updated',
    format('%s marcó %s «%s» como %s%s', public._actor_name(v_me), v.code, v.name, v_word,
           case when v_note is null then '.' else ': ' || v_note end),
    case when p_verdict = 'rejected' then 2 else 1 end, 'approval', v.id,
    jsonb_build_object('group', v.group_key, 'status', p_verdict, 'version', v.version, 'on_behalf', v_role = 'backend'), true, v_me);
end $$;

-- Lo que falta. Casting: nadie por revisar y al menos una persona aprobada. El resto: todo aprobado.
create or replace function public._approvals_missing(p_event uuid) returns text
language sql stable security definer set search_path = public as $$
  select string_agg(
           case when t.total = 0 then g.name || ': falta subirlo'
                when t.open > 0 then g.name || ': ' || t.open || ' por aprobar'
                else g.name || ': falta al menos una persona aprobada' end,
           '; ' order by g.ord)
  from events e
  cross join lateral unnest(e.approval_groups) with ordinality as u(key, ord0)
  join (values ('casting', 'Casting', 1), ('uniforme', 'Uniforme', 2), ('utileria', 'Utilería', 3), ('referencias', 'Referencias visuales', 4))
       as g(key, name, ord) on g.key = u.key
  cross join lateral (
    select count(*) as total,
           count(*) filter (where case when u.key = 'casting' then a.status in ('pending', 'changes_requested') else a.status <> 'approved' end) as open,
           count(*) filter (where a.status = 'approved') as approved
    from event_approvals a where a.event_id = e.id and a.group_key = u.key and a.removed_at is null
  ) t
  where e.id = p_event and (t.total = 0 or t.open > 0 or t.approved = 0)
$$;

-- El aviso de «todo aprobado» sale con la última decisión, sea cual sea su color.
create or replace function public._approvals_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('approved', 'backup', 'rejected') and old.status is distinct from new.status
     and public._approvals_missing(new.event_id) is null then
    perform public._system_notice(new.event_id, 'Aprobaste todo. El evento puede arrancar.');
    if not exists (select 1 from jsonb_array_elements(public._planning_status(new.event_id)) e where not (e ->> 'ready')::boolean) then
      perform public._system_notice(new.event_id, 'Planificación completa. El evento quedó desbloqueado.');
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 2 · Tipo de documento de identidad
-- ---------------------------------------------------------------------------

alter table people add column if not exists doc_type text not null default 'dni';
alter table people drop constraint if exists people_doc_type_check;
alter table people add constraint people_doc_type_check check (doc_type in ('dni', 'ce', 'pasaporte'));
alter table people drop constraint if exists people_organization_id_doc_number_key;
alter table people drop constraint if exists people_org_doc_key;
alter table people add constraint people_org_doc_key unique (organization_id, doc_type, doc_number);

-- Devuelve el número limpio, o falla con el motivo. DNI: 8 dígitos exactos.
create or replace function public._check_doc(p_type text, p_number text) returns text
language plpgsql immutable as $$
declare v text := upper(nullif(regexp_replace(coalesce(p_number, ''), '[\s.\-]', '', 'g'), ''));
begin
  if p_type not in ('dni', 'ce', 'pasaporte') then
    raise exception 'Elige el tipo de documento: DNI, carnet de extranjería o pasaporte.' using errcode = '22023';
  end if;
  if v is null then
    return null;
  end if;
  if p_type = 'dni' and v !~ '^[0-9]{8}$' then
    raise exception 'El DNI tiene exactamente 8 números.' using errcode = '22023';
  elsif p_type = 'ce' and v !~ '^[A-Z0-9]{9,12}$' then
    raise exception 'El carnet de extranjería tiene de 9 a 12 letras o números.' using errcode = '22023';
  elsif p_type = 'pasaporte' and v !~ '^[A-Z0-9]{6,12}$' then
    raise exception 'El pasaporte tiene de 6 a 12 letras o números.' using errcode = '22023';
  end if;
  return v;
end $$;

drop function if exists public.save_person(uuid, uuid, text, text, date, text, text, text, text);
-- Registrar o corregir a una persona. Si el documento ya está en la base, se actualiza esa ficha: nadie se registra dos veces.
create or replace function public.save_person(
  p_event uuid, p_person uuid, p_full_name text, p_doc_number text default null, p_doc_expires_on date default null,
  p_phone text default null, p_default_role text default null, p_photo_path text default null, p_doc_path text default null,
  p_doc_type text default 'dni'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_org uuid;
  v_id uuid := p_person;
  v_type text := coalesce(nullif(trim(coalesce(p_doc_type, '')), ''), 'dni');
  v_doc text;
  v_photo text := nullif(trim(coalesce(p_photo_path, '')), '');
  v_copy text := nullif(trim(coalesce(p_doc_path, '')), '');
begin
  perform public._require_planner(p_event);
  select organization_id into v_org from events where id = p_event;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Escribe el nombre completo.' using errcode = '22023';
  end if;
  v_doc := public._check_doc(v_type, p_doc_number);
  perform public._check_person_file(v_org, v_photo);
  perform public._check_person_file(v_org, v_copy);
  if v_id is null and v_doc is not null then
    select id into v_id from people where organization_id = v_org and doc_type = v_type and doc_number = v_doc;
  end if;
  if v_id is null then
    insert into people (organization_id, full_name, doc_type, doc_number, doc_expires_on, phone, default_role, photo_path, doc_path, created_by)
    values (v_org, trim(p_full_name), v_type, v_doc, p_doc_expires_on, nullif(trim(coalesce(p_phone, '')), ''),
            nullif(trim(coalesce(p_default_role, '')), ''), v_photo, v_copy, v_me)
    returning id into v_id;
  else
    update people set
      full_name = trim(p_full_name),
      doc_type = case when v_doc is null then doc_type else v_type end,
      doc_number = coalesce(v_doc, doc_number),
      doc_expires_on = coalesce(p_doc_expires_on, doc_expires_on),
      phone = coalesce(nullif(trim(coalesce(p_phone, '')), ''), phone),
      default_role = coalesce(nullif(trim(coalesce(p_default_role, '')), ''), default_role),
      photo_path = coalesce(v_photo, photo_path),
      doc_path = coalesce(v_copy, doc_path),
      updated_at = now()
    where id = v_id and organization_id = v_org;
    if not found then
      raise exception 'Esa persona no está en la base de esta organización.' using errcode = '42501';
    end if;
  end if;
  return v_id;
end $$;

drop function if exists public.event_people_board(uuid);
-- La lista que ve la pantalla. Niveles 1 y 2: toda la base, con documento. Niveles 3 y 4: solo el personal del evento, sin datos personales.
create or replace function public.event_people_board(p_event uuid)
returns table (person_id uuid, full_name text, default_role text, role text, assigned boolean, photo_path text,
               doc_state text, doc_number text, doc_expires_on date, doc_path text, phone text, doc_type text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_full boolean := public._my_level(p_event) <= 2;   -- también exige ser del equipo
  v_day date := public._event_day(p_event);
begin
  return query
    select p.id, p.full_name, p.default_role, ep.role, ep.person_id is not null, p.photo_path,
           public._person_doc_state(p, v_day),
           case when v_full then p.doc_number end, case when v_full then p.doc_expires_on end,
           case when v_full then p.doc_path end, case when v_full then p.phone end,
           case when v_full then p.doc_type end
    from people p
    join events e on e.id = p_event and e.organization_id = p.organization_id
    left join event_people ep on ep.event_id = p_event and ep.person_id = p.id
    where v_full or ep.person_id is not null
    order by (ep.person_id is null), p.full_name;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Catálogo de cargos: la productora propone, el backend aprueba
-- ---------------------------------------------------------------------------

create table if not exists role_catalog (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name            text not null check (length(trim(name)) between 2 and 60),
  name_key        text not null,                       -- en minúsculas y sin espacios de más: evita repetidos
  status          text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  proposed_by     uuid references profiles(id),
  proposed_event  uuid references events(id) on delete set null,
  reviewed_by     uuid references profiles(id),
  reviewed_at     timestamptz,
  created_at      timestamptz not null default now(),
  unique (organization_id, name_key)
);

-- Quién aprueba cargos: el administrador de la organización o el backend de alguno de sus eventos.
create or replace function public.can_review_roles(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_org_admin(p_org)
      or exists (select 1 from event_members m join events e on e.id = m.event_id
                 where e.organization_id = p_org and m.profile_id = auth.uid() and m.role = 'backend')
$$;

alter table role_catalog enable row level security;
-- Lo lee quien maneja la base de personas de la organización o aprueba sus cargos. Se escribe con las funciones de abajo.
drop policy if exists role_catalog_read on role_catalog;
create policy role_catalog_read on role_catalog for select to authenticated
  using (public.can_manage_people(organization_id) or public.can_review_roles(organization_id));

-- Proponer un cargo nuevo. Si ya existe, devuelve el que hay.
create or replace function public.propose_role(p_event uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_org uuid;
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_key text;
  v_id uuid;
begin
  perform public._require_planner(p_event);
  if length(v_name) < 2 or length(v_name) > 60 then
    raise exception 'Escribe el cargo (de 2 a 60 letras).' using errcode = '22023';
  end if;
  v_key := lower(v_name);
  select organization_id into v_org from events where id = p_event;
  select id into v_id from role_catalog where organization_id = v_org and name_key = v_key;
  if v_id is not null then
    return v_id;
  end if;
  insert into role_catalog (organization_id, name, name_key, proposed_by, proposed_event)
  values (v_org, v_name, v_key, v_me, p_event) returning id into v_id;
  perform public._log(p_event, 'planning_updated',
    format('%s propuso el cargo «%s». Espera la aprobación del backend.', public._actor_name(v_me), v_name),
    1, 'role', v_id, jsonb_build_object('status', 'pending'), false, v_me);
  return v_id;
end $$;

create or replace function public.review_role(p_role uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v role_catalog;
begin
  select * into v from role_catalog where id = p_role for update;
  if not found or v_me is null or not public.can_review_roles(v.organization_id) then
    raise exception 'Los cargos nuevos los aprueba el backend.' using errcode = '42501';
  end if;
  if p_approve is null then
    raise exception 'Indica si apruebas el cargo.' using errcode = '22023';
  end if;
  update role_catalog set status = case when p_approve then 'approved' else 'rejected' end, reviewed_by = v_me, reviewed_at = now()
    where id = v.id;
  if v.proposed_event is not null then
    perform public._log(v.proposed_event, 'planning_updated',
      format('%s %s el cargo «%s»%s', public._actor_name(v_me), case when p_approve then 'aprobó' else 'no aprobó' end, v.name,
             case when p_approve then ': ya está en el catálogo de todos.' else '.' end),
      1, 'role', v.id, jsonb_build_object('status', case when p_approve then 'approved' else 'rejected' end), false, v_me);
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Permisos
-- ---------------------------------------------------------------------------

grant select on role_catalog to authenticated;
grant all on role_catalog to service_role;

revoke execute on function public._clean_profile(jsonb) from public, anon, authenticated;
revoke execute on function public._check_doc(text, text) from public, anon, authenticated;
revoke execute on function public._approvals_missing(uuid) from public, anon, authenticated;
revoke execute on function public._approvals_notice() from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.add_approval_item(uuid, text, text, text, text, text, jsonb)',
    'public.set_approval_profile(uuid, jsonb)',
    'public.update_approval_item(uuid, text, text, text, text, text)',
    'public.decide_casting(uuid, text, text)',
    'public.save_person(uuid, uuid, text, text, date, text, text, text, text, text)',
    'public.event_people_board(uuid)',
    'public.can_review_roles(uuid)',
    'public.propose_role(uuid, text)',
    'public.review_role(uuid, boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

-- El usuario de ejemplo se llama como el rol que ve Fer en pantalla: Backend.
update profiles set full_name = 'Backend de ejemplo' where full_name = 'Torre de control de ejemplo';


-- ===================== 20261210000017_banco_de_talentos.sql =====================
-- MANDO · Migración 17 · Banco de talentos (decisiones 55 a 58).
--
--   1. La base de personas de la organización pasa a ser un banco de talentos: cada persona guarda sus
--      categorías (anfitriona, modelo, host...), su mini ficha y la constancia de que autorizó guardar sus datos.
--      Se reconoce por tipo y número de documento, en todos los eventos.
--   2. Del banco al casting con un toque: la persona entra con su foto y su ficha al casting del evento.
--   3. Importar una lista (CSV de la castinera) y exportar el banco.
-- No hay tablas nuevas: se amplían people y event_approvals, que ya tienen seguridad por fila. Los datos
-- personales siguen visibles solo para quienes manejan la base (niveles 1 y 2). Pruebas en tests/db/talentos.test.ts.

alter table people add column if not exists categories text[] not null default '{}';
alter table people add column if not exists profile jsonb not null default '{}'::jsonb;
alter table people add column if not exists consent_at timestamptz;
alter table people add column if not exists consent_by uuid references profiles(id);
alter table people add column if not exists source text not null default 'manual';
alter table people drop constraint if exists people_source_check;
alter table people add constraint people_source_check check (source in ('manual', 'csv'));
create index if not exists people_categories_idx on people using gin (categories);

alter table event_approvals add column if not exists person_id uuid references people(id) on delete set null;
create index if not exists event_approvals_person_idx on event_approvals (person_id) where person_id is not null;

-- Categorías limpias: en minúsculas, sin repetidos, hasta 12.
create or replace function public._clean_categories(p_categories text[]) returns text[]
language sql immutable as $$
  select coalesce(array_agg(c order by c), '{}')
  from (select distinct left(lower(regexp_replace(trim(x), '\s+', ' ', 'g')), 40) as c
        from unnest(coalesce(p_categories, '{}')) x where trim(x) <> '' limit 12) t
$$;

-- ---------------------------------------------------------------------------
-- 1 · Guardar un talento
-- ---------------------------------------------------------------------------

-- Registrar o actualizar. Si el documento ya está en el banco, se actualiza esa ficha: vuelve con sus datos.
-- La mini ficha se suma a la que había (lo nuevo pisa lo viejo, lo que no se manda se conserva).
create or replace function public.save_talent(
  p_event uuid, p_person uuid, p_full_name text, p_doc_type text default 'dni', p_doc_number text default null,
  p_categories text[] default null, p_profile jsonb default null, p_phone text default null,
  p_photo_path text default null, p_consent boolean default false
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_org uuid;
  v_id uuid := p_person;
  v_new boolean := false;
  v_type text := coalesce(nullif(trim(coalesce(p_doc_type, '')), ''), 'dni');
  v_doc text;
  v_photo text := nullif(trim(coalesce(p_photo_path, '')), '');
  v_name text := regexp_replace(trim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_cats text[] := public._clean_categories(p_categories);
  v_profile jsonb := public._clean_profile(p_profile);
begin
  perform public._require_planner(p_event);
  select organization_id into v_org from events where id = p_event;
  if v_name = '' then
    raise exception 'Escribe el nombre completo.' using errcode = '22023';
  end if;
  v_doc := public._check_doc(v_type, p_doc_number);
  perform public._check_person_file(v_org, v_photo);
  if v_id is null and v_doc is not null then
    select id into v_id from people where organization_id = v_org and doc_type = v_type and doc_number = v_doc;
  end if;
  if v_id is null then
    if not coalesce(p_consent, false) then
      raise exception 'Confirma que la persona autorizó guardar sus datos y su foto.' using errcode = '22023';
    end if;
    insert into people (organization_id, full_name, doc_type, doc_number, phone, photo_path, categories, profile, consent_at, consent_by, created_by)
    values (v_org, v_name, v_type, v_doc, nullif(trim(coalesce(p_phone, '')), ''), v_photo, v_cats, v_profile, now(), v_me, v_me)
    returning id into v_id;
    v_new := true;
  else
    update people set
      full_name = v_name,
      doc_type = case when v_doc is null then doc_type else v_type end,
      doc_number = coalesce(v_doc, doc_number),
      phone = coalesce(nullif(trim(coalesce(p_phone, '')), ''), phone),
      photo_path = coalesce(v_photo, photo_path),
      categories = case when p_categories is null then categories else v_cats end,
      profile = profile || v_profile,
      consent_at = case when coalesce(p_consent, false) and consent_at is null then now() else consent_at end,
      consent_by = case when coalesce(p_consent, false) and consent_at is null then v_me else consent_by end,
      updated_at = now()
    where id = v_id and organization_id = v_org;
    if not found then
      raise exception 'Esa persona no está en el banco de esta organización.' using errcode = '42501';
    end if;
  end if;
  perform public._log(p_event, 'planning_updated',
    format('%s %s a %s en el banco de talentos.', public._actor_name(v_me), case when v_new then 'registró' else 'actualizó' end, v_name),
    1, 'person', v_id, jsonb_build_object('talent', true, 'new', v_new), false, v_me);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 2 · Leer el banco. Solo quienes manejan la base (niveles 1 y 2).
-- ---------------------------------------------------------------------------

create or replace function public.talent_bank(p_event uuid)
returns table (person_id uuid, full_name text, doc_type text, doc_number text, phone text, photo_path text, categories text[],
               profile jsonb, default_role text, consent boolean, events int, in_casting boolean, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  perform public._require_planner(p_event);
  return query
    select p.id, p.full_name, p.doc_type, p.doc_number, p.phone, p.photo_path, p.categories, p.profile, p.default_role,
           p.consent_at is not null,
           (select count(distinct x.event_id)::int from (
              select ep.event_id from event_people ep where ep.person_id = p.id
              union all
              select a.event_id from event_approvals a where a.person_id = p.id and a.removed_at is null) x),
           exists (select 1 from event_approvals a where a.event_id = p_event and a.person_id = p.id and a.removed_at is null),
           p.updated_at
    from people p join events e on e.id = p_event and e.organization_id = p.organization_id
    order by p.full_name;
end $$;

-- Buscar por documento: «si vuelvo a escribir el DNI de Mayra, vuelve con sus datos».
create or replace function public.find_talent(p_event uuid, p_doc_type text, p_doc_number text) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare v_doc text; v_id uuid;
begin
  perform public._require_planner(p_event);
  v_doc := public._check_doc(coalesce(p_doc_type, 'dni'), p_doc_number);
  if v_doc is null then
    return null;
  end if;
  select p.id into v_id from people p join events e on e.id = p_event and e.organization_id = p.organization_id
   where p.doc_type = coalesce(p_doc_type, 'dni') and p.doc_number = v_doc;
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Del banco al casting
-- ---------------------------------------------------------------------------

create or replace function public.add_casting_from_talent(p_event uuid, p_person uuid, p_detail text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v people;
  v_id uuid;
  v_n int;
  v_code text;
begin
  perform public._require_planner(p_event);
  if (select status from events where id = p_event) = 'closed' then
    raise exception 'El evento está cerrado: ya no acepta cambios.' using errcode = '42501';
  end if;
  select p.* into v from people p join events e on e.organization_id = p.organization_id where p.id = p_person and e.id = p_event;
  if not found then
    raise exception 'Esa persona no está en el banco de esta organización.' using errcode = '42501';
  end if;
  if exists (select 1 from event_approvals where event_id = p_event and person_id = p_person and removed_at is null) then
    raise exception '% ya está en el casting de este evento.', v.full_name using errcode = '22023';
  end if;
  perform 1 from events where id = p_event for update;   -- un código a la vez
  select count(*) + 1 into v_n from event_approvals where event_id = p_event and group_key = 'casting';
  v_code := 'C-' || lpad(v_n::text, 2, '0');
  insert into event_approvals (event_id, group_key, code, name, detail, file_path, profile, person_id, created_by)
  values (p_event, 'casting', v_code, v.full_name,
          coalesce(nullif(trim(coalesce(p_detail, '')), ''), initcap(v.categories[1]), v.default_role),
          v.photo_path, v.profile, v.id, v_me)
  returning id into v_id;
  perform public._log(p_event, 'approval_updated',
    format('%s sumó a %s al casting desde el banco de talentos (%s).', public._actor_name(v_me), v.full_name, v_code),
    1, 'approval', v_id, jsonb_build_object('group', 'casting', 'status', 'pending', 'talent', true), true, v_me);
  return v_id;
end $$;

-- La foto de una persona del banco la ve también el cliente del evento donde esa persona está en casting.
create or replace function public.can_read_person_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_org uuid;
begin
  if split_part(p_name, '/', 1) <> 'personas' or split_part(p_name, '/', 3) not in ('foto', 'dni')
     or split_part(p_name, '/', 2) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  v_org := split_part(p_name, '/', 2)::uuid;
  if public.can_manage_people(v_org) then return true; end if;
  if split_part(p_name, '/', 3) <> 'foto' then return false; end if;
  return exists (select 1 from event_members m join events e on e.id = m.event_id
                 where e.organization_id = v_org and m.profile_id = auth.uid() and m.role <> 'viewer')
      or exists (select 1 from event_approvals a
                 where a.file_path = p_name and a.removed_at is null and public.is_event_member(a.event_id));
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Importar una lista
-- ---------------------------------------------------------------------------

-- p_rows: [{ "nombre": "...", "tipo": "dni", "documento": "...", "telefono": "...", "categorias": ["modelo"], "ficha": {...} }]
-- Devuelve cuántas se crearon, cuántas se actualizaron y qué filas se saltó, con el motivo.
create or replace function public.import_talents(p_event uuid, p_rows jsonb, p_consent boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_org uuid;
  r jsonb;
  v_n int := 0;
  v_created int := 0;
  v_updated int := 0;
  v_skipped jsonb := '[]'::jsonb;
  v_name text; v_type text; v_doc text; v_id uuid; v_cats text[]; v_profile jsonb; v_phone text;
begin
  perform public._require_planner(p_event);
  select organization_id into v_org from events where id = p_event;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then
    raise exception 'La lista está vacía.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_rows) > 500 then
    raise exception 'La lista tiene más de 500 personas. Divídela en partes.' using errcode = '22023';
  end if;
  if not coalesce(p_consent, false) then
    raise exception 'Confirma que estas personas autorizaron guardar sus datos.' using errcode = '22023';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_n := v_n + 1;
    v_name := regexp_replace(trim(coalesce(r ->> 'nombre', '')), '\s+', ' ', 'g');
    if v_name = '' then
      v_skipped := v_skipped || jsonb_build_object('fila', v_n, 'motivo', 'Falta el nombre');
      continue;
    end if;
    v_type := coalesce(nullif(trim(coalesce(r ->> 'tipo', '')), ''), 'dni');
    begin
      v_doc := public._check_doc(v_type, r ->> 'documento');
    exception when sqlstate '22023' then
      v_skipped := v_skipped || jsonb_build_object('fila', v_n, 'motivo', v_name || ': ' || sqlerrm);
      continue;
    end;
    v_cats := public._clean_categories(array(select jsonb_array_elements_text(
                case when jsonb_typeof(r -> 'categorias') = 'array' then r -> 'categorias' else '[]'::jsonb end)));
    v_profile := public._clean_profile(r -> 'ficha');
    v_phone := nullif(trim(coalesce(r ->> 'telefono', '')), '');

    v_id := null;
    if v_doc is not null then
      select id into v_id from people where organization_id = v_org and doc_type = v_type and doc_number = v_doc;
    else
      -- Sin documento: la misma persona es la que tiene el mismo nombre y tampoco tiene documento.
      select id into v_id from people where organization_id = v_org and doc_number is null and lower(full_name) = lower(v_name) limit 1;
    end if;
    if v_id is null then
      insert into people (organization_id, full_name, doc_type, doc_number, phone, categories, profile, consent_at, consent_by, source, created_by)
      values (v_org, v_name, v_type, v_doc, v_phone, v_cats, v_profile, now(), v_me, 'csv', v_me);
      v_created := v_created + 1;
    else
      update people set full_name = v_name, phone = coalesce(v_phone, phone),
        categories = public._clean_categories(categories || v_cats), profile = profile || v_profile,
        consent_at = coalesce(consent_at, now()), consent_by = coalesce(consent_by, v_me), updated_at = now()
      where id = v_id;
      v_updated := v_updated + 1;
    end if;
  end loop;

  perform public._log(p_event, 'planning_updated',
    format('%s importó una lista al banco de talentos: %s nuevas, %s actualizadas, %s sin entrar.',
           public._actor_name(v_me), v_created, v_updated, jsonb_array_length(v_skipped)),
    1, 'event', p_event, jsonb_build_object('created', v_created, 'updated', v_updated, 'skipped', jsonb_array_length(v_skipped)), false, v_me);
  return jsonb_build_object('created', v_created, 'updated', v_updated, 'skipped', v_skipped);
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Permisos
-- ---------------------------------------------------------------------------

revoke execute on function public._clean_categories(text[]) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.save_talent(uuid, uuid, text, text, text, text[], jsonb, text, text, boolean)',
    'public.talent_bank(uuid)',
    'public.find_talent(uuid, text, text)',
    'public.add_casting_from_talent(uuid, uuid, text)',
    'public.can_read_person_file(text)',
    'public.import_talents(uuid, jsonb, boolean)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;


-- ===================== 20261211000018_cadena_de_mando.sql =====================
-- MANDO · Migración 18 · Cadena de mando, visibilidad por persona, marcas y tercerización (decisiones 59 a 64).
--
--   1. Cadena de mando: cada persona del equipo puede tener un área, un mando al que reporta y su visibilidad.
--      Un mando central puede tener 8, 12 o 20 submandos bajo el mismo evento.
--   2. Visibilidad: «completa» (todo el evento), «area» (solo las actividades de su área) o «propia» (solo lo suyo).
--      Lo decide la base de datos, no la pantalla. Un submando nunca ve presupuesto, casting, expediente ajeno,
--      citados ni avisos al cliente: ve su mando, como un MANDO Express del equipo.
--   3. Marcas del evento: logos del cliente, de la agencia y de la productora. Modalidad del evento: directo,
--      de agencia o tercerizado.
--   4. Cambios de emergencia: 48 h, 24 h o último minuto. Solo se agregan; quedan en la bitácora.
--   5. Lista de ingreso para el local, con documento y cargo.
-- Toda tabla nueva tiene seguridad por fila y su prueba en tests/db. La bitácora sigue sin poder editarse.

alter type log_kind add value if not exists 'command_set';
alter type log_kind add value if not exists 'emergency_change';
alter type log_kind add value if not exists 'brand_updated';

-- ---------------------------------------------------------------------------
-- 1 · Esquema
-- ---------------------------------------------------------------------------

alter table event_members add column if not exists area_id uuid references areas(id) on delete set null;
alter table event_members add column if not exists reports_to uuid references profiles(id);
alter table event_members add column if not exists visibility text not null default 'completa'
  check (visibility in ('completa', 'area', 'propia'));
-- Los productores (niveles 1 y 2) siempre ven todo: limitar lo que alguien ve es para coordinación y técnicos.
-- Así, todo permiso que ya dependía del nivel (banco de talentos, documentos, presupuesto) sigue valiendo igual.
alter table event_members drop constraint if exists event_members_visibility_level;
alter table event_members add constraint event_members_visibility_level
  check (visibility = 'completa' or (role = 'producer' and level >= 3));
create index if not exists event_members_reports_idx on event_members (event_id, reports_to);

alter table invitations add column if not exists area_id uuid references areas(id) on delete set null;
alter table invitations add column if not exists reports_to uuid references profiles(id);
alter table invitations add column if not exists visibility text check (visibility in ('completa', 'area', 'propia'));

alter table events add column if not exists modality text not null default 'directo'
  check (modality in ('directo', 'agencia', 'tercerizado'));
alter table events add column if not exists agency_name text;

create table if not exists event_brands (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references events(id) on delete cascade,
  kind       text not null check (kind in ('cliente', 'agencia', 'productora')),
  name       text not null check (length(trim(name)) between 1 and 80),
  file_path  text,                              -- logo en el cubo privado, <evento>/marcas/. null = solo el nombre
  sort_order int not null default 0,
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create unique index if not exists event_brands_name_idx on event_brands (event_id, kind, lower(name));

create table if not exists emergency_changes (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references events(id) on delete cascade,
  kind         text not null check (kind in ('persona', 'proveedor', 'horario', 'locacion', 'otro')),
  time_window  text not null check (time_window in ('con_tiempo', '48h', '24h', 'ultimo_minuto')),
  title        text not null check (length(trim(title)) between 1 and 160),
  detail       text check (detail is null or length(detail) <= 1000),
  hours_before numeric(8, 1),                   -- horas que faltaban para el evento; negativo = ya empezó
  created_by   uuid not null references profiles(id),
  created_at   timestamptz not null default now()
);
create index if not exists emergency_changes_event_idx on emergency_changes (event_id, created_at desc);

-- ---------------------------------------------------------------------------
-- 2 · Quién ve qué
-- ---------------------------------------------------------------------------

-- Ve todo el evento: el backend y quien tiene visibilidad completa. El cliente nunca.
create or replace function public.sees_all(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_members m
                 where m.event_id = p_event and m.profile_id = auth.uid()
                   and m.role <> 'viewer' and (m.role = 'backend' or m.visibility = 'completa'))
$$;

-- Una actividad de la hoja de ruta. El submando ve las de su área, las que tiene a su cargo y los hitos
-- del evento (necesita saber a qué hora abren puertas).
create or replace function public.can_see_item(p_event uuid, p_area uuid, p_owner uuid, p_milestone boolean, p_visible boolean)
returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when m.role = 'viewer' then coalesce(p_visible, false)
      when m.role = 'backend' or m.visibility = 'completa' then true
      when p_owner = auth.uid() or coalesce(p_milestone, false) then true
      when m.visibility = 'area' then p_area is not null and p_area = m.area_id
      else false
    end
    from event_members m where m.event_id = p_event and m.profile_id = auth.uid()), false)
$$;

create or replace function public.can_see_item_id(p_item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public.can_see_item(i.event_id, i.area_id, i.owner_id, i.is_milestone, i.visible_to_viewer)
                   from route_items i where i.id = p_item), false)
$$;

-- Lo que cuelga de una actividad (alertas, evidencias, bitácora, cambios, momentos): el cliente ve lo visible,
-- quien ve todo ve todo, y el submando ve lo que hizo él y lo de las actividades que le tocan.
create or replace function public.can_see_scoped(p_event uuid, p_visible boolean, p_actor uuid, p_item uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when m.role = 'viewer' then coalesce(p_visible, false)
      when m.role = 'backend' or m.visibility = 'completa' then true
      else coalesce(p_actor = auth.uid(), false) or (p_item is not null and public.can_see_item_id(p_item))
    end
    from event_members m where m.event_id = p_event and m.profile_id = auth.uid()), false)
$$;

drop policy if exists route_items_read on route_items;
create policy route_items_read on route_items for select to authenticated
  using (public.can_see_item(event_id, area_id, owner_id, is_milestone, visible_to_viewer));

drop policy if exists alerts_read on alerts;
create policy alerts_read on alerts for select to authenticated
  using (public.can_see_scoped(event_id, visible_to_viewer, raised_by, case when entity_type = 'route_item' then entity_id end));

drop policy if exists evidences_read on evidences;
create policy evidences_read on evidences for select to authenticated
  using (public.can_see_scoped(event_id, visible_to_viewer, captured_by, route_item_id));

drop policy if exists log_read on log_entries;
create policy log_read on log_entries for select to authenticated
  using (public.can_see_scoped(event_id, visible_to_viewer, actor_id, case when entity_type = 'route_item' then entity_id end));

drop policy if exists change_requests_read on change_requests;
create policy change_requests_read on change_requests for select to authenticated
  using (public.can_see_scoped(event_id, false, requested_by, item_id));

drop policy if exists moments_read on critical_moments;
create policy moments_read on critical_moments for select to authenticated
  using (public.can_see_scoped(event_id, false, opened_by, route_item_id));

-- Los compromisos se ven si se ve su momento (la subconsulta pasa por la política de arriba).
drop policy if exists commitments_read on commitments;
create policy commitments_read on commitments for select to authenticated
  using (public.sees_all(event_id)
         or (public.is_event_team(event_id) and exists (select 1 from critical_moments m where m.id = moment_id)));

-- Expediente: contratos, facturas y seguros. El submando solo ve lo que le toca subir o lo que subió.
drop policy if exists event_requirements_read on event_requirements;
create policy event_requirements_read on event_requirements for select to authenticated
  using (public.sees_all(event_id)
         or (public.is_event_team(event_id) and (owner_id = auth.uid() or done_by = auth.uid())));

-- Citados (teléfonos y correos), casting y avisos al cliente: solo quien ve todo. El cliente sigue viendo lo suyo.
drop policy if exists event_guests_read on event_guests;
create policy event_guests_read on event_guests for select to authenticated using (public.sees_all(event_id));

drop policy if exists event_approvals_read on event_approvals;
create policy event_approvals_read on event_approvals for select to authenticated
  using (public.sees_all(event_id) or public.my_event_role(event_id) = 'viewer');

drop policy if exists client_notices_read on client_notices;
create policy client_notices_read on client_notices for select to authenticated
  using (public.sees_all(event_id) or public.my_event_role(event_id) = 'viewer');

-- Presupuesto: además del nivel, hace falta visibilidad completa. Un submando nunca ve montos.
create or replace function public.can_see_budget(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_members m where m.event_id = p_event and m.profile_id = auth.uid()
                 and (m.role = 'viewer' or m.role = 'backend'
                      or (coalesce(m.level, 4) <= 2 and m.visibility = 'completa')))
$$;
create or replace function public.can_see_budget_lines(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_members m where m.event_id = p_event and m.profile_id = auth.uid()
                 and (m.role = 'backend'
                      or (m.role = 'producer' and coalesce(m.level, 4) <= 2 and m.visibility = 'completa'
                          and coalesce((select breakdown_visible from event_budgets b where b.event_id = p_event), false))))
$$;

-- Lo que dejaron los demás en la encuesta de cierre: niveles 1 y 2 con visibilidad completa.
create or replace function public.can_read_feedback(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from event_members
    where event_id = p_event and profile_id = auth.uid() and role <> 'viewer' and level is not null and level <= 2
      and (role = 'backend' or visibility = 'completa')
  );
$$;

-- La base de personas y el banco de talentos: igual, niveles 1 y 2 con visibilidad completa.
create or replace function public.can_manage_people(p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_org_admin(p_org)
      or exists (select 1 from event_members m join events e on e.id = m.event_id
                 where e.organization_id = p_org and m.profile_id = auth.uid()
                   and m.role <> 'viewer' and coalesce(m.level, 4) <= 2
                   and (m.role = 'backend' or m.visibility = 'completa'))
$$;

-- Archivos del cubo privado. Antes todo el equipo leía cualquier archivo del evento; ahora el submando lee
-- solo los de las evidencias que ve, los documentos que le tocan y los logos.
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
                   and public.can_see_scoped(ev.event_id, ev.visible_to_viewer, ev.captured_by, ev.route_item_id))
      or (public.is_event_team(v_event)
          and exists (select 1 from event_requirements r
                      where r.file_path = p_name and r.event_id = v_event
                        and (r.owner_id = auth.uid() or r.done_by = auth.uid())));
end $$;

create or replace function public.can_read_approval_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) <> 'aprobaciones' then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  return public.sees_all(v_event) or coalesce(public.my_event_role(v_event) = 'viewer', false);
end $$;

-- Un submando solo marca «en curso» o «cumplida» las actividades de su mando.
create or replace function public._route_items_scope_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.status is distinct from old.status and new.status in ('in_progress', 'done')
     and public.is_event_team(old.event_id)
     and not public.can_see_item(old.event_id, old.area_id, old.owner_id, old.is_milestone, old.visible_to_viewer) then
    raise exception 'Esa actividad no es de tu mando.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists route_items_scope_guard on route_items;
create trigger route_items_scope_guard before update of status on route_items
  for each row execute function public._route_items_scope_guard();

-- Tampoco pide cambios sobre actividades que no ve.
create or replace function public._change_requests_scope_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.item_id is not null and public.is_event_team(new.event_id)
     and not public.can_see_item_id(new.item_id) then
    raise exception 'Esa actividad no es de tu mando.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists change_requests_scope_guard on change_requests;
create trigger change_requests_scope_guard before insert on change_requests
  for each row execute function public._change_requests_scope_guard();

-- Las invitaciones las ve el backend y quien las hizo.
drop policy if exists invitations_read on invitations;
create policy invitations_read on invitations for select to authenticated
  using (public.is_event_backend(event_id) or (invited_by = auth.uid() and public.sees_all(event_id)));

-- ---------------------------------------------------------------------------
-- 3 · Armar la cadena de mando
-- ---------------------------------------------------------------------------

-- Busca el área por nombre dentro del evento; si no existe, la crea.
create or replace function public._area_by_name(p_event uuid, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text := nullif(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), ''); v_id uuid;
begin
  if v_name is null then return null; end if;
  if length(v_name) > 60 then
    raise exception 'El nombre del área es muy largo.' using errcode = '22023';
  end if;
  select id into v_id from areas where event_id = p_event and lower(name) = lower(v_name) limit 1;
  if v_id is null then
    insert into areas (event_id, name, sort_order)
    values (p_event, v_name, coalesce((select max(sort_order) from areas where event_id = p_event), 0) + 1)
    returning id into v_id;
  end if;
  return v_id;
end $$;

-- ¿Puede quien llama dar mando a alguien de ese nivel? El backend, siempre. El productor de campo con
-- visibilidad completa, solo a coordinación y técnicos (niveles 3 y 4): sus submandos.
create or replace function public._can_command(p_event uuid, p_target_level int) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from event_members m
                 where m.event_id = p_event and m.profile_id = auth.uid()
                   and (m.role = 'backend'
                        or (m.role = 'producer' and m.level = 2 and m.visibility = 'completa' and coalesce(p_target_level, 0) >= 3)))
$$;

-- El mando al que reporta tiene que ser del equipo, con igual o mayor jerarquía, y sin cerrar un círculo.
create or replace function public._check_reports_to(p_event uuid, p_profile uuid, p_level int, p_reports_to uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare v_boss event_members; v_cursor uuid := p_reports_to; v_steps int := 0;
begin
  if p_reports_to is null then return; end if;
  select * into v_boss from event_members where event_id = p_event and profile_id = p_reports_to;
  if not found or v_boss.role = 'viewer' or p_reports_to = p_profile or coalesce(v_boss.level, 4) > coalesce(p_level, 4) then
    raise exception 'El mando tiene que ser alguien del equipo con igual o mayor jerarquía.' using errcode = '22023';
  end if;
  while v_cursor is not null and v_steps < 50 loop
    if v_cursor = p_profile then
      raise exception 'Esa persona ya está bajo el mando de quien quieres asignarle.' using errcode = '22023';
    end if;
    select reports_to into v_cursor from event_members where event_id = p_event and profile_id = v_cursor;
    v_steps := v_steps + 1;
  end loop;
end $$;

create or replace function public._visibility_label(p_visibility text) returns text
language sql immutable as $$
  select case p_visibility when 'completa' then 'todo el evento' when 'area' then 'solo su área' else 'solo lo suyo' end
$$;

-- Definir el área, el mando y la visibilidad de una persona del equipo.
create or replace function public.set_member_command(
  p_event uuid, p_profile uuid, p_area text, p_reports_to uuid, p_visibility text
) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_target event_members; v_area uuid;
begin
  perform public._require_team(p_event);
  select * into v_target from event_members where event_id = p_event and profile_id = p_profile;
  if not found or v_target.role = 'viewer' then
    raise exception 'Esa persona no es del equipo.' using errcode = '22023';
  end if;
  if not public._can_command(p_event, v_target.level) then
    raise exception 'La cadena de mando la arma el backend o el productor a cargo.' using errcode = '42501';
  end if;
  if p_visibility is null or p_visibility not in ('completa', 'area', 'propia') then
    raise exception 'Elige qué ve esta persona.' using errcode = '22023';
  end if;
  if v_target.role = 'backend' and p_visibility <> 'completa' then
    raise exception 'El backend siempre ve todo el evento.' using errcode = '22023';
  end if;
  if coalesce(v_target.level, 4) <= 2 and p_visibility <> 'completa' then
    raise exception 'Un productor ve todo el evento. Para limitar lo que ve, dale un cargo de coordinación o técnico.' using errcode = '22023';
  end if;
  perform public._check_reports_to(p_event, p_profile, v_target.level, p_reports_to);
  v_area := public._area_by_name(p_event, p_area);
  if p_visibility = 'area' and v_area is null then
    raise exception 'Para ver solo su área, primero dile cuál es su área.' using errcode = '22023';
  end if;

  update event_members set area_id = v_area, reports_to = p_reports_to, visibility = p_visibility
   where event_id = p_event and profile_id = p_profile;

  perform public._log(p_event, 'command_set',
    format('%s definió el mando de %s: área %s, reporta a %s, ve %s.',
           public._actor_name(v_me), public._actor_name(p_profile),
           coalesce((select name from areas where id = v_area), 'sin área'),
           coalesce(public._actor_name(p_reports_to), 'el mando central'),
           public._visibility_label(p_visibility)),
    1, 'member', p_profile, jsonb_build_object('area_id', v_area, 'reports_to', p_reports_to, 'visibility', p_visibility), false, v_me);
end $$;

-- Invitar: ahora también con área, mando y visibilidad. El productor de campo puede invitar a sus submandos.
drop function if exists public.invite_to_event(uuid, text, text, text, event_role, smallint);
create or replace function public.invite_to_event(
  p_event uuid, p_email text, p_full_name text, p_title text, p_role event_role, p_level smallint default null,
  p_area text default null, p_reports_to uuid default null, p_visibility text default null
) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  v_me uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_user uuid;
  v_inv uuid;
  v_event_name text;
  v_is_backend boolean := public.is_event_backend(p_event);
  v_area uuid;
  v_boss uuid := p_reports_to;
  v_visibility text := p_visibility;
begin
  if p_event is null or not (v_is_backend or (p_role = 'producer' and public._can_command(p_event, p_level))) then
    raise exception 'Solo el productor general del evento puede invitar.' using errcode = '42501';
  end if;
  if (select status from events where id = p_event) = 'closed' then
    raise exception 'El evento está cerrado: ya no acepta cambios.' using errcode = '42501';
  end if;
  if v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Escribe un correo válido.' using errcode = '22023';
  end if;
  if coalesce(trim(p_full_name), '') = '' then
    raise exception 'Escribe el nombre de la persona.' using errcode = '22023';
  end if;
  if coalesce(trim(p_title), '') = '' then
    raise exception 'Elige el cargo de la persona.' using errcode = '22023';
  end if;
  perform public._check_role_level(p_role, p_level);

  -- Lo que ve: si no se dice, sale del nivel. Productores, todo; coordinación, su área; técnicos, lo suyo.
  if p_role = 'viewer' then
    v_visibility := null; v_boss := null;
  else
    if v_visibility is null then
      v_visibility := case when p_level <= 2 then 'completa' when p_level = 3 then 'area' else 'propia' end;
    end if;
    if v_visibility not in ('completa', 'area', 'propia') then
      raise exception 'Elige qué ve esta persona.' using errcode = '22023';
    end if;
    if p_level <= 2 and v_visibility <> 'completa' then
      raise exception 'Un productor ve todo el evento. Para limitar lo que ve, dale un cargo de coordinación o técnico.' using errcode = '22023';
    end if;
    if v_boss is null and not v_is_backend then v_boss := v_me; end if;   -- quien invita a su submando es su mando
    perform public._check_reports_to(p_event, null, p_level, v_boss);
    v_area := public._area_by_name(p_event, p_area);
    if v_visibility = 'area' and v_area is null then v_visibility := 'propia'; end if;  -- sin área todavía: ve solo lo suyo
  end if;

  if exists (select 1 from invitations where event_id = p_event and email = v_email and revoked_at is null) then
    raise exception 'Esa persona ya tiene una invitación a este evento.' using errcode = '23505';
  end if;

  select id into v_user from auth.users where lower(email) = v_email limit 1;
  if v_user is not null and exists (select 1 from event_members where event_id = p_event and profile_id = v_user) then
    raise exception 'Esa persona ya es parte del equipo.' using errcode = '23505';
  end if;

  insert into invitations (event_id, email, full_name, role, title, level, invited_by, accepted_at, accepted_by, area_id, reports_to, visibility)
  values (p_event, v_email, trim(p_full_name), p_role, trim(p_title), p_level, v_me,
          case when v_user is not null then now() end, v_user, v_area, v_boss, v_visibility)
  returning id into v_inv;

  if v_user is not null then
    insert into event_members (event_id, profile_id, role, title, level, invited_by, area_id, reports_to, visibility)
    values (p_event, v_user, p_role, trim(p_title), p_level, v_me, v_area, v_boss, coalesce(v_visibility, 'completa'));
  end if;

  select name into v_event_name from events where id = p_event;
  perform public._log(p_event, 'member_invited',
    format('%s invitó a %s como %s.', public._actor_name(v_me), trim(p_full_name), trim(p_title)),
    1, 'invitation', v_inv,
    jsonb_build_object('role', p_role, 'level', p_level, 'area_id', v_area, 'reports_to', v_boss, 'visibility', v_visibility), false, v_me);

  return jsonb_build_object('invitation_id', v_inv, 'joined', v_user is not null, 'event_name', v_event_name);
end $$;

-- Retirar una invitación: el backend, o quien la hizo.
create or replace function public.revoke_invitation(p_invitation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_event uuid; v_by uuid;
begin
  select event_id, invited_by into v_event, v_by from invitations where id = p_invitation;
  if v_event is null or not (public.is_event_backend(v_event) or (v_by = auth.uid() and public.sees_all(v_event))) then
    raise exception 'Solo el productor general del evento puede retirar invitaciones.' using errcode = '42501';
  end if;
  update invitations set revoked_at = now()
   where id = p_invitation and accepted_at is null and revoked_at is null;
  if not found then
    raise exception 'Esa invitación ya fue aceptada o retirada.' using errcode = '22023';
  end if;
end $$;

-- Al entrar con su código, la persona se une con el área, el mando y la visibilidad que le dieron.
create or replace function public.claim_invitations() returns int
language plpgsql security definer set search_path = public, auth as $$
declare
  v_me uuid := auth.uid();
  v_email text;
  v_inv record;
  v_count int := 0;
begin
  if v_me is null then
    raise exception 'Inicia sesión primero.' using errcode = '42501';
  end if;
  v_email := public._email_of(v_me);
  if v_email is null then return 0; end if;

  for v_inv in
    select * from invitations where email = v_email and accepted_at is null and revoked_at is null
    order by created_at
  loop
    insert into profiles (id, full_name) values (v_me, v_inv.full_name)
    on conflict (id) do update set full_name = excluded.full_name
      where profiles.full_name = split_part(v_email, '@', 1);

    insert into event_members (event_id, profile_id, role, title, level, invited_by, area_id, reports_to, visibility)
    values (v_inv.event_id, v_me, v_inv.role, v_inv.title, v_inv.level, v_inv.invited_by, v_inv.area_id,
            -- si su mando ya no está en el equipo, queda bajo el mando central
            (select m.profile_id from event_members m where m.event_id = v_inv.event_id and m.profile_id = v_inv.reports_to and m.role <> 'viewer'),
            coalesce(v_inv.visibility, 'completa'))
    on conflict (event_id, profile_id) do nothing;

    update invitations set accepted_at = now(), accepted_by = v_me where id = v_inv.id;
    perform public._log(v_inv.event_id, 'member_joined',
      format('%s activó su mando como %s.', public._actor_name(v_me), v_inv.title),
      1, 'invitation', v_inv.id, '{}'::jsonb, false, v_me);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- La cadena de mando que ve la pantalla. Quien ve todo, ve a todo el equipo. El submando ve su propia fila,
-- a su mando y a quienes tiene a cargo. El cliente no ve nada.
create or replace function public.command_chain(p_event uuid)
returns table (profile_id uuid, full_name text, title text, role event_role, level smallint, area_id uuid, area_name text,
               reports_to uuid, reports_to_name text, visibility text, subordinates int, active boolean)
language sql stable security definer set search_path = public as $$
  select m.profile_id, p.full_name, m.title, m.role, m.level, m.area_id, a.name, m.reports_to, b.full_name, m.visibility,
         (select count(*) from event_members s where s.event_id = m.event_id and s.reports_to = m.profile_id)::int,
         m.welcomed_at is not null
  from event_members m
  join profiles p on p.id = m.profile_id
  left join areas a on a.id = m.area_id
  left join profiles b on b.id = m.reports_to
  where m.event_id = p_event and m.role <> 'viewer'
    and (public.sees_all(p_event)
         or (public.is_event_team(p_event)
             and (m.profile_id = auth.uid() or m.reports_to = auth.uid()
                  or m.profile_id = (select me.reports_to from event_members me where me.event_id = p_event and me.profile_id = auth.uid()))))
  order by coalesce(m.level, 9), p.full_name
$$;

-- ---------------------------------------------------------------------------
-- 4 · Marcas del evento y modalidad
-- ---------------------------------------------------------------------------

alter table event_brands enable row level security;
-- Las marcas las ve todo miembro del evento: es su evento. Se escriben solo con las funciones de abajo.
drop policy if exists event_brands_read on event_brands;
create policy event_brands_read on event_brands for select to authenticated using (public.is_event_member(event_id));

create or replace function public.add_event_brand(p_event uuid, p_kind text, p_name text, p_file_path text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_name text := nullif(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
  v_id uuid;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'Las marcas del evento las carga el backend.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('cliente', 'agencia', 'productora') then
    raise exception 'Elige si la marca es del cliente, de la agencia o de la productora.' using errcode = '22023';
  end if;
  if v_name is null or length(v_name) > 80 then
    raise exception 'Escribe el nombre de la marca.' using errcode = '22023';
  end if;
  if v_path is not null and v_path not like p_event::text || '/marcas/%' then
    raise exception 'El logo no pertenece a este evento.' using errcode = '22023';
  end if;

  select id into v_id from event_brands where event_id = p_event and kind = p_kind and lower(name) = lower(v_name);
  if v_id is null then
    insert into event_brands (event_id, kind, name, file_path, sort_order, created_by)
    values (p_event, p_kind, v_name, v_path,
            coalesce((select max(sort_order) from event_brands where event_id = p_event), 0) + 1, v_me)
    returning id into v_id;
  else
    update event_brands set name = v_name, file_path = coalesce(v_path, file_path) where id = v_id;
  end if;

  perform public._log(p_event, 'brand_updated',
    format('%s cargó la marca «%s» (%s).', public._actor_name(v_me), v_name, p_kind),
    1, 'brand', v_id, jsonb_build_object('kind', p_kind, 'logo', v_path is not null), false, v_me);
  return v_id;
end $$;

create or replace function public.remove_event_brand(p_brand uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v event_brands;
begin
  select * into v from event_brands where id = p_brand;
  if not found or not public.is_event_backend(v.event_id) then
    raise exception 'Las marcas del evento las carga el backend.' using errcode = '42501';
  end if;
  perform public._require_team(v.event_id);
  delete from event_brands where id = v.id;
  perform public._log(v.event_id, 'brand_updated',
    format('%s quitó la marca «%s».', public._actor_name(v_me), v.name),
    1, 'brand', v.id, jsonb_build_object('kind', v.kind, 'removed', true), false, v_me);
end $$;

-- Directo, de agencia o tercerizado. Si hay agencia, se guarda su nombre.
create or replace function public.set_event_modality(p_event uuid, p_modality text, p_agency text default null) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); v_agency text := nullif(trim(coalesce(p_agency, '')), '');
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'La modalidad del evento la define el backend.' using errcode = '42501';
  end if;
  if p_modality is null or p_modality not in ('directo', 'agencia', 'tercerizado') then
    raise exception 'Elige la modalidad del evento.' using errcode = '22023';
  end if;
  if length(coalesce(v_agency, '')) > 80 then
    raise exception 'El nombre de la agencia es muy largo.' using errcode = '22023';
  end if;
  update events set modality = p_modality, agency_name = case when p_modality = 'directo' then null else v_agency end
   where id = p_event;
  perform public._log(p_event, 'note',
    format('%s marcó el evento como %s%s.', public._actor_name(v_me),
           case p_modality when 'directo' then 'directo con el cliente' when 'agencia' then 'evento de agencia' else 'tercerización' end,
           case when p_modality <> 'directo' and v_agency is not null then ' (' || v_agency || ')' else '' end),
    1, 'event', p_event, jsonb_build_object('modality', p_modality, 'agency', v_agency), false, v_me);
end $$;

-- Logos: <evento>/marcas/. Los sube el backend (PNG, JPG o WebP); los ve todo miembro del evento.
create or replace function public.can_upload_brand_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) <> 'marcas' or p_name !~* '\.(png|jpe?g|webp)$' then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  return public.is_event_backend(v_event) and coalesce((select status from events where id = v_event) <> 'closed', false);
end $$;

create or replace function public.can_read_brand_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) <> 'marcas' then
    return false;
  end if;
  return public.is_event_member(split_part(p_name, '/', 1)::uuid);
end $$;

-- La subida general de evidencias no sirve para la carpeta de marcas: ahí solo entra el backend.
create or replace function public.can_upload_evidence_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) in ('', 'marcas') then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  return public.is_event_team(v_event)
     and coalesce((select status from events where id = v_event) <> 'closed', false);
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Cambios de emergencia
-- ---------------------------------------------------------------------------

alter table emergency_changes enable row level security;
-- Los ve quien ve todo el evento, y cada quien los que reportó. Solo se agregan.
drop policy if exists emergency_changes_read on emergency_changes;
create policy emergency_changes_read on emergency_changes for select to authenticated
  using (public.sees_all(event_id) or (created_by = auth.uid() and public.is_event_team(event_id)));

create or replace function public._forbid_emergency_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'Los cambios de emergencia no se editan ni se borran.' using errcode = '42501';
end $$;
drop trigger if exists emergency_changes_no_update on emergency_changes;
create trigger emergency_changes_no_update before update or delete on emergency_changes
  for each row execute function public._forbid_emergency_mutation();

-- Reportar un cambio de emergencia. La ventana la calcula el servidor con la hora del evento:
-- más de 48 h = con tiempo; hasta 48 h; hasta 24 h; a 2 h o menos (o con el evento en marcha) = último minuto.
create or replace function public.report_emergency_change(p_event uuid, p_kind text, p_title text, p_detail text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_title text := nullif(regexp_replace(trim(coalesce(p_title, '')), '\s+', ' ', 'g'), '');
  v_detail text := nullif(trim(coalesce(p_detail, '')), '');
  v_hours numeric;
  v_window text;
  v_label text;
  v_level int;
  v_id uuid;
begin
  perform public._require_team(p_event);
  if public._my_level(p_event) > 3 then
    raise exception 'Los cambios de emergencia los reporta producción o coordinación.' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('persona', 'proveedor', 'horario', 'locacion', 'otro') then
    raise exception 'Elige qué cambia.' using errcode = '22023';
  end if;
  if v_title is null or length(v_title) > 160 then
    raise exception 'Cuenta en una línea qué cambia.' using errcode = '22023';
  end if;
  if length(coalesce(v_detail, '')) > 1000 then
    raise exception 'El detalle es muy largo.' using errcode = '22023';
  end if;

  select round(extract(epoch from (starts_at - now())) / 3600.0, 1) into v_hours from events where id = p_event;
  v_window := case when v_hours is null or v_hours > 48 then 'con_tiempo'
                   when v_hours > 24 then '48h' when v_hours > 2 then '24h' else 'ultimo_minuto' end;
  v_label := case v_window when 'con_tiempo' then 'con tiempo' when '48h' then '48 h antes'
                           when '24h' then '24 h antes' else 'último minuto' end;
  v_level := case v_window when '48h' then 1 when '24h' then 2 when 'ultimo_minuto' then 3 end;

  insert into emergency_changes (event_id, kind, time_window, title, detail, hours_before, created_by)
  values (p_event, p_kind, v_window, v_title, v_detail, v_hours, v_me)
  returning id into v_id;

  if v_level is not null then
    perform public._raise_alert(p_event, v_level, null, format('Cambio de emergencia · %s', v_label),
      v_title, 'emergency_change', v_id, v_me);
  end if;
  perform public._log(p_event, 'emergency_change',
    format('%s reportó un cambio de emergencia (%s): %s', public._actor_name(v_me), v_label, v_title),
    coalesce(v_level, 1), 'emergency_change', v_id,
    jsonb_build_object('kind', p_kind, 'window', v_window, 'hours_before', v_hours), false, v_me);
  return jsonb_build_object('id', v_id, 'window', v_window);
end $$;

-- ---------------------------------------------------------------------------
-- 6 · Lista de ingreso y responsable por defecto
-- ---------------------------------------------------------------------------

-- La lista que pide el local: quién viene, con qué documento y qué cargo. Lleva datos personales:
-- solo niveles 1 y 2 con visibilidad completa.
create or replace function public.access_list(p_event uuid)
returns table (full_name text, doc_type text, doc_number text, role text, doc_state text)
language plpgsql stable security definer set search_path = public as $$
declare v_day date := public._event_day(p_event);
begin
  if not exists (select 1 from event_members m where m.event_id = p_event and m.profile_id = auth.uid()
                 and m.role <> 'viewer' and coalesce(m.level, 4) <= 2 and (m.role = 'backend' or m.visibility = 'completa')) then
    raise exception 'La lista de ingreso la exporta el productor general o el productor de campo.' using errcode = '42501';
  end if;
  return query
    select p.full_name, p.doc_type, p.doc_number, ep.role, public._person_doc_state(p, v_day)
    from event_people ep join people p on p.id = ep.person_id
    where ep.event_id = p_event
    order by ep.role, p.full_name;
end $$;

-- El responsable de un documento es quien lo sube, salvo que ya se haya asignado a otra persona.
create or replace function public._requirements_default_owner() returns trigger
language plpgsql as $$
begin
  if new.status = 'done' and new.owner_id is null and new.done_by is not null then
    new.owner_id := new.done_by;
  end if;
  return new;
end $$;
drop trigger if exists event_requirements_default_owner on event_requirements;
create trigger event_requirements_default_owner before update on event_requirements
  for each row execute function public._requirements_default_owner();

-- ---------------------------------------------------------------------------
-- 7 · Permisos
-- ---------------------------------------------------------------------------

grant select on event_brands, emergency_changes to authenticated;
grant all on event_brands, emergency_changes to service_role;

do $$
declare f text;
begin
  foreach f in array array[
    'public._route_items_scope_guard()', 'public._change_requests_scope_guard()', 'public._area_by_name(uuid, text)',
    'public._can_command(uuid, int)', 'public._check_reports_to(uuid, uuid, int, uuid)', 'public._visibility_label(text)',
    'public._forbid_emergency_mutation()', 'public._requirements_default_owner()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.sees_all(uuid)', 'public.can_see_item(uuid, uuid, uuid, boolean, boolean)', 'public.can_see_item_id(uuid)',
    'public.can_see_scoped(uuid, boolean, uuid, uuid)',
    'public.set_member_command(uuid, uuid, text, uuid, text)',
    'public.invite_to_event(uuid, text, text, text, event_role, smallint, text, uuid, text)',
    'public.revoke_invitation(uuid)', 'public.claim_invitations()', 'public.command_chain(uuid)',
    'public.add_event_brand(uuid, text, text, text)', 'public.remove_event_brand(uuid)',
    'public.set_event_modality(uuid, text, text)', 'public.can_upload_brand_file(text)', 'public.can_read_brand_file(text)',
    'public.report_emergency_change(uuid, text, text, text)', 'public.access_list(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists marcas_files_insert on storage.objects;
    create policy marcas_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'evidences' and public.can_upload_brand_file(name));
    drop policy if exists marcas_files_read on storage.objects;
    create policy marcas_files_read on storage.objects for select to authenticated
      using (bucket_id = 'evidences' and public.can_read_brand_file(name));
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table event_brands; exception when duplicate_object then null; end;
    begin alter publication supabase_realtime add table emergency_changes; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===================== 20261212000019_minuto_a_minuto_y_experiencia.sql =====================
-- MANDO · Migración 19 · Minuto a minuto, origen de los cambios, momentos wow y People Experience
-- (decisiones 65 a 69).
--
--   1. Cada cambio de la hoja de ruta lleva su origen: cliente, producción o eventualidad.
--   2. Cada cambio aplicado crea un «nuevo minuto a minuto»: una versión guardada, que no se edita.
--   3. Momento wow y Eventualidad: se capturan de un toque y quedan marcados para el cierre.
--   4. People Experience: los números del evento para explicar el resultado con datos.
--   5. Brief: hasta 10 000 letras, con sinopsis y documento adjunto.
-- Toda tabla nueva tiene seguridad por fila y su prueba en tests/db. La bitácora sigue sin poder editarse.

alter type log_kind add value if not exists 'route_version';
alter type log_kind add value if not exists 'moment_marked';

-- ---------------------------------------------------------------------------
-- 1 · Origen de los cambios y versiones del minuto a minuto
-- ---------------------------------------------------------------------------

alter table change_requests add column if not exists origin text check (origin in ('cliente', 'produccion', 'eventualidad'));

create table if not exists route_versions (
  id                uuid primary key default gen_random_uuid(),
  event_id          uuid not null references events(id) on delete cascade,
  version           int not null check (version >= 2),      -- la 1 es el plan publicado
  origin            text check (origin in ('cliente', 'produccion', 'eventualidad')),
  reason            text,
  change_request_id uuid references change_requests(id),
  snapshot          jsonb not null,                          -- la hoja de ruta tal como quedó
  created_by        uuid references profiles(id),
  created_at        timestamptz not null default now(),
  unique (event_id, version)
);

alter table route_versions enable row level security;
-- La versión guarda la hoja de ruta completa: la lee quien ve todo el evento.
drop policy if exists route_versions_read on route_versions;
create policy route_versions_read on route_versions for select to authenticated using (public.sees_all(event_id));

create or replace function public._origin_label(p_origin text) returns text
language sql immutable as $$
  select case p_origin when 'cliente' then 'pedido del cliente' when 'produccion' then 'producción'
                       when 'eventualidad' then 'eventualidad' else 'sin clasificar' end
$$;

-- Una versión solo cambia en su origen, cuando alguien clasifica el cambio después. Nunca se borra.
create or replace function public._route_versions_guard() returns trigger
language plpgsql as $$
begin
  if tg_op = 'DELETE' or new.snapshot is distinct from old.snapshot or new.version is distinct from old.version
     or new.event_id is distinct from old.event_id or new.created_at is distinct from old.created_at then
    raise exception 'Las versiones del minuto a minuto no se editan ni se borran.' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists route_versions_guard on route_versions;
create trigger route_versions_guard before update or delete on route_versions
  for each row execute function public._route_versions_guard();

-- Al aplicarse un cambio, se guarda cómo quedó la hoja de ruta y se anota en la bitácora.
create or replace function public._change_requests_version() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_version int; v_id uuid;
begin
  if new.applied_at is null or old.applied_at is not null then return new; end if;
  v_version := coalesce((select max(version) from route_versions where event_id = new.event_id), 1) + 1;
  insert into route_versions (event_id, version, origin, reason, change_request_id, snapshot, created_by)
  values (new.event_id, v_version, new.origin, new.reason, new.id,
          (select coalesce(jsonb_agg(jsonb_build_object(
                    'id', i.id, 'title', i.title, 'start', i.current_start, 'end', i.current_end,
                    'area', a.name, 'milestone', i.is_milestone, 'status', i.status)
                    order by i.current_start, i.sort_order), '[]'::jsonb)
           from route_items i left join areas a on a.id = i.area_id
           where i.event_id = new.event_id and i.status <> 'cancelled'),
          auth.uid())
  returning id into v_id;
  perform public._log(new.event_id, 'route_version',
    format('Nuevo minuto a minuto: versión %s. Origen: %s.', v_version, public._origin_label(new.origin)),
    null, 'route_version', v_id, jsonb_build_object('version', v_version, 'origin', new.origin), false, auth.uid());
  return new;
end $$;
drop trigger if exists change_requests_version on change_requests;
create trigger change_requests_version after update of applied_at on change_requests
  for each row execute function public._change_requests_version();

-- Clasificar un cambio: lo hace quien lo pidió, o producción (niveles 1 y 2). Sirve antes y después de aplicarlo.
create or replace function public.set_change_origin(p_request uuid, p_origin text) returns void
language plpgsql security definer set search_path = public as $$
declare v_req change_requests;
begin
  select * into v_req from change_requests where id = p_request for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_team(v_req.event_id);
  if v_req.requested_by <> auth.uid() and public._my_level(v_req.event_id) > 2 then
    raise exception 'El origen lo marca quien pidió el cambio o producción.' using errcode = '42501';
  end if;
  if p_origin is null or p_origin not in ('cliente', 'produccion', 'eventualidad') then
    raise exception 'Elige de dónde viene el cambio: cliente, producción o eventualidad.' using errcode = '22023';
  end if;
  update change_requests set origin = p_origin where id = p_request;
  update route_versions set origin = p_origin where change_request_id = p_request;
end $$;

-- ---------------------------------------------------------------------------
-- 2 · Momento wow y Eventualidad
-- ---------------------------------------------------------------------------

alter table evidences add column if not exists tag text check (tag in ('wow', 'eventualidad'));
create index if not exists evidences_tag_idx on evidences (event_id, tag) where tag is not null;

-- Un toque: foto (o una línea) marcada como momento wow o como eventualidad. El momento wow lo ve el cliente;
-- la eventualidad se queda con el equipo.
create or replace function public.mark_moment(
  p_event uuid, p_tag text, p_note text default null, p_file_path text default null,
  p_sha256 text default null, p_captured_at timestamptz default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
  v_id uuid;
begin
  perform public._require_team(p_event);
  if p_tag is null or p_tag not in ('wow', 'eventualidad') then
    raise exception 'Elige momento wow o eventualidad.' using errcode = '22023';
  end if;
  if p_tag = 'eventualidad' and v_note is null then
    raise exception 'Cuenta en una línea qué pasó.' using errcode = '22023';
  end if;
  if p_tag = 'wow' and v_path is null and v_note is null then
    raise exception 'Toma la foto del momento.' using errcode = '22023';
  end if;
  if length(coalesce(v_note, '')) > 500 then
    raise exception 'La nota es muy larga.' using errcode = '22023';
  end if;

  v_id := public.add_evidence(
    p_event => p_event, p_kind => (case when v_path is null then 'note' else 'photo' end)::evidence_kind,
    p_file_path => v_path, p_note => v_note, p_sha256 => p_sha256, p_captured_at => p_captured_at,
    p_visible => p_tag = 'wow');
  update evidences set tag = p_tag where id = v_id;

  perform public._log(p_event, 'moment_marked',
    format('%s marcó %s%s', public._actor_name(v_me),
           case p_tag when 'wow' then 'un momento wow' else 'una eventualidad' end, coalesce(': ' || v_note, '.')),
    case when p_tag = 'eventualidad' then 2 end, 'evidence', v_id, jsonb_build_object('tag', p_tag), p_tag = 'wow', v_me);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · People Experience: los números del evento
-- ---------------------------------------------------------------------------

-- Solo números, sin nombres. Los lee producción (niveles 1 y 2). `p_tolerance_min`: cuántos minutos de
-- demora todavía cuentan como «a tiempo».
create or replace function public.people_experience(p_event uuid, p_tolerance_min int default 10) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from event_members m where m.event_id = p_event and m.profile_id = auth.uid()
                 and m.role <> 'viewer' and coalesce(m.level, 4) <= 2) then
    raise exception 'El análisis del evento lo ve el productor general o el productor de campo.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'changes', (select coalesce(jsonb_object_agg(o, n), '{}'::jsonb)
                from (select coalesce(origin, 'sin_clasificar') as o, count(*) as n from change_requests
                      where event_id = p_event and applied_at is not null group by 1) t),
    'versions', (select coalesce(max(version), 1) from route_versions where event_id = p_event),
    'emergencies', (select coalesce(jsonb_object_agg(w, n), '{}'::jsonb)
                    from (select time_window as w, count(*) as n from emergency_changes where event_id = p_event group by 1) t),
    'wow', (select count(*) from evidences where event_id = p_event and tag = 'wow'),
    'eventualidades', (select count(*) from evidences where event_id = p_event and tag = 'eventualidad'),
    'items_total', (select count(*) from route_items where event_id = p_event and status <> 'cancelled'),
    'items_done', (select count(*) from route_items where event_id = p_event and status = 'done'),
    'items_started', (select count(*) from route_items where event_id = p_event and status <> 'cancelled' and actual_start is not null),
    'items_on_time', (select count(*) from route_items where event_id = p_event and status <> 'cancelled' and actual_start is not null
                      and actual_start <= planned_start + make_interval(mins => greatest(coalesce(p_tolerance_min, 10), 0))),
    'alerts_total', (select count(*) from alerts where event_id = p_event),
    'alerts_resolved', (select count(*) from alerts where event_id = p_event and status = 'resolved'),
    'mandos', (select count(*) from event_members where event_id = p_event and role <> 'viewer'),
    'field_people', (select count(*) from event_people where event_id = p_event),
    'client_stars', (select round(avg(stars), 1) from event_feedback where event_id = p_event and kind = 'satisfaction'),
    'learnings', (select count(*) from event_feedback where event_id = p_event and kind = 'learnings')
  );
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Brief: 10 000 letras, sinopsis y documento
-- ---------------------------------------------------------------------------

alter table event_briefs drop constraint if exists event_briefs_summary_check;
alter table event_briefs add constraint event_briefs_summary_check check (length(trim(summary)) between 1 and 10000);
alter table event_briefs add column if not exists synopsis text check (synopsis is null or length(synopsis) <= 600);
alter table event_briefs add column if not exists document_path text;
alter table event_briefs add column if not exists document_name text;

drop function if exists public.set_brief(uuid, text, text, text);
create or replace function public.set_brief(
  p_event uuid, p_summary text, p_objective text default null, p_attendees text default null,
  p_synopsis text default null, p_document_path text default null, p_document_name text default null
) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_summary text := nullif(trim(coalesce(p_summary, '')), '');
  v_synopsis text := nullif(trim(coalesce(p_synopsis, '')), '');
  v_path text := nullif(trim(coalesce(p_document_path, '')), '');
  v_version int;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'El brief lo carga el backend.' using errcode = '42501';
  end if;
  if v_summary is null then
    raise exception 'Escribe el brief del evento.' using errcode = '22023';
  end if;
  if length(v_summary) > 10000 then
    raise exception 'El brief pasa de 10 000 letras. Resúmelo.' using errcode = '22023';
  end if;
  if length(coalesce(v_synopsis, '')) > 600 then
    raise exception 'La sinopsis pasa de 600 letras.' using errcode = '22023';
  end if;
  if v_path is not null and v_path not like p_event::text || '/brief/%' then
    raise exception 'El documento no pertenece a este evento.' using errcode = '22023';
  end if;
  insert into event_briefs (event_id, summary, objective, attendees, synopsis, document_path, document_name, updated_by)
  values (p_event, v_summary, nullif(trim(coalesce(p_objective, '')), ''), nullif(trim(coalesce(p_attendees, '')), ''),
          v_synopsis, v_path, case when v_path is not null then nullif(trim(coalesce(p_document_name, '')), '') end, v_me)
  on conflict (event_id) do update
    set version = event_briefs.version + 1, summary = excluded.summary, objective = excluded.objective,
        attendees = excluded.attendees, synopsis = excluded.synopsis,
        -- el documento se conserva si no se adjunta uno nuevo
        document_path = coalesce(excluded.document_path, event_briefs.document_path),
        document_name = case when excluded.document_path is not null then excluded.document_name else event_briefs.document_name end,
        updated_by = v_me, updated_at = now()
  returning version into v_version;
  perform public._log(p_event, 'brief_updated',
    format('%s %s el brief (versión %s).', public._actor_name(v_me),
           case when v_version = 1 then 'cargó' else 'corrigió' end, v_version),
    1, 'brief', p_event, jsonb_build_object('version', v_version, 'document', v_path is not null), false, v_me);
  return v_version;
end $$;

-- El documento del brief lo lee todo el equipo: es lo primero que cada persona tiene que conocer.
create or replace function public.can_read_brief_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) <> 'brief' then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  return public.is_event_team(v_event)
     and exists (select 1 from event_briefs b where b.event_id = v_event and b.document_path = p_name);
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Permisos
-- ---------------------------------------------------------------------------

grant all on route_versions to service_role;

do $$
declare f text;
begin
  foreach f in array array[
    'public._origin_label(text)', 'public._route_versions_guard()', 'public._change_requests_version()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.set_change_origin(uuid, text)',
    'public.mark_moment(uuid, text, text, text, text, timestamptz)',
    'public.people_experience(uuid, int)',
    'public.set_brief(uuid, text, text, text, text, text, text)',
    'public.can_read_brief_file(text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists brief_files_read on storage.objects;
    create policy brief_files_read on storage.objects for select to authenticated
      using (bucket_id = 'evidences' and public.can_read_brief_file(name));
  end if;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table route_versions; exception when duplicate_object then null; end;
  end if;
end $$;


-- ===================== 20261213000020_expediente_fortaleza.sql =====================
-- MANDO · Expediente como fortaleza (decisiones 74 a 77)
--
-- 1 · Tope de los documentos: lo que se pide antes del evento vence, como máximo, 48 horas antes de la hora clave.
-- 2 · Declaración jurada: quien sube un documento declara que es veraz y queda registrado con su hora.
-- 3 · Línea legal: con responsable asignado, solo esa persona sube el documento y solo el backend lo cambia o lo quita.
-- 4 · Presión: MANDO anota en la bitácora cuando a un documento le quedan 15, 7, 3 y 2 días, y cuando vence.
--
-- Es seguro ejecutarla más de una vez.

alter table event_requirements add column if not exists sworn_at timestamptz;      -- cuándo se declaró que el documento es veraz
alter table event_requirements add column if not exists pressure_mark int;         -- último umbral de presión anotado (días); 0 = vencido

-- ---------------------------------------------------------------------------
-- 1 · Tope: 48 horas antes de la hora clave (la plantilla del evento puede traer otro número)
-- ---------------------------------------------------------------------------

create or replace function public._requirement_cap(p_event uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select starts_at - make_interval(hours => coalesce(nullif(template ->> 'tope_documentos_horas', '')::int, 48))
  from events where id = p_event
$$;

create or replace function public._seed_event_requirements(p_event uuid, p_template jsonb, p_key_time timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cap timestamptz := p_key_time - make_interval(hours => coalesce(nullif(p_template ->> 'tope_documentos_horas', '')::int, 48));
begin
  if jsonb_typeof(p_template -> 'documentos') is distinct from 'array' then
    return;
  end if;
  insert into event_requirements (event_id, key, category, title, mandatory, due_at, sort_order)
  select p_event, d.value ->> 'clave',
         coalesce(d.value ->> 'categoria', 'administracion'),
         trim(d.value ->> 'titulo'),
         coalesce((d.value ->> 'no_negociable')::boolean, false),
         case when p_key_time is null then null
              -- lo que se pide antes del evento nunca vence después del tope
              when coalesce((d.value ->> 'plazo_dias')::int, 0) <= 0
                then least(p_key_time + make_interval(days => coalesce((d.value ->> 'plazo_dias')::int, 0)), v_cap)
              else p_key_time + make_interval(days => (d.value ->> 'plazo_dias')::int) end,
         d.ordinality
  from jsonb_array_elements(p_template -> 'documentos') with ordinality d
  where coalesce(trim(d.value ->> 'titulo'), '') <> '' and coalesce(d.value ->> 'clave', '') <> ''
  on conflict do nothing;
end $$;

-- Documentos pendientes de eventos ya creados: los que vencían entre el tope y la hora clave pasan al tope.
update event_requirements r
  set due_at = public._requirement_cap(r.event_id)
  from events e
  where e.id = r.event_id and r.status = 'pending' and e.starts_at is not null and e.status <> 'closed'
    and r.due_at > public._requirement_cap(r.event_id) and r.due_at <= e.starts_at;

-- ---------------------------------------------------------------------------
-- 2 y 3 · Subir con declaración jurada; con responsable asignado, solo esa persona
-- ---------------------------------------------------------------------------

drop function if exists public.complete_requirement(uuid, text, text, text, text);
create or replace function public.complete_requirement(
  p_requirement uuid, p_file_path text default null, p_file_name text default null,
  p_sha256 text default null, p_note text default null, p_sworn boolean default false
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_requirements;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
begin
  select * into v from event_requirements where id = p_requirement for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._my_level(v.event_id);
  if v.owner_id is not null and v.owner_id <> v_me then
    raise exception 'Este documento está a cargo de %. Solo esa persona lo sube; el backend puede cambiar al responsable.',
      public._actor_name(v.owner_id) using errcode = '42501';
  end if;
  if v_path is null and v_note is null then
    raise exception 'Sube el archivo o escribe el dato.' using errcode = '22023';
  end if;
  if v_path is not null and v_path not like v.event_id::text || '/expediente/%' then
    raise exception 'El archivo no pertenece al expediente de este evento.' using errcode = '22023';
  end if;
  if not coalesce(p_sworn, false) then
    raise exception 'Falta tu declaración jurada: confirma que el documento es veraz y está verificado.' using errcode = '22023';
  end if;

  update event_requirements
    set status = 'done', file_path = coalesce(v_path, file_path), file_name = case when v_path is null then file_name else nullif(trim(p_file_name), '') end,
        sha256 = case when v_path is null then sha256 else p_sha256 end, note = coalesce(v_note, note),
        done_by = v_me, done_at = now(), sworn_at = now()
    where id = v.id;

  perform public._log(v.event_id, 'requirement_updated',
    format('%s subió «%s» al expediente y lo visó bajo declaración jurada.', public._actor_name(v_me), v.title),
    1, 'requirement', v.id, jsonb_build_object('status', 'done', 'sha256', p_sha256, 'sworn', true), false, v_me);
  perform public._resolve_requirement_alerts(v, 'El documento ya está en el expediente.');
end $$;

-- Responsable y plazo. Niveles 1 y 2 asignan; una vez asignado, solo el backend lo cambia o lo quita.
create or replace function public.plan_requirement(p_requirement uuid, p_owner uuid, p_due_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v event_requirements;
  e events;
  v_cap timestamptz;
begin
  select * into v from event_requirements where id = p_requirement for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  if public._my_level(v.event_id) > 2 then
    raise exception 'Esto lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  if p_owner is not null and not exists (
    select 1 from event_members where event_id = v.event_id and profile_id = p_owner and role <> 'viewer') then
    raise exception 'Esa persona no es del equipo de este evento.' using errcode = '22023';
  end if;
  if v.owner_id is not distinct from p_owner and v.due_at is not distinct from p_due_at then
    return;
  end if;
  -- La línea legal no se quiebra: el responsable ya asignado solo lo cambia el backend.
  if v.owner_id is not null and v.owner_id is distinct from p_owner and not public.is_event_backend(v.event_id) then
    raise exception 'Este documento ya tiene responsable (%). Solo el backend puede cambiarlo o quitarlo.',
      public._actor_name(v.owner_id) using errcode = '42501';
  end if;
  -- Tope: lo que se pide antes del evento vence, como máximo, 48 horas antes.
  select * into e from events where id = v.event_id;
  v_cap := public._requirement_cap(v.event_id);
  -- Si se eligió el mismo día del tope, vale la hora del tope.
  if p_due_at is not null and v_cap is not null and p_due_at > v_cap
     and (p_due_at at time zone e.timezone)::date = (v_cap at time zone e.timezone)::date then
    p_due_at := v_cap;
  end if;
  if p_due_at is not null and v_cap is not null and p_due_at is distinct from v.due_at
     and p_due_at > v_cap and (v.due_at is null or v.due_at <= e.starts_at) then
    raise exception 'El plazo tope de los documentos es 48 horas antes del evento: hasta el %.',
      to_char(v_cap at time zone e.timezone, 'DD/MM HH24:MI') using errcode = '22023';
  end if;

  update event_requirements
    set owner_id = p_owner, due_at = p_due_at,
        pressure_mark = case when p_due_at is distinct from v.due_at then null else pressure_mark end
    where id = v.id;
  perform public._log(v.event_id, 'requirement_updated',
    case when v.owner_id is not null and v.owner_id is distinct from p_owner
      then format('%s cambió al responsable de «%s»: era %s y ahora es %s.', public._actor_name(v_me), v.title,
                  public._actor_name(v.owner_id), case when p_owner is null then 'quien lo suba' else public._actor_name(p_owner) end)
      else format('%s dejó «%s» a cargo de %s%s.', public._actor_name(v_me), v.title,
                  case when p_owner is null then 'quien lo suba' else public._actor_name(p_owner) end,
                  case when p_due_at is null then '' else format(', con plazo hasta el %s', to_char(p_due_at at time zone e.timezone, 'DD/MM')) end)
    end,
    1, 'requirement', v.id, jsonb_build_object('owner', p_owner, 'previous_owner', v.owner_id, 'due_at', p_due_at), false, v_me);
end $$;

create or replace function public.add_requirement(
  p_event uuid, p_title text, p_category text, p_due_at timestamptz default null, p_mandatory boolean default false
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_id uuid;
  e events;
  v_cap timestamptz;
begin
  if public._my_level(p_event) > 2 then
    raise exception 'Esto lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  if coalesce(trim(p_title), '') = '' then
    raise exception 'Escribe el nombre del documento.' using errcode = '22023';
  end if;
  select * into e from events where id = p_event;
  v_cap := public._requirement_cap(p_event);
  if p_due_at is not null and v_cap is not null and p_due_at > v_cap
     and (p_due_at at time zone e.timezone)::date = (v_cap at time zone e.timezone)::date then
    p_due_at := v_cap;
  end if;
  if p_due_at is not null and v_cap is not null and p_due_at > v_cap and p_due_at <= coalesce(e.ends_at, e.starts_at) then
    raise exception 'El plazo tope de los documentos es 48 horas antes del evento: hasta el %.',
      to_char(v_cap at time zone e.timezone, 'DD/MM HH24:MI') using errcode = '22023';
  end if;
  insert into event_requirements (event_id, category, title, mandatory, due_at, sort_order)
  values (p_event, coalesce(nullif(p_category, ''), 'administracion'), trim(p_title), coalesce(p_mandatory, false),
          coalesce(p_due_at, v_cap), -- sin fecha, vale el tope
          coalesce((select max(sort_order) from event_requirements where event_id = p_event), 0) + 1)
  returning id into v_id;
  perform public._log(p_event, 'requirement_updated',
    format('%s agregó «%s» al expediente.', public._actor_name(v_me), trim(p_title)),
    1, 'requirement', v_id, '{}'::jsonb, false, v_me);
  return v_id;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Presión en la bitácora: 15, 7, 3 y 2 días, y al vencer. Una sola anotación por umbral.
-- ---------------------------------------------------------------------------

create or replace function public._log_requirement_pressure(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  e events;
  v_now timestamptz := now();
  v_steps int[];
  v_left numeric;
  v_mark int;
  v_count int := 0;
  r event_requirements;
begin
  select * into e from events where id = p_event;
  if not found or e.status = 'closed' then
    return 0;
  end if;
  select coalesce(array_agg(x::int order by x::int desc), array[15, 7, 3, 2]) into v_steps
    from jsonb_array_elements_text(case when jsonb_typeof(e.template -> 'presion_dias') = 'array' then e.template -> 'presion_dias' else '[]'::jsonb end) x;
  if v_steps is null or cardinality(v_steps) = 0 then
    v_steps := array[15, 7, 3, 2];
  end if;

  for r in select * from event_requirements where event_id = p_event and status = 'pending' and due_at is not null for update loop
    v_left := extract(epoch from (r.due_at - v_now)) / 86400;
    if v_left < 0 then
      v_mark := 0;
    else
      select min(s) into v_mark from unnest(v_steps) s where v_left <= s;
    end if;
    if v_mark is null or (r.pressure_mark is not null and r.pressure_mark <= v_mark) then
      continue;
    end if;
    update event_requirements set pressure_mark = v_mark where id = r.id;
    perform public._log(p_event, 'requirement_updated',
      format('Presión: %s%s%s',
        case when v_mark = 0 then format('«%s» pasó su plazo del %s y sigue sin subirse.', r.title, to_char(r.due_at at time zone e.timezone, 'DD/MM'))
             when ceil(v_left) <= 1 then format('a «%s» le queda menos de 1 día de plazo.', r.title)
             else format('a «%s» le quedan %s días de plazo.', r.title, ceil(v_left)::int) end,
        case when r.mandatory then ' Es no negociable.' else '' end,
        case when r.owner_id is null then ' Aún no tiene responsable.' else format(' Responsable: %s.', public._actor_name(r.owner_id)) end),
      case when v_mark = 0 then 3 else 2 end, 'requirement', r.id,
      jsonb_build_object('pressure', v_mark, 'due_at', r.due_at), false, null);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

create or replace function public.evaluate_clock_rules(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
begin
  perform public._require_team(p_event);
  perform public._log_requirement_pressure(p_event);
  return public._evaluate_clock_rules(p_event) + public._evaluate_requirement_rules(p_event);
end $$;

create or replace function public.run_clock_rules_all() returns int
language plpgsql security definer set search_path = public as $$
declare e record; v_total int := 0;
begin
  for e in
    select id,
           (starts_at is not null and starts_at - interval '1 day' <= now()
            and coalesce(ends_at, starts_at) + interval '1 day' >= now()) as near
    from events
    where status in ('planned', 'live')
  loop
    if e.near then
      v_total := v_total + public._evaluate_clock_rules(e.id);
    end if;
    perform public._log_requirement_pressure(e.id);
    v_total := v_total + public._evaluate_requirement_rules(e.id);
  end loop;
  return v_total;
end $$;

-- ---------------------------------------------------------------------------
-- Permisos
-- ---------------------------------------------------------------------------

do $$
declare f text;
begin
  foreach f in array array[
    'public._requirement_cap(uuid)', 'public._log_requirement_pressure(uuid)',
    'public._seed_event_requirements(uuid, jsonb, timestamptz)', 'public.run_clock_rules_all()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.complete_requirement(uuid, text, text, text, text, boolean)',
    'public.plan_requirement(uuid, uuid, timestamptz)',
    'public.add_requirement(uuid, text, text, timestamptz, boolean)',
    'public.evaluate_clock_rules(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Último minuto (decisión 80): lo que llega a última hora queda en la bitácora, con su comprobante
-- ---------------------------------------------------------------------------

alter table evidences drop constraint if exists evidences_tag_check;
alter table evidences add constraint evidences_tag_check check (tag in ('wow', 'eventualidad', 'ultimo_minuto'));

-- `p_kind` es la clave del tipo (config/ultimo-minuto.json) y `p_label` su nombre para la bitácora.
create or replace function public.last_minute(
  p_event uuid, p_kind text, p_label text, p_note text, p_file_path text default null,
  p_sha256 text default null, p_captured_at timestamptz default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_path text := nullif(trim(coalesce(p_file_path, '')), '');
  v_label text := nullif(trim(coalesce(p_label, '')), '');
  v_id uuid;
begin
  perform public._require_team(p_event);
  if p_kind is null or p_kind !~ '^[a-z][a-z0-9-]{1,30}$' or v_label is null or length(v_label) > 60 then
    raise exception 'Elige qué quieres ingresar de último minuto.' using errcode = '22023';
  end if;
  if v_note is null then
    raise exception 'Cuenta en una línea qué llegó de último minuto.' using errcode = '22023';
  end if;
  if length(v_note) > 500 then
    raise exception 'La nota es muy larga.' using errcode = '22023';
  end if;

  v_id := public.add_evidence(
    p_event => p_event,
    p_kind => (case when v_path is null then 'note' when v_path ~* '\.(jpe?g|png|webp|heic|heif|gif)$' then 'photo' else 'document' end)::evidence_kind,
    p_file_path => v_path, p_note => format('%s: %s', v_label, v_note), p_sha256 => p_sha256, p_captured_at => p_captured_at,
    p_visible => false);
  update evidences set tag = 'ultimo_minuto' where id = v_id;

  perform public._log(p_event, 'moment_marked',
    format('Último minuto · %s: %s (%s%s)', v_label, v_note, public._actor_name(v_me),
           case when v_path is null then '' else ', con comprobante' end),
    2, 'evidence', v_id, jsonb_build_object('tag', 'ultimo_minuto', 'kind', p_kind, 'with_file', v_path is not null), false, v_me);
  return v_id;
end $$;

revoke execute on function public.last_minute(uuid, text, text, text, text, text, timestamptz) from public, anon;
grant execute on function public.last_minute(uuid, text, text, text, text, text, timestamptz) to authenticated, service_role;


-- ===================== 20261214000021_tipos_personalizados.sql =====================
-- MANDO · Migración 21 · Tipos de evento personalizados guardados (decisión 84).
--
-- El productor general arma un evento personalizado (nombre + componentes de config/personalizado.json)
-- y lo guarda para reusarlo. Se guarda en su organización: lo ven y lo usan solo los administradores
-- de esa organización (quienes crean eventos). Se escribe solo con las funciones de abajo.

create table if not exists custom_event_types (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  name            text not null check (length(trim(name)) between 3 and 60),
  modules         text[] not null check (cardinality(modules) between 1 and 60),
  created_by      uuid references profiles(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create unique index if not exists custom_event_types_name_idx on custom_event_types (organization_id, lower(name));

alter table custom_event_types enable row level security;
drop policy if exists custom_event_types_read on custom_event_types;
create policy custom_event_types_read on custom_event_types for select to authenticated
  using (public.is_org_admin(organization_id));

-- Guarda (o actualiza, si ya hay uno con el mismo nombre) un tipo personalizado.
create or replace function public.save_custom_event_type(p_org uuid, p_name text, p_modules text[]) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_name text := nullif(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
  v_modules text[];
  v_id uuid;
begin
  if v_me is null or not public.is_org_admin(p_org) then
    raise exception 'Solo el productor general guarda tipos de evento.' using errcode = '42501';
  end if;
  if v_name is null or length(v_name) < 3 or length(v_name) > 60 then
    raise exception 'Ponle un nombre de 3 a 60 letras a tu tipo de evento.' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct m order by m), '{}') into v_modules
  from unnest(coalesce(p_modules, '{}')) m
  where m ~ '^[a-z0-9-]{1,40}$';
  if cardinality(v_modules) = 0 or cardinality(v_modules) > 60 then
    raise exception 'Marca al menos un componente.' using errcode = '22023';
  end if;

  select id into v_id from custom_event_types where organization_id = p_org and lower(name) = lower(v_name);
  if v_id is null then
    insert into custom_event_types (organization_id, name, modules, created_by)
    values (p_org, v_name, v_modules, v_me) returning id into v_id;
  else
    update custom_event_types set name = v_name, modules = v_modules, updated_at = now() where id = v_id;
  end if;
  return v_id;
end $$;

-- Borra un tipo guardado. Los eventos ya creados con él no cambian: llevan su propia copia.
create or replace function public.delete_custom_event_type(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from custom_event_types where id = p_id;
  if v_org is null or not public.is_org_admin(v_org) then
    raise exception 'Solo el productor general borra tipos de evento.' using errcode = '42501';
  end if;
  delete from custom_event_types where id = p_id;
end $$;

grant select on custom_event_types to authenticated;
grant all on custom_event_types to service_role;
revoke execute on function public.save_custom_event_type(uuid, text, text[]) from public, anon;
revoke execute on function public.delete_custom_event_type(uuid) from public, anon;
grant execute on function public.save_custom_event_type(uuid, text, text[]) to authenticated, service_role;
grant execute on function public.delete_custom_event_type(uuid) to authenticated, service_role;


-- ===================== 20261215000022_brief_con_ia.sql =====================
-- MANDO · Brief procesado por la IA (decisión 89).
--
-- 1. Documentos complementarios del brief: noticias, notas policiales, directivas municipales…
--    El backend los sube a <evento>/brief/ y la IA los lee al procesar. El equipo los puede abrir.
-- 2. Recomendaciones de la IA («posibles puntos ciegos»): cuando el backend pulsa «Continuar»,
--    la bitácora guarda que las leyó y las dejó pasar, con la lista completa.
--
-- Nada se edita ni se borra: los documentos se suman y las recomendaciones quedan en la bitácora.

alter type log_kind add value if not exists 'brief_recommendations_accepted';

-- ---------------------------------------------------------------------------
-- 1 · Documentos complementarios
-- ---------------------------------------------------------------------------

create table if not exists brief_documents (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references events(id) on delete cascade,
  path        text not null unique,
  name        text not null check (length(trim(name)) between 1 and 200),
  uploaded_by uuid references profiles(id),
  created_at  timestamptz not null default now()
);
create index if not exists brief_documents_event_idx on brief_documents (event_id, created_at);

alter table brief_documents enable row level security;
-- Los lee el equipo del evento, igual que el brief. El cliente no.
drop policy if exists brief_documents_read on brief_documents;
create policy brief_documents_read on brief_documents for select to authenticated using (public.is_event_team(event_id));
-- Sin políticas de escritura: entran por add_brief_document.

grant select on brief_documents to authenticated;
grant all on brief_documents to service_role;

create or replace function public.add_brief_document(p_event uuid, p_path text, p_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_path text := nullif(trim(coalesce(p_path, '')), '');
  v_name text := left(nullif(trim(coalesce(p_name, '')), ''), 200);
  v_id uuid;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'Los documentos del brief los sube el backend.' using errcode = '42501';
  end if;
  if v_path is null or v_path not like p_event::text || '/brief/%' then
    raise exception 'El documento no pertenece a este evento.' using errcode = '22023';
  end if;
  if v_name is null then
    raise exception 'El documento necesita un nombre.' using errcode = '22023';
  end if;
  if (select count(*) from brief_documents where event_id = p_event) >= 20 then
    raise exception 'El brief ya tiene 20 documentos complementarios.' using errcode = '22023';
  end if;
  insert into brief_documents (event_id, path, name, uploaded_by)
  values (p_event, v_path, v_name, v_me)
  on conflict (path) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from brief_documents where path = v_path and event_id = p_event;
    return v_id;
  end if;
  perform public._log(p_event, 'brief_updated',
    format('%s sumó un documento complementario al brief: %s.', public._actor_name(v_me), v_name),
    1, 'brief_document', v_id, jsonb_build_object('name', v_name), false, v_me);
  return v_id;
end $$;

-- El archivo del brief lo lee el equipo: el documento principal o uno complementario.
create or replace function public.can_read_brief_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid;
begin
  if split_part(p_name, '/', 1) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     or split_part(p_name, '/', 2) <> 'brief' then
    return false;
  end if;
  v_event := split_part(p_name, '/', 1)::uuid;
  return public.is_event_team(v_event)
     and (exists (select 1 from event_briefs b where b.event_id = v_event and b.document_path = p_name)
          or exists (select 1 from brief_documents d where d.event_id = v_event and d.path = p_name));
end $$;

-- ---------------------------------------------------------------------------
-- 2 · Recomendaciones de la IA leídas y aceptadas
-- ---------------------------------------------------------------------------

-- p_items: [{ "titulo": "...", "nivel": "alto|medio|bajo" }, ...] tal como la pantalla las mostró.
create or replace function public.accept_brief_recommendations(p_event uuid, p_items jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_count int;
  v_version int;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'Las recomendaciones del brief las acepta el backend.' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Faltan las recomendaciones.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count > 40 or length(p_items::text) > 20000 then
    raise exception 'Son demasiadas recomendaciones para guardar.' using errcode = '22023';
  end if;
  select version into v_version from event_briefs where event_id = p_event;
  return public._log(p_event, 'brief_recommendations_accepted',
    format('%s leyó %s recomendaciones de la IA sobre el brief y decidió continuar.', public._actor_name(v_me), v_count),
    1, 'brief', p_event, jsonb_build_object('version', v_version, 'items', p_items), false, v_me);
end $$;

revoke execute on function public.add_brief_document(uuid, text, text) from public, anon;
revoke execute on function public.accept_brief_recommendations(uuid, jsonb) from public, anon;
grant execute on function public.add_brief_document(uuid, text, text) to authenticated, service_role;
grant execute on function public.accept_brief_recommendations(uuid, jsonb) to authenticated, service_role;


-- ===================== 20261216000023_red_flag_con_documento.sql =====================
-- MANDO · Red flag de documento: se reconoce con un plazo y se resuelve adjuntando (decisión 93).
--
-- 1. «Reconocer» pide cuánto tiempo necesita la persona: queda en la bitácora a qué hora se comprometió.
-- 2. Una alerta de documento no se «marca resuelta» con una palabra: se resuelve solo cuando el documento
--    entra al expediente bajo declaración jurada (complete_requirement ya la cierra sola).
-- 3. La IA de MANDO revisa el documento adjuntado y da el pase. Si está vencido, no corresponde o no se lee, la bitácora lo dice
--    y el documento vuelve a pendiente: la red flag se vuelve a encender.
--
-- Nada se borra: la bitácora guarda el compromiso, el documento y la revisión.

-- ---------------------------------------------------------------------------
-- 1 · Reconocer con plazo
-- ---------------------------------------------------------------------------

create or replace function public.ack_alert_with_time(p_alert uuid, p_minutes int) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  a alerts;
  e events;
  v_eta timestamptz;
  v_again boolean;
begin
  select * into a from alerts where id = p_alert for update;
  if not found then raise exception 'La alerta no existe.'; end if;
  perform public._require_team(a.event_id);
  if a.status = 'resolved' then raise exception 'La alerta ya está resuelta.'; end if;
  if p_minutes is null or p_minutes < 15 or p_minutes > 1440 then
    raise exception 'Elige entre 15 minutos y 24 horas.' using errcode = '22023';
  end if;
  select * into e from events where id = a.event_id;
  v_eta := now() + make_interval(mins => p_minutes);
  v_again := a.status = 'acknowledged';
  update alerts set status = 'acknowledged' where id = p_alert;
  perform public._log(a.event_id, 'alert_acknowledged',
    format('%s %s: %s. Se compromete a resolverlo antes de las %s (%s).',
      public._actor_name(auth.uid()),
      case when v_again then 'pide más tiempo' else 'reconoce el pendiente' end,
      a.title,
      to_char(v_eta at time zone e.timezone, 'HH24:MI'),
      case when p_minutes < 60 then format('%s min', p_minutes)
           when p_minutes % 60 = 0 then format('%s h', p_minutes / 60)
           else format('%s h %s min', p_minutes / 60, p_minutes % 60) end),
    a.level, 'alert', p_alert, jsonb_build_object('eta', v_eta, 'minutes', p_minutes, 'extension', v_again),
    a.visible_to_viewer, auth.uid());
  return v_eta;
end $$;

-- ---------------------------------------------------------------------------
-- 2 · Las alertas de documento se resuelven con el documento
-- ---------------------------------------------------------------------------

create or replace function public.resolve_alert(p_alert uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare a alerts;
begin
  select * into a from alerts where id = p_alert for update;
  if not found then raise exception 'La alerta no existe.'; end if;
  perform public._require_team(a.event_id);
  if a.status = 'resolved' then raise exception 'La alerta ya está resuelta.'; end if;
  if a.entity_type = 'requirement' then
    raise exception 'Esta alerta se resuelve adjuntando el documento al expediente.' using errcode = '22023';
  end if;
  update alerts set status = 'resolved', resolved_by = auth.uid(), resolved_at = now() where id = p_alert;
  perform public._log(a.event_id, 'alert_resolved',
    format('Resuelta: %s%s', a.title, coalesce('. ' || nullif(trim(p_note), ''), '')),
    a.level, 'alert', p_alert, '{}'::jsonb, a.visible_to_viewer, auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Revisión de la IA sobre el documento adjuntado
-- ---------------------------------------------------------------------------

create or replace function public.record_document_review(
  p_requirement uuid, p_verdict text, p_summary text, p_expires_on date default null
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v event_requirements;
  v_summary text := left(nullif(trim(coalesce(p_summary, '')), ''), 400);
  v_reject boolean;
  v_label text;
begin
  select * into v from event_requirements where id = p_requirement for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_team(v.event_id);
  if p_verdict not in ('vigente', 'sin_fecha', 'vencido', 'no_corresponde', 'ilegible') then
    raise exception 'Resultado de revisión desconocido.' using errcode = '22023';
  end if;
  if v.status <> 'done' or v.file_path is null then
    raise exception 'Primero adjunta el documento.' using errcode = '22023';
  end if;
  -- Solo se revisa lo que se acaba de subir: no sirve para reabrir documentos viejos de otros.
  if v.done_at < now() - interval '30 minutes' then
    raise exception 'La revisión se hace al adjuntar el documento.' using errcode = '22023';
  end if;

  v_reject := p_verdict in ('vencido', 'no_corresponde', 'ilegible');
  v_label := case p_verdict
    when 'vigente' then 'pase concedido, vigente' || coalesce(format(' hasta el %s', to_char(p_expires_on, 'DD/MM/YYYY')), '')
    when 'sin_fecha' then 'pase concedido, no muestra fecha de vencimiento'
    when 'vencido' then 'VENCIDO' || coalesce(format(' desde el %s', to_char(p_expires_on, 'DD/MM/YYYY')), '')
    when 'no_corresponde' then 'NO CORRESPONDE a lo que se pide'
    else 'NO SE LEE BIEN, hay que volver a tomar la foto' end;

  perform public._log(v.event_id, 'requirement_updated',
    format('Revisión de la IA de MANDO sobre «%s»: %s.%s%s', v.title, v_label,
      coalesce(' ' || v_summary, ''),
      case when v_reject then ' El documento vuelve a pendiente.' else '' end),
    case when v_reject then 3 else 1 end, 'requirement', v.id,
    jsonb_build_object('ai_review', p_verdict, 'expires_on', p_expires_on, 'file', v.file_name), false, auth.uid());

  if v_reject then
    update event_requirements
      set status = 'pending', done_by = null, done_at = null, sworn_at = null,
          note = left(format('Rechazado por la IA: %s', v_label), 500)
      where id = v.id;
    perform public._evaluate_requirement_rules(v.event_id);
  end if;
  return p_verdict;
end $$;

revoke execute on function public.ack_alert_with_time(uuid, int) from public, anon;
revoke execute on function public.record_document_review(uuid, text, text, date) from public, anon;
grant execute on function public.ack_alert_with_time(uuid, int) to authenticated;
grant execute on function public.record_document_review(uuid, text, text, date) to authenticated;

-- ---------------------------------------------------------------------------
-- 4 · Modo diseño: el backend pausa candados y alertas automáticas para recorrer el evento
-- ---------------------------------------------------------------------------
-- Mientras se diseña y se prueba, el productor general necesita avanzar con casillas en blanco: ver el timeline,
-- marcar inicios y seguir opinando. Con el modo diseño encendido no se encienden alertas automáticas (red flags,
-- vencidos, retrasos) y la planificación no bloquea. Se apaga con «Listo, activa» y todo vuelve a vigilar.
-- Encender y apagar queda en la bitácora.

alter table events add column if not exists design_mode boolean not null default false;

create or replace function public._raise_alert(
  p_event uuid, p_level int, p_rule text, p_title text, p_detail text,
  p_entity_type text, p_entity_id uuid, p_actor uuid
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_existing alerts;
  v_id uuid;
  v_visible boolean := public._level_visible(p_event, p_level);
begin
  -- Modo diseño: las reglas automáticas no encienden alertas. Las que reporta una persona, sí.
  if p_rule is not null and coalesce((select design_mode from events where id = p_event), false) then
    return null;
  end if;
  if p_rule is not null and p_entity_id is not null then
    select * into v_existing from alerts
    where event_id = p_event and rule_key = p_rule and entity_id = p_entity_id and status <> 'resolved'
    order by raised_at desc limit 1
    for update;
    if found then
      if p_level > v_existing.level then
        update alerts
          set level = p_level, title = p_title, detail = p_detail,
              visible_to_viewer = v_existing.visible_to_viewer or v_visible
          where id = v_existing.id;
        perform public._log(p_event, 'alert_raised',
          format('Alerta sube a %s: %s', public._level_name(p_event, p_level), p_title),
          p_level, 'alert', v_existing.id,
          jsonb_build_object('rule', p_rule, 'from_level', v_existing.level, 'to_level', p_level),
          v_existing.visible_to_viewer or v_visible, p_actor);
      end if;
      return v_existing.id;
    end if;
  end if;

  insert into alerts (event_id, level, rule_key, title, detail, entity_type, entity_id, visible_to_viewer, raised_by)
  values (p_event, p_level, p_rule, p_title, p_detail, p_entity_type, p_entity_id, v_visible, p_actor)
  returning id into v_id;

  perform public._log(p_event, 'alert_raised',
    format('%s: %s', public._level_name(p_event, p_level), p_title),
    p_level, 'alert', v_id, jsonb_build_object('rule', p_rule), v_visible, p_actor);
  return v_id;
end $$;
revoke execute on function public._raise_alert(uuid, int, text, text, text, text, uuid, uuid) from public, anon, authenticated;

-- La planificación no bloquea el inicio de las piezas clave mientras el evento está en modo diseño.
create or replace function public._planning_missing(p_event uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when coalesce((select design_mode from events where id = p_event), false) then null
    when (select planning_gate from events where id = p_event) then (
      select string_agg((case e ->> 'key' when 'legal' then 'Legal' when 'personal' then 'Personal' when 'tecnico' then 'Técnico' when 'presupuesto' then 'Presupuesto' else 'Aprobaciones' end) || ': ' || (select string_agg(m, ', ') from jsonb_array_elements_text(e -> 'missing') m), '; ')
      from jsonb_array_elements(public._planning_status(p_event)) e where not (e ->> 'ready')::boolean)
    else public._approvals_missing(p_event) end
$$;

create or replace function public.planning_status(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare e events;
begin
  if not public.is_event_member(p_event) then
    raise exception 'No tienes permiso para ver este evento.' using errcode = '42501';
  end if;
  select * into e from events where id = p_event;
  return jsonb_build_object('gate', e.planning_gate and not e.design_mode, 'design_mode', e.design_mode,
    'elements', public._planning_status(p_event));
end $$;

create or replace function public.set_design_mode(p_event uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare e events;
begin
  if not public.is_event_backend(p_event) then
    raise exception 'El modo diseño lo enciende y lo apaga el backend.' using errcode = '42501';
  end if;
  select * into e from events where id = p_event for update;
  if e.design_mode = coalesce(p_on, false) then
    return;
  end if;
  update events set design_mode = coalesce(p_on, false) where id = p_event;
  perform public._log(p_event, 'note',
    case when p_on
      then format('%s encendió el modo diseño: alertas automáticas en pausa y planificación sin candado.', public._actor_name(auth.uid()))
      else format('%s apagó el modo diseño: «Listo, activa». MANDO vuelve a vigilar plazos y documentos.', public._actor_name(auth.uid())) end,
    1, 'event', p_event, jsonb_build_object('design_mode', coalesce(p_on, false)), false, auth.uid());
  -- Al activar, se revisa de inmediato lo que esté vencido.
  if not p_on then
    perform public._evaluate_clock_rules(p_event);
    perform public._evaluate_requirement_rules(p_event);
  end if;
end $$;
revoke execute on function public.set_design_mode(uuid, boolean) from public, anon;
grant execute on function public.set_design_mode(uuid, boolean) to authenticated;


-- ===================== 20261217000024_alertas_con_evidencia.sql =====================
-- MANDO · Alertas por audio y levantadas solo con evidencia (decisión 94).
--
-- 1. Una alerta se levanta (resuelve) solo si tiene una evidencia adjunta: por ejemplo, la captura del WhatsApp
--    del cliente que dice «avanza nomás, regularizo después». Sin evidencia, no pasa.
-- 2. Quien la levanta responde por lo que informa: la bitácora lo dice con su nombre (palabra de honor).
-- 3. Las alertas de documento siguen resolviéndose adjuntando el documento al expediente (decisión 93).
--
-- Nada se borra: la evidencia queda en el cubo privado con su huella y la bitácora guarda quién la subió.

create or replace function public.resolve_alert(p_alert uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  a alerts;
  v_evidence uuid;
begin
  select * into a from alerts where id = p_alert for update;
  if not found then raise exception 'La alerta no existe.'; end if;
  perform public._require_team(a.event_id);
  if a.status = 'resolved' then raise exception 'La alerta ya está resuelta.'; end if;
  if a.entity_type = 'requirement' then
    raise exception 'Esta alerta se resuelve adjuntando el documento al expediente.' using errcode = '22023';
  end if;
  select id into v_evidence from evidences
    where alert_id = p_alert and file_path is not null
    order by received_at desc limit 1;
  if v_evidence is null then
    raise exception 'Para levantar la alerta adjunta una evidencia, por ejemplo la captura del mensaje del cliente.' using errcode = '22023';
  end if;
  update alerts set status = 'resolved', resolved_by = auth.uid(), resolved_at = now() where id = p_alert;
  perform public._log(a.event_id, 'alert_resolved',
    format('Levantada con evidencia: %s%s. %s responde por lo que informa.',
      a.title, coalesce('. ' || nullif(trim(p_note), ''), ''), public._actor_name(auth.uid())),
    a.level, 'alert', p_alert, jsonb_build_object('evidence', v_evidence, 'honor', true), a.visible_to_viewer, auth.uid());
end $$;


-- ===================== 20261218000025_mando_de_marca.sql =====================
-- MANDO · Mando de marca y pedidos especiales (decisión 95).
--
-- 1. Cada organización que usa MANDO firma su propio mando: «MANDO Momentum», «MANDO Circus».
--    Guarda el nombre que acompaña a MANDO, de qué grupo viene (McCann Erickson) y su logo.
-- 2. Cada mando tiene sus pedidos especiales: lo que esa agencia quiere distinto (por ejemplo, priorizar
--    ciertas palabras). Se registran, se cotizan y se activan; los que se cobran quedan marcados.
--
-- El logo va al cubo privado en org/<organización>/logo/<archivo>. Solo lo sube quien administra la
-- organización, y lo ve quien ve la organización.

alter table organizations add column if not exists brand_name  text;
alter table organizations add column if not exists parent_name text;
alter table organizations add column if not exists logo_path   text;

do $$
begin
  alter table organizations add constraint organizations_brand_name_len check (brand_name is null or length(brand_name) between 1 and 40);
exception when duplicate_object then null;
end $$;
do $$
begin
  alter table organizations add constraint organizations_parent_name_len check (parent_name is null or length(parent_name) between 1 and 80);
exception when duplicate_object then null;
end $$;

-- ---------------------------------------------------------------------------
-- 1 · La marca del mando
-- ---------------------------------------------------------------------------

create or replace function public.org_logo_path_ok(p_org uuid, p_name text) returns boolean
language sql immutable as $$
  select split_part(p_name, '/', 1) = 'org'
     and split_part(p_name, '/', 2) = p_org::text
     and split_part(p_name, '/', 3) = 'logo'
     and p_name ~* '\.(png|jpe?g|webp)$'
$$;

create or replace function public.set_org_brand(p_org uuid, p_brand_name text, p_parent_name text default null,
                                                p_logo_path text default null, p_clear_logo boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_brand text := nullif(regexp_replace(trim(coalesce(p_brand_name, '')), '\s+', ' ', 'g'), '');
  v_parent text := nullif(regexp_replace(trim(coalesce(p_parent_name, '')), '\s+', ' ', 'g'), '');
begin
  if not public.is_org_admin(p_org) then
    raise exception 'La marca del mando la cambia quien administra la organización.' using errcode = '42501';
  end if;
  if v_brand is not null and length(v_brand) > 40 then
    raise exception 'El nombre que acompaña a MANDO es muy largo (máximo 40 letras).' using errcode = '22023';
  end if;
  if v_parent is not null and length(v_parent) > 80 then
    raise exception 'El nombre del grupo es muy largo.' using errcode = '22023';
  end if;
  if p_logo_path is not null and not public.org_logo_path_ok(p_org, p_logo_path) then
    raise exception 'El logo tiene que ser PNG, JPG o WebP.' using errcode = '22023';
  end if;
  update organizations
     set brand_name = v_brand,
         parent_name = v_parent,
         logo_path = case when p_clear_logo then null else coalesce(p_logo_path, logo_path) end
   where id = p_org;
end $$;

create or replace function public.can_upload_org_logo(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_org text := split_part(p_name, '/', 2);
begin
  if split_part(p_name, '/', 1) <> 'org'
     or v_org !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.org_logo_path_ok(v_org::uuid, p_name) and public.is_org_admin(v_org::uuid);
end $$;

create or replace function public.can_read_org_logo(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_org text := split_part(p_name, '/', 2);
begin
  if split_part(p_name, '/', 1) <> 'org' or split_part(p_name, '/', 3) <> 'logo'
     or v_org !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.can_see_org(v_org::uuid);
end $$;

-- ---------------------------------------------------------------------------
-- 2 · Pedidos especiales de cada mando
-- ---------------------------------------------------------------------------

create table if not exists organization_requests (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  title           text not null check (length(title) between 3 and 160),
  detail          text check (detail is null or length(detail) <= 2000),
  status          text not null default 'pedido'
                  check (status in ('pedido', 'cotizado', 'aprobado', 'activo', 'descartado')),
  billable        boolean not null default true,      -- una actualización a pedido se cobra
  quote_note      text check (quote_note is null or length(quote_note) <= 300),
  created_by      uuid references profiles(id),
  created_at      timestamptz not null default now(),
  updated_by      uuid references profiles(id),
  updated_at      timestamptz not null default now()
);
create index if not exists organization_requests_org on organization_requests (organization_id, created_at desc);

alter table organization_requests enable row level security;
drop policy if exists organization_requests_read on organization_requests;
create policy organization_requests_read on organization_requests for select to authenticated
  using (public.is_org_admin(organization_id));
-- Sin políticas de insert, update ni delete: todo pasa por las funciones de abajo. Nada se borra.

create or replace function public.request_customization(p_org uuid, p_title text, p_detail text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_title text := nullif(regexp_replace(trim(coalesce(p_title, '')), '\s+', ' ', 'g'), '');
  v_detail text := nullif(trim(coalesce(p_detail, '')), '');
  v_id uuid;
begin
  if not public.is_org_admin(p_org) then
    raise exception 'Los pedidos especiales los hace quien administra la organización.' using errcode = '42501';
  end if;
  if v_title is null or length(v_title) < 3 or length(v_title) > 160 then
    raise exception 'Cuenta en una línea qué quieres distinto.' using errcode = '22023';
  end if;
  if length(coalesce(v_detail, '')) > 2000 then
    raise exception 'El detalle es muy largo.' using errcode = '22023';
  end if;
  insert into organization_requests (organization_id, title, detail, created_by, updated_by)
  values (p_org, v_title, v_detail, auth.uid(), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.set_customization_status(p_request uuid, p_status text, p_billable boolean default null,
                                                           p_quote_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare r organization_requests;
begin
  select * into r from organization_requests where id = p_request for update;
  if not found then raise exception 'El pedido no existe.'; end if;
  if not public.is_org_admin(r.organization_id) then
    raise exception 'Solo quien administra la organización cambia el estado de un pedido.' using errcode = '42501';
  end if;
  if p_status is null or p_status not in ('pedido', 'cotizado', 'aprobado', 'activo', 'descartado') then
    raise exception 'Elige un estado válido.' using errcode = '22023';
  end if;
  if length(coalesce(p_quote_note, '')) > 300 then
    raise exception 'La nota de cotización es muy larga.' using errcode = '22023';
  end if;
  update organization_requests
     set status = p_status,
         billable = coalesce(p_billable, billable),
         quote_note = coalesce(nullif(trim(coalesce(p_quote_note, '')), ''), quote_note),
         updated_by = auth.uid(),
         updated_at = now()
   where id = p_request;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Permisos
-- ---------------------------------------------------------------------------

grant select on organization_requests to authenticated;
grant all on organization_requests to service_role;

do $$
declare f text;
begin
  foreach f in array array[
    'public.set_org_brand(uuid, text, text, text, boolean)', 'public.can_upload_org_logo(text)', 'public.can_read_org_logo(text)',
    'public.request_customization(uuid, text, text)', 'public.set_customization_status(uuid, text, boolean, text)',
    'public.org_logo_path_ok(uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists org_logo_insert on storage.objects;
    create policy org_logo_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'evidences' and public.can_upload_org_logo(name));
    drop policy if exists org_logo_read on storage.objects;
    create policy org_logo_read on storage.objects for select to authenticated
      using (bucket_id = 'evidences' and public.can_read_org_logo(name));
  end if;
end $$;


-- ===================== 20261219000026_foto_avatar_y_modos.sql =====================
-- MANDO · Foto, avatar y modo de pantalla de cada persona (decisión 96).
--
-- 1. Cada persona tiene su foto. La sube ella misma o el backend de un evento donde trabajan juntos;
--    la persona siempre la ve y la puede cambiar, porque es su cara.
-- 2. Desde su foto, la persona crea su avatar con IA y elige qué se muestra: la foto o el avatar.
--    El avatar lo decide solo la persona: el backend no puede crearlo ni cambiarlo.
-- 3. Cada persona elige cómo ve MANDO: Neón, Sol (exterior, fondo claro) o Sobrio.
--
-- Archivos en el cubo privado: perfil/<persona>/<archivo>. Los ve quien puede ver a esa persona.

alter table profiles add column if not exists photo_path   text;
alter table profiles add column if not exists avatar_path  text;
alter table profiles add column if not exists show_avatar  boolean not null default false;
alter table profiles add column if not exists display_mode text not null default 'neon';
alter table profiles add column if not exists photo_by     uuid references profiles(id);

do $$
begin
  alter table profiles add constraint profiles_display_mode check (display_mode in ('neon', 'sol', 'sobrio'));
exception when duplicate_object then null;
end $$;

-- ¿Puede quien llama poner la foto de esta persona? Ella misma, o el backend de un evento en el que
-- esa persona es parte del equipo.
create or replace function public.can_set_photo_of(p_profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p_profile = auth.uid()
      or exists (select 1 from event_members me
                 join event_members them on them.event_id = me.event_id
                 where me.profile_id = auth.uid() and me.role = 'backend'
                   and them.profile_id = p_profile and them.role <> 'viewer')
$$;

create or replace function public.profile_file_ok(p_profile uuid, p_name text) returns boolean
language sql immutable as $$
  select split_part(p_name, '/', 1) = 'perfil'
     and split_part(p_name, '/', 2) = p_profile::text
     and split_part(p_name, '/', 3) <> ''
     and split_part(p_name, '/', 4) = ''
     and p_name ~* '\.(png|jpe?g|webp)$'
$$;

create or replace function public._profile_of_file(p_name text) returns uuid
language plpgsql immutable as $$
begin
  if split_part(p_name, '/', 1) <> 'perfil'
     or split_part(p_name, '/', 2) !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  return split_part(p_name, '/', 2)::uuid;
end $$;

create or replace function public.can_upload_profile_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_profile uuid := public._profile_of_file(p_name);
begin
  return v_profile is not null and public.profile_file_ok(v_profile, p_name) and public.can_set_photo_of(v_profile);
end $$;

create or replace function public.can_read_profile_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_profile uuid := public._profile_of_file(p_name);
begin
  return v_profile is not null and public.can_see_profile(v_profile);
end $$;

-- Foto: la pone la persona o su backend. Al cambiar la foto, el avatar viejo sigue hasta que ella cree otro.
create or replace function public.set_profile_photo(p_profile uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.can_set_photo_of(p_profile) then
    raise exception 'La foto la sube la persona o el productor general de su evento.' using errcode = '42501';
  end if;
  if p_path is not null and not public.profile_file_ok(p_profile, p_path) then
    raise exception 'La foto tiene que ser PNG, JPG o WebP.' using errcode = '22023';
  end if;
  update profiles set photo_path = p_path, photo_by = auth.uid(),
         show_avatar = case when p_path is null and avatar_path is null then false else show_avatar end
   where id = p_profile;
end $$;

-- Avatar: solo la persona.
create or replace function public.set_my_avatar(p_path text, p_show boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Vuelve a ingresar.' using errcode = '42501'; end if;
  if p_path is not null and not public.profile_file_ok(v_me, p_path) then
    raise exception 'El avatar tiene que ser PNG, JPG o WebP.' using errcode = '22023';
  end if;
  update profiles set avatar_path = p_path, show_avatar = (p_path is not null and coalesce(p_show, true)) where id = v_me;
end $$;

create or replace function public.set_my_look(p_show_avatar boolean, p_mode text) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null then raise exception 'Vuelve a ingresar.' using errcode = '42501'; end if;
  if p_mode is not null and p_mode not in ('neon', 'sol', 'sobrio') then
    raise exception 'Elige Neón, Sol o Sobrio.' using errcode = '22023';
  end if;
  update profiles
     set show_avatar = coalesce(p_show_avatar, show_avatar) and avatar_path is not null,
         display_mode = coalesce(p_mode, display_mode)
   where id = v_me;
end $$;

-- Nadie cambia estas columnas a mano: solo por las funciones de arriba.
create or replace function public._profiles_look_guard() returns trigger
language plpgsql as $$
begin
  if current_user = 'authenticated' and (
       new.photo_path is distinct from old.photo_path or new.avatar_path is distinct from old.avatar_path
    or new.show_avatar is distinct from old.show_avatar or new.display_mode is distinct from old.display_mode
    or new.photo_by is distinct from old.photo_by) then
    raise exception 'La foto, el avatar y el modo se cambian desde «Mi perfil».' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists profiles_look_guard on profiles;
create trigger profiles_look_guard before update on profiles
  for each row execute function public._profiles_look_guard();

do $$
declare f text;
begin
  execute 'revoke execute on function public._profiles_look_guard() from public, anon, authenticated';
  foreach f in array array[
    'public.can_set_photo_of(uuid)', 'public.profile_file_ok(uuid, text)', 'public._profile_of_file(text)',
    'public.can_upload_profile_file(text)', 'public.can_read_profile_file(text)',
    'public.set_profile_photo(uuid, text)', 'public.set_my_avatar(text, boolean)', 'public.set_my_look(boolean, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    drop policy if exists perfil_files_insert on storage.objects;
    create policy perfil_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'evidences' and public.can_upload_profile_file(name));
    drop policy if exists perfil_files_read on storage.objects;
    create policy perfil_files_read on storage.objects for select to authenticated
      using (bucket_id = 'evidences' and public.can_read_profile_file(name));
  end if;
end $$;


-- ===================== 20261220000027_nuevo_backend.sql =====================
-- MANDO · «Crear nuevo backend» (decisión 98).
--
-- Un administrador de la organización (el productor general que crea eventos) puede sumar a otra persona
-- con su mismo poder: crear eventos, armar equipos e invitar. Igual que en los eventos, nadie entra sin
-- invitación: se guarda una invitación a la organización; al pedir su primer código se le crea la cuenta
-- y, al entrar, queda como administradora. Si la persona ya tiene cuenta, queda como administradora al instante.

create table if not exists org_invitations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id) on delete cascade,
  email           text not null check (email = lower(trim(email)) and email ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'),
  full_name       text not null check (length(trim(full_name)) between 1 and 120),
  invited_by      uuid references profiles(id),
  created_at      timestamptz not null default now(),
  accepted_at     timestamptz,
  accepted_by     uuid references profiles(id),
  revoked_at      timestamptz
);
create unique index if not exists org_invitations_one_pending
  on org_invitations (organization_id, email) where accepted_at is null and revoked_at is null;

alter table org_invitations enable row level security;
drop policy if exists org_invitations_read on org_invitations;
create policy org_invitations_read on org_invitations for select to authenticated
  using (public.is_org_admin(organization_id));
-- Sin políticas de escritura: todo pasa por las funciones de abajo.
grant select on org_invitations to authenticated;
grant all on org_invitations to service_role;

-- Invita a una persona como nuevo backend de la organización.
create or replace function public.invite_org_admin(p_org uuid, p_email text, p_full_name text) returns jsonb
language plpgsql security definer set search_path = public, auth as $$
declare
  v_me    uuid := auth.uid();
  v_email text := lower(trim(coalesce(p_email, '')));
  v_name  text := trim(coalesce(p_full_name, ''));
  v_user  uuid;
  v_inv   uuid;
begin
  if v_me is null or p_org is null or not public.is_org_admin(p_org) then
    raise exception 'Solo un administrador de la organización puede crear un nuevo backend.' using errcode = '42501';
  end if;
  if v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Escribe un correo válido.' using errcode = '22023';
  end if;
  if v_name = '' then
    raise exception 'Escribe el nombre de la persona.' using errcode = '22023';
  end if;

  select id into v_user from auth.users where lower(email) = v_email;
  if v_user is not null and exists (select 1 from auth.users where id = v_user and banned_until > now()) then
    raise exception 'Esa cuenta está bloqueada.' using errcode = '42501';
  end if;
  if v_user is not null and exists (select 1 from organization_members
                                     where organization_id = p_org and profile_id = v_user and is_admin) then
    raise exception 'Esa persona ya es backend de tu organización.' using errcode = '23505';
  end if;
  if exists (select 1 from org_invitations where organization_id = p_org and email = v_email
               and accepted_at is null and revoked_at is null) then
    raise exception 'Esa persona ya tiene una invitación pendiente.' using errcode = '23505';
  end if;

  insert into org_invitations (organization_id, email, full_name, invited_by)
  values (p_org, v_email, v_name, v_me) returning id into v_inv;

  if v_user is not null then
    insert into profiles (id, full_name) values (v_user, v_name) on conflict (id) do nothing;
    insert into organization_members (organization_id, profile_id, is_admin) values (p_org, v_user, true)
    on conflict (organization_id, profile_id) do update set is_admin = true;
    update org_invitations set accepted_at = now(), accepted_by = v_user where id = v_inv;
  end if;

  return jsonb_build_object('invitation_id', v_inv, 'joined', v_user is not null);
end $$;

create or replace function public.revoke_org_invitation(p_invitation uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_org uuid;
begin
  select organization_id into v_org from org_invitations where id = p_invitation;
  if v_org is null or not public.is_org_admin(v_org) then
    raise exception 'Solo un administrador de la organización puede retirar esa invitación.' using errcode = '42501';
  end if;
  update org_invitations set revoked_at = now()
   where id = p_invitation and accepted_at is null and revoked_at is null;
  if not found then
    raise exception 'Esa invitación ya fue aceptada o retirada.' using errcode = '22023';
  end if;
end $$;

-- Al entrar con su código, la persona queda como administradora de las organizaciones que la invitaron.
create or replace function public.claim_org_invitations() returns int
language plpgsql security definer set search_path = public, auth as $$
declare
  v_me    uuid := auth.uid();
  v_email text;
  v_inv   record;
  v_count int := 0;
begin
  if v_me is null then
    raise exception 'Inicia sesión primero.' using errcode = '42501';
  end if;
  v_email := public._email_of(v_me);
  if v_email is null then return 0; end if;
  for v_inv in
    select * from org_invitations where email = v_email and accepted_at is null and revoked_at is null order by created_at
  loop
    insert into profiles (id, full_name) values (v_me, v_inv.full_name)
    on conflict (id) do update set full_name = excluded.full_name
      where profiles.full_name = split_part(v_email, '@', 1);
    insert into organization_members (organization_id, profile_id, is_admin) values (v_inv.organization_id, v_me, true)
    on conflict (organization_id, profile_id) do update set is_admin = true;
    update org_invitations set accepted_at = now(), accepted_by = v_me where id = v_inv.id;
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- Los backends de la organización, con su correo, para el panel. Solo para sus administradores.
create or replace function public.org_admins(p_org uuid)
returns table (profile_id uuid, full_name text, email text, is_me boolean)
language sql stable security definer set search_path = public, auth as $$
  select om.profile_id, p.full_name, lower(u.email), om.profile_id = auth.uid()
    from organization_members om
    join profiles p on p.id = om.profile_id
    join auth.users u on u.id = om.profile_id
   where om.organization_id = p_org and om.is_admin
     and (u.banned_until is null or u.banned_until <= now())
     and public.is_org_admin(p_org)
   order by p.full_name
$$;

-- ¿Puede este correo pedir un código? Ahora también con una invitación a la organización.
create or replace function public.invitation_pending(p_email text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from invitations
                  where email = lower(trim(coalesce(p_email, ''))) and accepted_at is null and revoked_at is null)
      or exists (select 1 from org_invitations
                  where email = lower(trim(coalesce(p_email, ''))) and accepted_at is null and revoked_at is null)
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.invite_org_admin(uuid, text, text)',
    'public.revoke_org_invitation(uuid)',
    'public.claim_org_invitations()',
    'public.org_admins(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
revoke execute on function public.invitation_pending(text) from public;
grant execute on function public.invitation_pending(text) to anon, authenticated;


-- ===================== 20261221000028_brief_unico.sql =====================
-- MANDO · Un solo brief por evento (decisión 99).
--
-- El brief que el productor general escribe o dicta al crear el evento se guardaba en `briefs`
-- (la fuente cruda), pero la pantalla «Brief del evento» y la bienvenida del equipo leen
-- `event_briefs`. Por eso el brief no aparecía y el equipo no lo recibía al aceptar.
--
-- Desde ahora, el primer brief del evento pasa solo a `event_briefs` (versión 1), y los eventos
-- que ya existen sin brief del equipo lo reciben desde su brief de creación.

create or replace function public._brief_to_event_brief() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_body text := left(trim(coalesce(new.body, '')), 10000);
begin
  if v_body = '' then return new; end if;
  insert into event_briefs (event_id, summary, updated_by)
  values (new.event_id, v_body, new.created_by)
  on conflict (event_id) do nothing; -- si el backend ya cargó uno, no se pisa
  if found then
    perform public._log(new.event_id, 'brief_updated',
      format('%s cargó el brief al crear el evento (versión 1).', public._actor_name(new.created_by)),
      1, 'brief', new.event_id, jsonb_build_object('version', 1, 'origen', 'creacion'), false, new.created_by);
  end if;
  return new;
end $$;

revoke execute on function public._brief_to_event_brief() from public, anon, authenticated;

drop trigger if exists briefs_to_event_brief on briefs;
create trigger briefs_to_event_brief after insert on briefs
  for each row execute function public._brief_to_event_brief();

-- Eventos que ya existen: su brief de creación pasa a ser el brief del equipo.
insert into event_briefs (event_id, summary, updated_by)
select distinct on (b.event_id) b.event_id, left(trim(b.body), 10000), b.created_by
  from briefs b
 where coalesce(trim(b.body), '') <> ''
   and not exists (select 1 from event_briefs eb where eb.event_id = b.event_id)
 order by b.event_id, b.created_at desc
on conflict (event_id) do nothing;


-- ===================== 20261222000029_orden_bloqueo_y_papelera.sql =====================
-- MANDO · Ordenar, ocultar, bloquear y eliminar eventos desde «Mis eventos» (decisión 100).
--
-- 1. Cada persona ordena SU lista: prioridad (1 alta, 2 media, 3 baja) y puede ocultar un evento solo para ella.
-- 2. El backend del evento lo puede BLOQUEAR por crisis o por actualización: nadie más del equipo entra
--    hasta que lo desbloquee. Queda en la bitácora con el motivo.
-- 3. El backend lo puede ELIMINAR: va a la papelera de la productora, desaparece de la lista de todos y
--    se puede restaurar. No se borra de verdad, porque la bitácora no se borra.

alter table event_members add column if not exists priority  smallint not null default 2;
alter table event_members add column if not exists hidden_at timestamptz;
do $$
begin
  alter table event_members add constraint event_members_priority check (priority between 1 and 3);
exception when duplicate_object then null;
end $$;

alter table events add column if not exists blocked_at     timestamptz;
alter table events add column if not exists blocked_reason text;
alter table events add column if not exists blocked_note   text;
alter table events add column if not exists blocked_by     uuid references profiles(id);
alter table events add column if not exists archived_at     timestamptz;
alter table events add column if not exists archived_reason text;
alter table events add column if not exists archived_by     uuid references profiles(id);
do $$
begin
  alter table events add constraint events_blocked_reason check (blocked_reason is null or blocked_reason in ('crisis', 'actualizacion'));
exception when duplicate_object then null;
end $$;
do $$
begin
  alter table events add constraint events_archived_reason check (archived_reason is null or archived_reason in ('crisis', 'actualizacion', 'cancelado', 'duplicado', 'prueba'));
exception when duplicate_object then null;
end $$;

-- Mi vista: prioridad y oculto. Solo toca la fila propia.
create or replace function public.set_my_event_view(p_event uuid, p_priority smallint default null, p_hidden boolean default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_priority is not null and p_priority not between 1 and 3 then
    raise exception 'La prioridad va de 1 (alta) a 3 (baja).' using errcode = '22023';
  end if;
  update event_members
     set priority  = coalesce(p_priority, priority),
         hidden_at = case when p_hidden is null then hidden_at when p_hidden then coalesce(hidden_at, now()) else null end
   where event_id = p_event and profile_id = auth.uid();
  if not found then
    raise exception 'No eres parte de este evento.' using errcode = '42501';
  end if;
end $$;

-- Bloquear o desbloquear (p_reason null = desbloquear). Solo el backend del evento.
create or replace function public.set_event_block(p_event uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null or not public.is_event_backend(p_event) then
    raise exception 'Solo el productor general del evento puede bloquearlo.' using errcode = '42501';
  end if;
  if p_reason is not null and p_reason not in ('crisis', 'actualizacion') then
    raise exception 'El motivo es crisis o actualización.' using errcode = '22023';
  end if;
  if p_reason is null then
    update events set blocked_at = null, blocked_reason = null, blocked_note = null, blocked_by = null where id = p_event;
    perform public._log(p_event, 'status_changed', format('%s desbloqueó el evento.', public._actor_name(v_me)),
      2, 'event', p_event, '{}'::jsonb, false, v_me);
  else
    update events set blocked_at = now(), blocked_reason = p_reason,
                      blocked_note = nullif(left(trim(coalesce(p_note, '')), 300), ''), blocked_by = v_me
     where id = p_event;
    perform public._log(p_event, 'status_changed',
      format('%s bloqueó el evento por %s.%s', public._actor_name(v_me),
             case p_reason when 'crisis' then 'crisis' else 'actualización' end,
             coalesce(' ' || nullif(left(trim(coalesce(p_note, '')), 300), ''), '')),
      3, 'event', p_event, jsonb_build_object('reason', p_reason), false, v_me);
  end if;
end $$;

-- Eliminar (a la papelera) o restaurar (p_reason null). Solo el backend del evento.
create or replace function public.set_event_archived(p_event uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null or not public.is_event_backend(p_event) then
    raise exception 'Solo el productor general del evento puede eliminarlo.' using errcode = '42501';
  end if;
  if p_reason is not null and p_reason not in ('crisis', 'actualizacion', 'cancelado', 'duplicado', 'prueba') then
    raise exception 'Elige el motivo.' using errcode = '22023';
  end if;
  if p_reason is null then
    update events set archived_at = null, archived_reason = null, archived_by = null where id = p_event;
    perform public._log(p_event, 'status_changed', format('%s restauró el evento.', public._actor_name(v_me)),
      2, 'event', p_event, '{}'::jsonb, false, v_me);
  else
    update events set archived_at = now(), archived_reason = p_reason, archived_by = v_me where id = p_event;
    perform public._log(p_event, 'status_changed', format('%s eliminó el evento (motivo: %s).', public._actor_name(v_me), p_reason),
      3, 'event', p_event, jsonb_build_object('reason', p_reason), false, v_me);
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.set_my_event_view(uuid, smallint, boolean)',
    'public.set_event_block(uuid, text, text)',
    'public.set_event_archived(uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;


-- ===================== 20261223000030_logica_unica.sql =====================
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


-- ===================== 20261224000031_clave_avisos_en_la_base.sql =====================
-- MANDO · La clave de los correos de red flag vive solo en la base (decisión 109).
--
-- La base genera su propia clave al azar; nadie la escribe ni la copia. Cuando la base llama a la app
-- (/api/avisos), la app le pregunta a la base si la clave que llegó es la correcta. La respuesta es solo sí o no:
-- la clave nunca sale de la base por este camino.

insert into app_settings (key, value)
values ('avisos_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

create or replace function public.avisos_key_ok(p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(length(p_key) >= 32 and p_key = (select value from app_settings where key = 'avisos_secret'), false)
$$;
revoke execute on function public.avisos_key_ok(text) from public;
grant execute on function public.avisos_key_ok(text) to anon, authenticated;


-- ===================== 20261225000032_lectura_en_eventos_cerrados.sql =====================
-- MANDO · Lectura en eventos cerrados y empezar con la planificación completa (decisiones 110 y 111).
--
-- La pieza 30 hizo que un evento cerrado, en la papelera o bloqueado no acepte cambios (_require_team).
-- El banco de talentos usaba ese mismo candado solo para leer, y su pantalla se caía en los eventos cerrados.
-- Leer pide ser del equipo con nivel 1 o 2; cambiar sigue pidiendo el candado completo.

create or replace function public.talent_bank(p_event uuid)
returns table (person_id uuid, full_name text, doc_type text, doc_number text, phone text, photo_path text, categories text[],
               profile jsonb, default_role text, consent boolean, events int, in_casting boolean, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if public._my_level(p_event) > 2 then
    raise exception 'Esto lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  return query
    select p.id, p.full_name, p.doc_type, p.doc_number, p.phone, p.photo_path, p.categories, p.profile, p.default_role,
           p.consent_at is not null,
           (select count(distinct x.event_id)::int from (
              select ep.event_id from event_people ep where ep.person_id = p.id
              union all
              select a.event_id from event_approvals a where a.person_id = p.id and a.removed_at is null) x),
           exists (select 1 from event_approvals a where a.event_id = p_event and a.person_id = p.id and a.removed_at is null),
           p.updated_at
    from people p join events e on e.id = p_event and e.organization_id = p.organization_id
    order by p.full_name;
end $$;

create or replace function public._sync_event_status(p_event uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  e events;
  v_end timestamptz;
  v_missing text;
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
    -- El evento ocurre igual, pero si llegó su hora con la planificación incompleta, es una red flag.
    v_missing := public._planning_missing(p_event);
    if v_missing is not null then
      perform public._raise_alert(p_event, 4, 'live_incomplete', 'El evento empezó con la planificación incompleta',
        left('Falta: ' || v_missing, 1000), 'event', p_event, null);
    end if;
    return true;
  end if;
  return false;
end $$;

-- Empezar antes de hora pide la planificación completa (la regla de Fer: no se empieza sin lo aprobado).
-- A su hora el evento entra en vivo igual, porque ocurre, pero levanta una red flag con lo que falta.
create or replace function public.start_event(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); e events; v_missing text;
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
  v_missing := public._planning_missing(p_event);
  if v_missing is not null then
    raise exception 'Aún no se puede empezar. Falta: %', left(v_missing, 400) using errcode = '22023';
  end if;
  update events set status = 'live', started_at = now() where id = p_event;
  perform public._log(p_event, 'status_changed', format('%s puso el evento en vivo.', public._actor_name(v_me)),
    1, 'event', p_event, jsonb_build_object('status', 'live'), true, v_me);
end $$;

-- El chequeo de piezas suma la 31 y la 32.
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
    (32, 'Lectura en eventos cerrados',       public._has_function('talent_bank', '_my_level'))
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;


-- ===================== 20261227000033_un_aviso_por_documentos.sql =====================
begin;
-- MANDO · Un solo aviso para los documentos por vencer (decisión 115).
--
-- Antes, cada documento que entraba en su plazo encendía su propia alerta «Falta subir: …». Un evento creado con poco
-- tiempo nacía con 8 alertas seguidas. Ahora los documentos por vencer comparten una sola alerta, «N documentos por
-- subir», que se actualiza sola cuando se sube uno y se resuelve cuando no queda ninguno.
-- Lo grave sigue siendo por documento: «Documento vencido» y «No negociable sin documento» tienen su propia alerta.

create or replace function public._sync_pending_docs_alert(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  e events;
  v_soon jsonb := public._rule(p_event, 'documento_por_vencer');
  v_days int := public._rule_param(v_soon, 'dias_antes', 2)::int;
  v_level int := coalesce((v_soon ->> 'nivel')::int, 2);
  v_now timestamptz := now();
  v_n int;
  v_list text;
  v_first event_requirements;
  v_left int;
  v_title text;
  v_detail text;
  v_existing alerts;
  v_has boolean;
begin
  select * into e from events where id = p_event;
  if not found then return; end if;

  select count(*), string_agg(title || case when mandatory then ' (no negociable)' else '' end, ' · ' order by due_at, sort_order)
    into v_n, v_list
    from event_requirements
    where event_id = p_event and status = 'pending' and due_at is not null
      and due_at >= v_now and due_at - make_interval(days => v_days) <= v_now;

  select * into v_existing from alerts
    where event_id = p_event and rule_key = 'documentos_por_subir' and entity_id = p_event and status <> 'resolved'
    order by raised_at desc limit 1
    for update;
  v_has := found;

  if e.status = 'closed' or v_n = 0 then
    if v_has then
      perform public._auto_resolve(p_event, 'documentos_por_subir', p_event,
        case when e.status = 'closed' then 'El evento se cerró.' else 'Ya no quedan documentos por vencer.' end, null);
    end if;
    return;
  end if;

  select * into v_first from event_requirements
    where event_id = p_event and status = 'pending' and due_at is not null
      and due_at >= v_now and due_at - make_interval(days => v_days) <= v_now
    order by due_at, sort_order limit 1;
  v_left := ceil(extract(epoch from (v_first.due_at - v_now)) / 86400)::int;

  if v_n = 1 then
    v_title := format('Falta subir: %s', v_first.title);
    v_detail := format('%s para su plazo.', case when v_left <= 1 then 'Queda menos de 1 día' else format('Quedan %s días', v_left) end) ||
      case when v_first.mandatory then ' Es un requisito no negociable.' else '' end ||
      case when v_first.owner_id is null then '' else format(' Responsable: %s.', public._actor_name(v_first.owner_id)) end;
  else
    v_title := format('%s documentos por subir', v_n);
    v_detail := left(v_list || format('. El primero vence %s.',
      case when v_left <= 1 then 'en menos de 1 día' else format('en %s días', v_left) end), 1000);
  end if;

  if v_has then
    if v_existing.title is distinct from v_title or v_existing.detail is distinct from v_detail then
      update alerts set title = v_title, detail = v_detail where id = v_existing.id;
    end if;
  else
    perform public._raise_alert(p_event, v_level, 'documentos_por_subir', v_title, v_detail, 'event', p_event, null);
  end if;
end $$;
revoke execute on function public._sync_pending_docs_alert(uuid) from public, anon, authenticated;

-- Vencido y no negociable: una alerta por documento, como antes. Por vencer: el aviso único de arriba.
create or replace function public._evaluate_requirement_rules(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  e events;
  v_now timestamptz := now();
  v_late jsonb := public._rule(p_event, 'documento_vencido');
  v_flag jsonb := public._rule(p_event, 'documento_no_negociable_vencido');
  v_before int;
  v_after int;
  v_who text;
  r event_requirements;
begin
  select * into e from events where id = p_event;
  if not found or e.status = 'closed' then
    return 0;
  end if;
  select count(*) into v_before from log_entries where event_id = p_event and kind = 'alert_raised';

  for r in
    select * from event_requirements
    where event_id = p_event and status = 'pending' and due_at is not null and due_at < v_now
  loop
    v_who := case when r.owner_id is null then '' else format(' Responsable: %s.', public._actor_name(r.owner_id)) end;
    if r.mandatory and e.starts_at is not null and e.starts_at <= v_now then
      perform public._raise_alert(p_event, coalesce((v_flag ->> 'nivel')::int, 4), 'documento_pendiente',
        format('No negociable sin documento: %s', r.title),
        'El evento ya llegó a su hora clave y el documento no está en el expediente.' || v_who, 'requirement', r.id, null);
    else
      perform public._raise_alert(p_event, coalesce((v_late ->> 'nivel')::int, 3), 'documento_pendiente',
        format('Documento vencido: %s', r.title),
        format('Su plazo era el %s.', to_char(r.due_at at time zone e.timezone, 'DD/MM')) ||
          case when r.mandatory then ' Es un requisito no negociable.' else '' end || v_who, 'requirement', r.id, null);
    end if;
  end loop;

  perform public._sync_pending_docs_alert(p_event);

  select count(*) into v_after from log_entries where event_id = p_event and kind = 'alert_raised';
  return v_after - v_before;
end $$;
revoke execute on function public._evaluate_requirement_rules(uuid) from public, anon, authenticated;

-- Al subir, marcar «no aplica» o cambiar el plazo de un documento, el aviso único se pone al día en el acto.
create or replace function public._requirements_sync_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.due_at is not distinct from old.due_at
     and new.title is not distinct from old.title and new.owner_id is not distinct from old.owner_id then
    return null;
  end if;
  if exists (select 1 from alerts where event_id = coalesce(new.event_id, old.event_id)
             and rule_key = 'documentos_por_subir' and status <> 'resolved') then
    perform public._sync_pending_docs_alert(coalesce(new.event_id, old.event_id));
  end if;
  return null;
end $$;
revoke execute on function public._requirements_sync_trigger() from public, anon, authenticated;

drop trigger if exists requirements_sync_docs_alert on event_requirements;
create trigger requirements_sync_docs_alert
  after update or delete on event_requirements
  for each row execute function public._requirements_sync_trigger();

-- Una vez: las alertas «Falta subir» abiertas, una por documento, se juntan en el aviso único.
-- Una línea por evento en la bitácora, no una por alerta.
do $$
declare v record;
begin
  for v in
    select a.event_id, count(*)::int as n, max(a.level) as level from alerts a
    where a.rule_key = 'documento_pendiente' and a.status <> 'resolved' and a.title like 'Falta subir: %'
    group by a.event_id
  loop
    update alerts set status = 'resolved', resolved_at = now()
      where event_id = v.event_id and rule_key = 'documento_pendiente' and status <> 'resolved' and title like 'Falta subir: %';
    perform public._log(v.event_id, 'alert_resolved',
      format('%s %s «Falta subir» se juntaron en un solo aviso de documentos por subir.', v.n, case when v.n = 1 then 'alerta' else 'alertas' end),
      v.level, 'event', v.event_id, jsonb_build_object('rule', 'documento_pendiente', 'automatic', true, 'merged', v.n), false, null);
    perform public._sync_pending_docs_alert(v.event_id);
  end loop;
end $$;

-- El chequeo de piezas suma la 33.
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
    (33, 'Un aviso por documentos',           public._has_function('_sync_pending_docs_alert'))
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;


-- ===================== 20261228000034_delegar.sql =====================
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


-- ===================== 20261229000035_ficha_del_evento.sql =====================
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


-- ===================== 20261230000036_que_se_imprime.sql =====================
-- Pieza 36 · Qué se imprime (decisión 128).
--
-- Cada componente del evento personalizado lleva un botón «Imprimir». Lo decide el backend antes de dar el mando:
-- apagado (así nace), solo el backend imprime o exporta lo de ese componente; encendido, quien lo vea en su pantalla
-- tiene el botón de imprimir. La lista vive en la plantilla del evento: events.template -> 'imprimibles'.
-- Al crear el evento llega con la plantilla; después se cambia con set_event_printables y queda en la bitácora.

alter type log_kind add value if not exists 'printables_updated';

begin;

create or replace function public.set_event_printables(p_event uuid, p_keys text[]) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_template jsonb;
  v_keys text[];
  v_bad text;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'Qué se imprime lo decide el backend.' using errcode = '42501';
  end if;
  select template into v_template from events where id = p_event for update;
  if v_template is null or jsonb_typeof(v_template -> 'modulos') is distinct from 'array' then
    raise exception 'Este evento no tiene componentes para elegir qué se imprime.' using errcode = '22023';
  end if;
  select array_agg(distinct k order by k) into v_keys
    from unnest(coalesce(p_keys, '{}'::text[])) as k where nullif(trim(k), '') is not null;
  v_keys := coalesce(v_keys, '{}'::text[]);
  select k into v_bad from unnest(v_keys) as k
   where not (v_template -> 'modulos') ? k limit 1;
  if v_bad is not null then
    raise exception 'El componente % no es de este evento.', v_bad using errcode = '22023';
  end if;

  update events set template = jsonb_set(v_template, '{imprimibles}', to_jsonb(v_keys)) where id = p_event;

  perform public._log(p_event, 'printables_updated',
    case when cardinality(v_keys) = 0
      then format('%s dejó todo el evento sin impresión: solo el backend imprime o exporta.', public._actor_name(v_me))
      else format('%s eligió qué se puede imprimir: %s componente(s).', public._actor_name(v_me), cardinality(v_keys)) end,
    1, 'event', p_event, jsonb_build_object('imprimibles', to_jsonb(v_keys)), false, v_me);
end $$;

revoke execute on function public.set_event_printables(uuid, text[]) from public, anon;
grant execute on function public.set_event_printables(uuid, text[]) to authenticated, service_role;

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
    (36, 'Qué se imprime',                    public._has_function('set_event_printables'))
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;


-- ===================== 20261231000037_borrar_para_siempre.sql =====================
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


-- ===================== 20270101000038_campanas.sql =====================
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


-- ===================== 20270102000039_acciones_y_puntos.sql =====================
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


-- ===================== 20270103000040_asistente_de_ubicacion.sql =====================
-- Pieza 40 · Asistente de ubicación (decisión 133).
--
-- La IA de MANDO arma una ficha de zona del lugar del evento: avenidas principales, ingresos de público y de carga,
-- salidas de evacuación, estacionamiento, clínica y comisaría cercanas y alertas de tráfico. Es una REFERENCIA que
-- el productor confirma en la visita técnica. Se guarda en el evento y queda en la bitácora.
-- Este script no borra nada: solo suma dos columnas y una función.

alter type log_kind add value if not exists 'zone_sheet_updated';

begin;

alter table events add column if not exists zone_sheet jsonb;
alter table events add column if not exists zone_sheet_at timestamptz;

create or replace function public.set_event_zone_sheet(p_event uuid, p_sheet jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
begin
  if not public.is_event_backend(p_event) and public._my_level(p_event) > 2 then
    raise exception 'La ficha de zona la guarda el backend o el productor a cargo.' using errcode = '42501';
  end if;
  if p_sheet is not null and (jsonb_typeof(p_sheet) <> 'object' or length(p_sheet::text) > 40000) then
    raise exception 'La ficha de zona no es válida.' using errcode = '22023';
  end if;

  update events set zone_sheet = p_sheet, zone_sheet_at = case when p_sheet is null then null else now() end
   where id = p_event;

  perform public._log(p_event, 'zone_sheet_updated',
    case when p_sheet is null
      then format('%s quitó la ficha de zona del lugar.', public._actor_name(v_me))
      else format('%s guardó la ficha de zona del lugar (referencia de la IA, por confirmar en la visita técnica).', public._actor_name(v_me))
    end,
    1, 'event', p_event, jsonb_build_object('lugar', p_sheet->>'lugar'), false, v_me);
end $$;

revoke execute on function public.set_event_zone_sheet(uuid, jsonb) from public, anon;
grant execute on function public.set_event_zone_sheet(uuid, jsonb) to authenticated, service_role;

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
    (40, 'Asistente de ubicación',            public._has_function('set_event_zone_sheet'))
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


-- ===================== 20270104000041_biblioteca_de_costos.sql =====================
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


-- ===================== 20270105000042_carga_masiva_de_costos.sql =====================
-- Pieza 42 · Carga masiva de presupuestos (decisión 137).
--
-- La Biblioteca de costos (pieza 41) aprende de cientos o miles de presupuestos a la vez:
--   * Se suben muchos archivos, una carpeta o un ZIP con carpetas a un cubo privado («costos»).
--   * Cada archivo entra a una cola. Un trabajador (la app, llamada por la base cada minuto) los lee con la IA
--     en segundo plano: se puede cerrar la página.
--   * Lo que la IA lee sin dudas entra solo a la biblioteca. Lo dudoso va a una bandeja de dudas.
--   * Los precios raros (más del triple o menos de un tercio de lo normal de esa partida) no ensucian el promedio.
--   * La IA propone unir partidas que son la misma («sonido» y «audio») y el productor general decide.
--   * Tablero de cruces: partida × tipo de evento × ciudad × año.
--
-- Todo sigue siendo PRIVADO del productor general (administrador de la organización). El trabajador entra con la
-- clave de avisos que vive solo en la base (pieza 31), nunca con la de una persona.
-- Este script no borra nada.

begin;

-- ---------------------------------------------------------------------------
-- 1 · Columnas nuevas
-- ---------------------------------------------------------------------------

alter table cost_sources add column if not exists city text;
alter table cost_sources add column if not exists folder text;
alter table cost_sources add column if not exists total numeric(18, 2);
alter table cost_items add column if not exists outlier boolean not null default false;
alter table cost_items add column if not exists outlier_override boolean not null default false;
create index if not exists cost_items_org_outlier_idx on cost_items (organization_id) where outlier;

-- ---------------------------------------------------------------------------
-- 2 · Cola de carga
-- ---------------------------------------------------------------------------

create table if not exists cost_imports (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  options          jsonb not null default '{}'::jsonb,       -- origin, foreign_adjust_pct
  file_count       int not null default 0,
  duplicates       int not null default 0,
  created_by       uuid references profiles(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists cost_imports_org_idx on cost_imports (organization_id, created_at desc);

create table if not exists cost_import_files (
  id               uuid primary key default gen_random_uuid(),
  import_id        uuid not null references cost_imports(id) on delete cascade,
  organization_id  uuid not null references organizations(id) on delete cascade,
  name             text not null,
  folder           text,
  path             text not null,
  signed_url       text,
  size_bytes       bigint,
  sha256           text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  status           text not null default 'pending'
                   check (status in ('pending', 'processing', 'done', 'review', 'error', 'discarded')),
  attempts         int not null default 0,
  locked_at        timestamptz,
  error            text,
  draft            jsonb,     -- lo que leyó la IA, cuando queda en dudas
  doubts           jsonb,     -- las preguntas para el productor general
  source_id        uuid references cost_sources(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists cost_import_files_queue_idx on cost_import_files (status, created_at) where status in ('pending', 'processing');
create index if not exists cost_import_files_import_idx on cost_import_files (import_id, status);
create index if not exists cost_import_files_hash_idx on cost_import_files (organization_id, sha256);

create table if not exists cost_suggestions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  from_keys        text[] not null,
  to_key           text not null check (to_key ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  to_name          text not null,
  reason           text,
  status           text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at       timestamptz not null default now()
);
create index if not exists cost_suggestions_org_idx on cost_suggestions (organization_id, status);

alter table cost_imports enable row level security;
alter table cost_import_files enable row level security;
alter table cost_suggestions enable row level security;

-- Las políticas se crean solo si faltan: así Supabase no pide la confirmación naranja.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cost_imports' and policyname = 'cost_imports_admin_read') then
    create policy cost_imports_admin_read on cost_imports for select to authenticated using (public.is_org_admin(organization_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cost_import_files' and policyname = 'cost_import_files_admin_read') then
    create policy cost_import_files_admin_read on cost_import_files for select to authenticated using (public.is_org_admin(organization_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cost_suggestions' and policyname = 'cost_suggestions_admin_read') then
    create policy cost_suggestions_admin_read on cost_suggestions for select to authenticated using (public.is_org_admin(organization_id));
  end if;
end $$;

revoke all on cost_imports, cost_import_files, cost_suggestions from public, anon, authenticated;
grant select on cost_imports, cost_suggestions to authenticated;
-- La URL firmada del archivo no se lee desde la app: solo el trabajador la recibe.
grant select (id, import_id, organization_id, name, folder, path, size_bytes, sha256, status, attempts, locked_at, error,
              draft, doubts, source_id, created_at, updated_at) on cost_import_files to authenticated;
grant all on cost_imports, cost_import_files, cost_suggestions to service_role;

-- ---------------------------------------------------------------------------
-- 3 · Guardar un presupuesto (una sola lógica para la carga suelta, la cola y la bandeja de dudas)
-- ---------------------------------------------------------------------------

create or replace function public._cost_insert_source(p_org uuid, p_source jsonb, p_items jsonb, p_by uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_rate numeric;
  v_adjust numeric;
  v_count int;
  v_keys text[];
  it jsonb;
begin
  if jsonb_typeof(p_source) <> 'object' or jsonb_typeof(p_items) <> 'array' then
    raise exception 'El presupuesto no es válido.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count = 0 then raise exception 'El presupuesto no tiene partidas.' using errcode = '22023'; end if;
  if v_count > 600 then raise exception 'Son más de 600 partidas: divide el presupuesto.' using errcode = '22023'; end if;

  v_rate := (p_source->>'usd_rate')::numeric;
  v_adjust := coalesce((p_source->>'adjust_pct')::numeric, 100);
  if v_rate is null or v_rate <= 0 then raise exception 'Falta el tipo de cambio.' using errcode = '22023'; end if;

  insert into cost_sources (organization_id, title, file_name, origin, event_type, country, city, folder, currency, budget_year,
                            adjust_pct, usd_rate, notes, item_count, uploaded_by, total)
  values (p_org, left(trim(coalesce(nullif(p_source->>'title', ''), p_source->>'file_name', 'Presupuesto')), 200), left(p_source->>'file_name', 200),
          coalesce(nullif(p_source->>'origin', ''), 'propio'), nullif(left(trim(p_source->>'event_type'), 120), ''),
          nullif(left(trim(p_source->>'country'), 80), ''), nullif(left(trim(p_source->>'city'), 80), ''),
          nullif(left(trim(p_source->>'folder'), 300), ''), upper(p_source->>'currency'),
          nullif(p_source->>'budget_year', '')::int, v_adjust, v_rate, nullif(left(trim(p_source->>'notes'), 1000), ''),
          v_count, p_by,
          (select round(sum(coalesce((x->>'quantity')::numeric, 1) * coalesce((x->>'days')::numeric, 1) * (x->>'unit_cost')::numeric), 2)
             from jsonb_array_elements(p_items) x))
  returning id into v_id;

  for it in select * from jsonb_array_elements(p_items) loop
    insert into cost_items (source_id, organization_id, rubro, concept_key, concept, original, unit, quantity, days,
                            unit_cost, unit_cost_usd)
    values (v_id, p_org, left(coalesce(nullif(it->>'rubro', ''), 'PRD'), 8), it->>'concept_key',
            left(trim(it->>'concept'), 200), left(it->>'original', 300), left(coalesce(nullif(trim(it->>'unit'), ''), 'unidad'), 40),
            coalesce((it->>'quantity')::numeric, 1), coalesce((it->>'days')::numeric, 1), (it->>'unit_cost')::numeric,
            round((it->>'unit_cost')::numeric / v_rate * v_adjust / 100, 4));
  end loop;

  select array_agg(distinct x->>'concept_key') into v_keys from jsonb_array_elements(p_items) x;
  perform public._cost_refresh_outliers(p_org, v_keys);
  return v_id;
end $$;

-- Precios raros: con 4 datos o más, lo que pasa del triple o baja de un tercio de la mediana de esa partida.
create or replace function public._cost_refresh_outliers(p_org uuid, p_keys text[]) returns void
language sql security definer set search_path = public as $$
  with s as (
    select concept_key, percentile_cont(0.5) within group (order by unit_cost_usd) as med, count(*) as n
      from cost_items
     where organization_id = p_org and concept_key = any(p_keys) and unit_cost_usd > 0
     group by concept_key
  )
  update cost_items i
     set outlier = (s.n >= 4 and s.med > 0 and (i.unit_cost_usd > s.med * 3 or i.unit_cost_usd < s.med / 3))
    from s
   where i.organization_id = p_org and i.concept_key = s.concept_key
$$;

create or replace function public.save_cost_source(p_org uuid, p_source jsonb, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  return public._cost_insert_source(p_org, p_source, p_items, auth.uid());
end $$;

create or replace function public.delete_cost_source(p_source uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_keys text[];
begin
  select organization_id into v_org from cost_sources where id = p_source;
  if v_org is null or auth.uid() is null or not public.is_org_admin(v_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  select array_agg(distinct concept_key) into v_keys from cost_items where source_id = p_source;
  update cost_import_files set status = 'discarded', updated_at = now() where source_id = p_source;
  delete from cost_sources where id = p_source;
  if v_keys is not null then perform public._cost_refresh_outliers(v_org, v_keys); end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · La cola
-- ---------------------------------------------------------------------------

-- El productor general encola archivos ya subidos al cubo «costos». Un archivo igual (misma huella) no se repite.
create or replace function public.create_cost_import(p_org uuid, p_options jsonb, p_files jsonb, p_import uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_import uuid := p_import;
  v_queued int := 0;
  v_dupes int := 0;
  f jsonb;
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) > 500 then
    raise exception 'Manda los archivos en grupos de hasta 500.' using errcode = '22023';
  end if;
  if v_import is null then
    insert into cost_imports (organization_id, options, created_by)
    values (p_org, coalesce(p_options, '{}'::jsonb), auth.uid())
    returning id into v_import;
  elsif not exists (select 1 from cost_imports where id = v_import and organization_id = p_org) then
    raise exception 'Carga desconocida.' using errcode = '22023';
  end if;

  for f in select * from jsonb_array_elements(p_files) loop
    if exists (select 1 from cost_import_files
                where organization_id = p_org and sha256 = lower(f->>'sha256') and status not in ('error', 'discarded')) then
      v_dupes := v_dupes + 1;
      continue;
    end if;
    if f->>'path' is null or split_part(f->>'path', '/', 1) <> p_org::text then
      raise exception 'Archivo fuera de tu carpeta.' using errcode = '22023';
    end if;
    insert into cost_import_files (import_id, organization_id, name, folder, path, signed_url, size_bytes, sha256)
    values (v_import, p_org, left(f->>'name', 200), nullif(left(f->>'folder', 300), ''), f->>'path', f->>'signed_url',
            nullif(f->>'size', '')::bigint, lower(f->>'sha256'));
    v_queued := v_queued + 1;
  end loop;

  update cost_imports set file_count = file_count + v_queued, duplicates = duplicates + v_dupes where id = v_import;
  return jsonb_build_object('import_id', v_import, 'queued', v_queued, 'duplicates', v_dupes);
end $$;

-- ¿Quién trabaja la cola? El trabajador con la clave de la base, o el productor general de esa organización.
create or replace function public._cost_worker_ok(p_key text, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.avisos_key_ok(p_key), false)
      or (p_org is not null and auth.uid() is not null and public.is_org_admin(p_org))
$$;

create or replace function public.cost_import_claim(p_key text, p_org uuid default null, p_limit int default 1)
returns table (id uuid, organization_id uuid, name text, folder text, signed_url text, options jsonb, attempts int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public._cost_worker_ok(p_key, p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  -- Lo que quedó «leyendo» más de 10 minutos (el trabajador se cortó) vuelve a la cola.
  update cost_import_files set status = 'pending', locked_at = null
   where status = 'processing' and locked_at < now() - interval '10 minutes';
  return query
    with c as (
      select f.id from cost_import_files f
       where f.status = 'pending' and (p_org is null or f.organization_id = p_org)
       order by f.created_at
       limit greatest(1, least(coalesce(p_limit, 1), 10))
       for update skip locked
    )
    update cost_import_files f
       set status = 'processing', locked_at = now(), attempts = f.attempts + 1, updated_at = now()
      from c, cost_imports im
     where f.id = c.id and im.id = f.import_id
    returning f.id, f.organization_id, f.name, f.folder, f.signed_url, im.options, f.attempts;
end $$;

-- Las partidas que ya conoce la biblioteca, para que la IA use las mismas claves.
create or replace function public.cost_known_concepts(p_key text, p_org uuid)
returns table (concept_key text, concept text, unit text, samples int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public._cost_worker_ok(p_key, p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  return query
    select i.concept_key, (array_agg(i.concept order by i.id desc))[1], (array_agg(i.unit order by i.id desc))[1], count(*)::int
      from cost_items i where i.organization_id = p_org
     group by i.concept_key
     order by count(*) desc
     limit 500;
end $$;

-- El trabajador entrega lo que leyó. «done» entra a la biblioteca; «review» va a la bandeja de dudas;
-- «retry» vuelve a la cola sin gastar un intento (la IA estaba ocupada); «error» reintenta hasta 3 veces.
create or replace function public.cost_import_complete(p_key text, p_file uuid, p_status text, p_source jsonb default null,
                                                       p_items jsonb default null, p_doubts jsonb default null, p_error text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  f cost_import_files;
  v_by uuid;
  v_source uuid;
  v_total numeric;
  v_twin record;
begin
  select * into f from cost_import_files where id = p_file for update;
  if not found or not public._cost_worker_ok(p_key, f.organization_id) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if f.status <> 'processing' then return f.status; end if;

  if p_status = 'retry' then
    update cost_import_files set status = 'pending', locked_at = null, attempts = greatest(0, attempts - 1),
           error = left(p_error, 500), updated_at = now() where id = p_file;
    return 'pending';
  end if;

  if p_status = 'error' then
    update cost_import_files
       set status = case when attempts >= 3 then 'error' else 'pending' end, locked_at = null,
           error = left(coalesce(p_error, 'No se pudo leer.'), 500), updated_at = now()
     where id = p_file
    returning status into p_status;
    return p_status;
  end if;

  if p_status = 'done' then
    -- ¿Ya está el mismo presupuesto con otro nombre de archivo? Mismo número de partidas y mismo total.
    select round(sum(coalesce((x->>'quantity')::numeric, 1) * coalesce((x->>'days')::numeric, 1) * (x->>'unit_cost')::numeric), 2)
      into v_total from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x;
    select s.title, s.file_name into v_twin from cost_sources s
     where s.organization_id = f.organization_id and s.item_count = jsonb_array_length(coalesce(p_items, '[]'::jsonb))
       and s.total is not null and abs(s.total - coalesce(v_total, -1)) < 0.01
       and upper(s.currency) = upper(coalesce(p_source->>'currency', ''))
     limit 1;
    if found then
      p_status := 'review';
      p_doubts := coalesce(p_doubts, '[]'::jsonb) || to_jsonb(format('Parece el mismo presupuesto que «%s» (mismas partidas y mismo total). Si es otro, guárdalo; si no, descártalo.', v_twin.title));
    end if;
  end if;

  if p_status = 'review' then
    update cost_import_files set status = 'review', locked_at = null, error = null,
           draft = jsonb_build_object('source', p_source, 'items', coalesce(p_items, '[]'::jsonb)),
           doubts = coalesce(p_doubts, '[]'::jsonb), updated_at = now()
     where id = p_file;
    return 'review';
  end if;

  if p_status <> 'done' then raise exception 'Estado desconocido.' using errcode = '22023'; end if;
  select created_by into v_by from cost_imports where id = f.import_id;
  v_source := public._cost_insert_source(f.organization_id,
                p_source || jsonb_build_object('file_name', f.name, 'folder', f.folder), p_items, v_by);
  update cost_import_files set status = 'done', locked_at = null, error = null, draft = null, doubts = null,
         source_id = v_source, updated_at = now() where id = p_file;
  return 'done';
end $$;

-- Bandeja de dudas: el productor general corrige y guarda, o descarta.
create or replace function public.resolve_cost_review(p_file uuid, p_source jsonb, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  f cost_import_files;
  v_source uuid;
begin
  select * into f from cost_import_files where id = p_file for update;
  if not found or auth.uid() is null or not public.is_org_admin(f.organization_id) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if f.status <> 'review' then raise exception 'Ese presupuesto ya no está en dudas.' using errcode = '22023'; end if;
  v_source := public._cost_insert_source(f.organization_id, p_source || jsonb_build_object('file_name', f.name, 'folder', f.folder), p_items, auth.uid());
  update cost_import_files set status = 'done', draft = null, doubts = null, source_id = v_source, updated_at = now() where id = p_file;
  return v_source;
end $$;

create or replace function public.discard_cost_file(p_file uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from cost_import_files where id = p_file;
  if v_org is null or auth.uid() is null or not public.is_org_admin(v_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  update cost_import_files set status = 'discarded', draft = null, updated_at = now()
   where id = p_file and status in ('review', 'error', 'pending');
end $$;

create or replace function public.retry_cost_errors(p_org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_n int;
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  update cost_import_files set status = 'pending', attempts = 0, error = null, updated_at = now()
   where organization_id = p_org and status = 'error';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Análisis: precios raros, unir partidas, cruces
-- ---------------------------------------------------------------------------

-- «Sí cuenta»: un precio raro que el productor general sabe que es real vuelve al promedio (o al revés).
create or replace function public.set_cost_item_counts(p_item uuid, p_counts boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from cost_items where id = p_item;
  if v_org is null or auth.uid() is null or not public.is_org_admin(v_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  update cost_items set outlier_override = coalesce(p_counts, false) where id = p_item;
end $$;

create or replace function public.add_cost_suggestions(p_org uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  it jsonb;
  v_n int := 0;
  v_from text[];
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) limit 100 loop
    select array_agg(distinct k) into v_from from jsonb_array_elements_text(it->'from_keys') k where k ~ '^[a-z0-9][a-z0-9-]{0,79}$';
    if v_from is null or array_length(v_from, 1) < 2 then continue; end if;
    -- No repetir una propuesta que ya está pendiente o que se rechazó con las mismas partidas.
    if exists (select 1 from cost_suggestions s where s.organization_id = p_org and s.from_keys @> v_from and s.from_keys <@ v_from) then continue; end if;
    insert into cost_suggestions (organization_id, from_keys, to_key, to_name, reason)
    values (p_org, v_from, it->>'to_key', left(trim(it->>'to_name'), 200), left(it->>'reason', 400));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.resolve_cost_suggestion(p_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  s cost_suggestions;
begin
  select * into s from cost_suggestions where id = p_id for update;
  if not found or auth.uid() is null or not public.is_org_admin(s.organization_id) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if s.status <> 'pending' then return; end if;
  update cost_suggestions set status = case when p_accept then 'accepted' else 'rejected' end where id = p_id;
  if p_accept then
    update cost_items set concept_key = s.to_key, concept = s.to_name
     where organization_id = s.organization_id and concept_key = any(s.from_keys);
    perform public._cost_refresh_outliers(s.organization_id, array[s.to_key]);
  end if;
end $$;

-- Mínimo, promedio y máximo por partida, sin precios raros, con filtros de tipo, ciudad y año.
create or replace function public.cost_market(p_org uuid, p_event_type text default null, p_city text default null, p_year int default null)
returns table (concept_key text, concept text, rubro text, unit text, samples int, sources int,
               min_usd numeric, avg_usd numeric, max_usd numeric, outliers int, last_year int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  return query
    select i.concept_key,
           (array_agg(i.concept order by s.created_at desc))[1],
           (array_agg(i.rubro order by s.created_at desc))[1],
           (array_agg(i.unit order by s.created_at desc))[1],
           (count(*) filter (where not i.outlier or i.outlier_override))::int,
           (count(distinct i.source_id) filter (where not i.outlier or i.outlier_override))::int,
           round(min(i.unit_cost_usd) filter (where not i.outlier or i.outlier_override), 2),
           round(avg(i.unit_cost_usd) filter (where not i.outlier or i.outlier_override), 2),
           round(max(i.unit_cost_usd) filter (where not i.outlier or i.outlier_override), 2),
           (count(*) filter (where i.outlier and not i.outlier_override))::int,
           max(s.budget_year)
      from cost_items i join cost_sources s on s.id = i.source_id
     where i.organization_id = p_org
       and (p_event_type is null or lower(s.event_type) = lower(p_event_type))
       and (p_city is null or lower(s.city) = lower(p_city))
       and (p_year is null or s.budget_year = p_year)
     group by i.concept_key
    having count(*) filter (where not i.outlier or i.outlier_override) > 0
     order by 3, 2;
end $$;

-- Una partida abierta en sus cruces: por tipo de evento, ciudad y año.
create or replace function public.cost_concept_breakdown(p_org uuid, p_key text)
returns table (event_type text, city text, budget_year int, samples int, min_usd numeric, avg_usd numeric, max_usd numeric)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  return query
    select coalesce(s.event_type, '—'), coalesce(s.city, '—'), s.budget_year, count(*)::int,
           round(min(i.unit_cost_usd), 2), round(avg(i.unit_cost_usd), 2), round(max(i.unit_cost_usd), 2)
      from cost_items i join cost_sources s on s.id = i.source_id
     where i.organization_id = p_org and i.concept_key = p_key and (not i.outlier or i.outlier_override)
     group by 1, 2, 3
     order by 1, 2, 3 desc nulls last;
end $$;

-- El presupuesto del evento usa los mismos números: sin precios raros.
create or replace function public.cost_library_stats(p_org uuid, p_event_type text default null)
returns table (concept_key text, concept text, rubro text, unit text, samples int, sources int,
               min_usd numeric, avg_usd numeric, max_usd numeric, last_year int)
language plpgsql stable security definer set search_path = public as $$
begin
  return query
    select m.concept_key, m.concept, m.rubro, m.unit, m.samples, m.sources, m.min_usd, m.avg_usd, m.max_usd, m.last_year
      from public.cost_market(p_org, p_event_type, null, null) m;
end $$;

-- ---------------------------------------------------------------------------
-- 6 · El trabajador: la base lo despierta cada minuto mientras haya cola
-- ---------------------------------------------------------------------------

create or replace function public.kick_cost_imports() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_secret text := (select value from app_settings where key = 'avisos_secret');
begin
  if not exists (select 1 from cost_import_files
                  where status = 'pending' or (status = 'processing' and locked_at < now() - interval '10 minutes')) then
    return;
  end if;
  v_url := coalesce((select value from app_settings where key = 'costos_url'),
                    replace((select value from app_settings where key = 'avisos_url'), '/api/avisos', '/api/costos/procesar'));
  if v_url is null or v_secret is null or to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is null then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using v_url, '{}'::jsonb, jsonb_build_object('Content-Type', 'application/json', 'x-mando-clave', v_secret);
exception when others then
  return;   -- un aviso que falla no frena nada: el próximo minuto se intenta de nuevo
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.schedule('mando-costos', '* * * * *', 'select public.kick_cost_imports()');
    exception when others then
      raise notice 'No se pudo programar la cola de costos (%): se lee solo con la página abierta.', sqlerrm;
    end;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 7 · Cubo privado «costos»: solo el productor general sube y lee lo de su organización
-- ---------------------------------------------------------------------------

create or replace function public.can_use_cost_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid;
begin
  begin
    v_org := split_part(p_name, '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return auth.uid() is not null and public.is_org_admin(v_org);
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('costos', 'costos', false, 26214400)
    on conflict (id) do nothing;
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'costos_files_insert') then
      create policy costos_files_insert on storage.objects for insert to authenticated
        with check (bucket_id = 'costos' and public.can_use_cost_file(name));
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'costos_files_read') then
      create policy costos_files_read on storage.objects for select to authenticated
        using (bucket_id = 'costos' and public.can_use_cost_file(name));
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 8 · Permisos de las funciones
-- ---------------------------------------------------------------------------

revoke execute on function public._cost_insert_source(uuid, jsonb, jsonb, uuid) from public, anon, authenticated;
revoke execute on function public._cost_refresh_outliers(uuid, text[]) from public, anon, authenticated;
revoke execute on function public._cost_worker_ok(text, uuid) from public, anon, authenticated;
revoke execute on function public.kick_cost_imports() from public, anon, authenticated;

revoke execute on function public.create_cost_import(uuid, jsonb, jsonb, uuid) from public, anon;
revoke execute on function public.resolve_cost_review(uuid, jsonb, jsonb) from public, anon;
revoke execute on function public.discard_cost_file(uuid) from public, anon;
revoke execute on function public.retry_cost_errors(uuid) from public, anon;
revoke execute on function public.set_cost_item_counts(uuid, boolean) from public, anon;
revoke execute on function public.add_cost_suggestions(uuid, jsonb) from public, anon;
revoke execute on function public.resolve_cost_suggestion(uuid, boolean) from public, anon;
revoke execute on function public.cost_market(uuid, text, text, int) from public, anon;
revoke execute on function public.cost_concept_breakdown(uuid, text) from public, anon;
revoke execute on function public.can_use_cost_file(text) from public, anon;
grant execute on function public.create_cost_import(uuid, jsonb, jsonb, uuid) to authenticated, service_role;
grant execute on function public.resolve_cost_review(uuid, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.discard_cost_file(uuid) to authenticated, service_role;
grant execute on function public.retry_cost_errors(uuid) to authenticated, service_role;
grant execute on function public.set_cost_item_counts(uuid, boolean) to authenticated, service_role;
grant execute on function public.add_cost_suggestions(uuid, jsonb) to authenticated, service_role;
grant execute on function public.resolve_cost_suggestion(uuid, boolean) to authenticated, service_role;
grant execute on function public.cost_market(uuid, text, text, int) to authenticated, service_role;
grant execute on function public.cost_concept_breakdown(uuid, text) to authenticated, service_role;
grant execute on function public.can_use_cost_file(text) to authenticated, service_role;

-- El trabajador entra sin sesión, con la clave de la base: estas tres revisan la clave o al productor general.
revoke execute on function public.cost_import_claim(text, uuid, int) from public;
revoke execute on function public.cost_known_concepts(text, uuid) from public;
revoke execute on function public.cost_import_complete(text, uuid, text, jsonb, jsonb, jsonb, text) from public;
grant execute on function public.cost_import_claim(text, uuid, int) to anon, authenticated, service_role;
grant execute on function public.cost_known_concepts(text, uuid) to anon, authenticated, service_role;
grant execute on function public.cost_import_complete(text, uuid, text, jsonb, jsonb, jsonb, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9 · Registro de piezas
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
    (42, 'Carga masiva de costos',            to_regclass('public.cost_import_files') is not null)
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;


-- ===================== 20270106000043_editar_precios_raros.sql =====================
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


-- ===================== 20270107000044_look_del_evento.sql =====================
-- Pieza 44 · Color y portada del evento (decisión 144).
--
-- El productor general le da a cada evento su color acento (de una cartilla que no choca con el semáforo)
-- y, si quiere, una foto o el logo de la marca en la cabecera. La foto vive en el cubo privado, en la carpeta
-- de marcas del evento (<evento>/marcas/), así que la suben y la leen los mismos que las marcas.
-- Queda en la bitácora. Este script no borra nada.

alter type log_kind add value if not exists 'event_look_updated';

begin;

alter table events add column if not exists accent text;
alter table events add column if not exists cover_path text;

create or replace function public.set_event_look(p_event uuid, p_accent text, p_cover_path text, p_clear_cover boolean default false)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_accent text := nullif(trim(coalesce(p_accent, '')), '');
  v_cover text := nullif(trim(coalesce(p_cover_path, '')), '');
  v_old events;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'El color y la portada del evento los elige el productor general.' using errcode = '42501';
  end if;
  if v_accent is not null and v_accent not in ('mando', 'hielo', 'turquesa', 'cobalto', 'violeta', 'orquidea', 'magenta', 'plata') then
    raise exception 'Ese color no está en la cartilla.' using errcode = '22023';
  end if;
  if v_cover is not null and (split_part(v_cover, '/', 1) <> p_event::text or split_part(v_cover, '/', 2) <> 'marcas' or v_cover !~* '\.(png|jpe?g|webp)$') then
    raise exception 'La portada tiene que ser una imagen PNG, JPG o WebP de este evento.' using errcode = '22023';
  end if;

  select * into v_old from events where id = p_event;
  update events
     set accent = coalesce(v_accent, 'mando'),
         cover_path = case when p_clear_cover then null else coalesce(v_cover, cover_path) end
   where id = p_event;

  perform public._log(p_event, 'event_look_updated',
    format('%s cambió el look del evento: color %s%s.', public._actor_name(v_me), coalesce(v_accent, 'mando'),
      case when p_clear_cover then ' y quitó la portada' when v_cover is not null then ' y nueva portada' else '' end),
    1, 'event', p_event,
    jsonb_build_object('accent', coalesce(v_accent, 'mando'), 'cover_path', case when p_clear_cover then null else coalesce(v_cover, v_old.cover_path) end),
    false, v_me);
end $$;

revoke execute on function public.set_event_look(uuid, text, text, boolean) from public, anon;
grant execute on function public.set_event_look(uuid, text, text, boolean) to authenticated, service_role;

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
    (44, 'Color y portada del evento',        public._has_function('set_event_look'))
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;


-- ===================== 20270108000045_documentos_maestros.sql =====================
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


-- ===================== 20270109000046_mando_cliente.sql =====================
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


-- ===================== 20270111000048_after_party.sql =====================
-- Pieza 48 · MANDO After Party (decisión 151).
--
-- El cierre de cuentas del evento, para los productores. Es el PLUS de MANDO: lo prende el productor general de la
-- organización (after_party_settings.enabled). Se abre solo cuando el evento pasa a «cerrado» y se cierra cuando todas
-- las cuentas quedan en cero y el cliente recibe su informe.
--   1. Personalización por empresa (sin tocar código): moneda, IGV, tope de autoaprobación, tope sin comprobante,
--      plazo, categorías (por defecto los 20 rubros del desglose) y medios de pago.
--   2. Es privado: solo entra quien está en after_party_members. Cada persona tiene un papel: registra, aprueba o paga.
--      El productor general del evento (backend) siempre aprueba. El cliente nunca entra: recibe su informe.
--   3. El libro: cada gasto con monto, quién lo pagó, categoría, proveedor, comprobante (foto con huella), comentario
--      y responsable. Nadie borra: se anula con motivo. Cada cambio queda en expense_history y en la bitácora interna.
--      Un gasto aprobado ya no se edita (se anula y se registra otro).
--   4. Reparto en partes iguales, montos exactos o porcentajes entre personas, la empresa y el cliente. Lo del cliente
--      es reembolsable y pide un motivo. Las partes suman exacto: los céntimos sobrantes van a la empresa.
--   5. Cuentas claras: saldos por persona y la sugerencia de menor número de pagos (el cliente siempre le paga a la
--      empresa). MANDO no mueve dinero: registra pagos hechos por fuera, con constancia. Incluye adelantos «por rendir».
--   6. Presupuesto contra real por rubro, proveedores (prometido, entregado, saldo y estrellas), retro de tres
--      preguntas enlazada a momentos y alertas, e informe al cliente (sin cuentas internas).
-- Este script no borra nada.

alter type log_kind add value if not exists 'after_party';

begin;

-- ---------------------------------------------------------------------------
-- 1 · Personalización por empresa
-- ---------------------------------------------------------------------------

create table if not exists after_party_settings (
  organization_id     uuid primary key references organizations(id) on delete cascade,
  enabled             boolean not null default false,
  currency            text not null default 'PEN' check (currency in ('PEN', 'USD')),
  igv_rate            numeric(5, 4) not null default 0.18 check (igv_rate between 0 and 0.5),
  auto_approve_below  numeric(12, 2) not null default 100 check (auto_approve_below >= 0),
  no_receipt_max      numeric(12, 2) not null default 50 check (no_receipt_max >= 0),
  close_hours         int not null default 72 check (close_hours between 1 and 720),
  categories          text[] not null default array[
    'Producción general', 'Permisos y seguros', 'Locación', 'Personal del evento', 'Seguridad y salud',
    'Limpieza y residuos', 'Escenario y estructuras', 'Audio', 'Iluminación', 'Pantallas y video', 'Energía',
    'Tecnología y comunicaciones', 'Ambientación y mobiliario', 'Alimentos e hidratación', 'Marca e impresos',
    'Registro y acreditación', 'Talento y contenido', 'Transporte y logística', 'Foto, video y transmisión',
    'Contingencias'] check (coalesce(array_length(categories, 1), 0) between 1 and 60),
  payment_methods     text[] not null default array['Transferencia', 'Yape', 'Plin', 'Efectivo', 'Tarjeta de la empresa']
                        check (coalesce(array_length(payment_methods, 1), 0) between 1 and 20),
  updated_by          uuid references profiles(id) on delete set null,
  updated_at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2 · El After Party de cada evento y quién está
-- ---------------------------------------------------------------------------

create table if not exists after_parties (
  event_id         uuid primary key references events(id) on delete cascade,
  status           text not null default 'abierto' check (status in ('abierto', 'cerrado')),
  opened_at        timestamptz not null default now(),
  deadline_at      timestamptz not null,
  expired_alerted  boolean not null default false,
  closed_at        timestamptz,
  closed_by        uuid references profiles(id) on delete set null,
  -- Copia de la configuración al abrir: cambiarla después no altera un cierre en curso.
  settings         jsonb not null default '{}'::jsonb
);

create table if not exists after_party_members (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references after_parties(event_id) on delete cascade,
  kind          text not null check (kind in ('persona', 'empresa', 'cliente')),
  profile_id    uuid references profiles(id) on delete set null,   -- vacío = freelance sin cuenta (o empresa/cliente)
  display_name  text not null check (length(trim(display_name)) between 1 and 80),
  phone         text check (phone is null or length(phone) <= 30),
  ap_role       text check (ap_role in ('registra', 'aprueba', 'paga')),
  access_token  uuid unique,                                        -- enlace privado del freelance: solo ve su saldo
  active        boolean not null default true,
  created_by    uuid references profiles(id) on delete set null,
  created_at    timestamptz not null default now(),
  check ((kind = 'persona') = (ap_role is not null)),
  check (kind = 'persona' or profile_id is null)
);
create unique index if not exists ap_members_profile_uq on after_party_members (event_id, profile_id) where profile_id is not null;
create unique index if not exists ap_members_kind_uq on after_party_members (event_id, kind) where kind in ('empresa', 'cliente');

-- ---------------------------------------------------------------------------
-- 3 · El libro, el reparto y el historial
-- ---------------------------------------------------------------------------

create table if not exists expenses (
  id                uuid primary key default gen_random_uuid(),
  event_id          uuid not null references after_parties(event_id) on delete cascade,
  number            int not null,
  amount            numeric(12, 2) not null check (amount > 0),
  currency          text not null default 'PEN' check (currency in ('PEN', 'USD')),
  fx_rate           numeric(10, 4) not null default 1 check (fx_rate > 0),
  amount_pen        numeric(12, 2) not null check (amount_pen > 0),
  igv_amount        numeric(12, 2) not null default 0 check (igv_amount >= 0),
  doc_type          text not null check (doc_type in ('factura', 'boleta', 'recibo_honorarios', 'ticket', 'sin_comprobante')),
  doc_number        text check (doc_number is null or length(doc_number) <= 40),
  ruc               text check (ruc is null or ruc ~ '^[0-9]{11}$'),
  declaration       boolean not null default false,               -- declaración jurada si no hay comprobante
  category          text not null,
  provider_id       uuid references providers(id) on delete set null,
  provider_name     text check (provider_name is null or length(provider_name) <= 120),
  paid_by           uuid not null references after_party_members(id),
  payment_method    text not null,
  responsible_id    uuid references profiles(id) on delete set null,   -- a quién se le asigna
  receipt_path      text,
  receipt_sha256    text check (receipt_sha256 is null or receipt_sha256 ~ '^[0-9a-f]{64}$'),
  comment           text check (comment is null or length(comment) <= 500),
  spent_at          timestamptz not null default now(),
  split_method      text not null default 'igual' check (split_method in ('igual', 'monto', 'porcentaje')),
  reimbursable      boolean not null default false,
  client_request_id uuid references client_requests(id) on delete set null,
  status            text not null default 'por_aprobar' check (status in ('por_aprobar', 'aprobado', 'observado', 'anulado')),
  review_note       text,
  reviewed_by       uuid references profiles(id) on delete set null,
  reviewed_at       timestamptz,
  void_reason       text,
  voided_by         uuid references profiles(id) on delete set null,
  voided_at         timestamptz,
  created_by        uuid not null references profiles(id),
  created_at        timestamptz not null default now(),             -- hora del servidor
  unique (event_id, number),
  check (doc_type = 'sin_comprobante' or receipt_path is not null),
  check (doc_type <> 'sin_comprobante' or declaration),
  check ((status = 'anulado') = (void_reason is not null))
);
create index if not exists expenses_event_idx on expenses (event_id, number desc);

create table if not exists expense_shares (
  expense_id  uuid not null references expenses(id) on delete cascade,
  member_id   uuid not null references after_party_members(id),
  value       numeric(12, 4) not null check (value >= 0),            -- 1 (igual), monto o porcentaje según el gasto
  amount      numeric(12, 2) not null check (amount >= 0),           -- en soles, ya cuadrado
  primary key (expense_id, member_id)
);

create table if not exists expense_history (
  id          bigint generated always as identity primary key,
  expense_id  uuid not null references expenses(id) on delete cascade,
  event_id    uuid not null references after_parties(event_id) on delete cascade,
  at          timestamptz not null default now(),
  actor_id    uuid references profiles(id) on delete set null,
  action      text not null check (action in ('creó', 'editó', 'aprobó', 'observó', 'anuló', 'aprobado solo')),
  before      jsonb,
  after       jsonb,
  reason      text
);
create index if not exists expense_history_idx on expense_history (expense_id, at);

-- Pagos hechos por fuera (y adelantos «por rendir»). MANDO solo los registra.
create table if not exists ap_payments (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references after_parties(event_id) on delete cascade,
  kind          text not null check (kind in ('pago', 'adelanto')),
  from_member   uuid not null references after_party_members(id),
  to_member     uuid not null references after_party_members(id),
  amount        numeric(12, 2) not null check (amount > 0),
  method        text not null,
  proof_path    text,
  proof_sha256  text check (proof_sha256 is null or proof_sha256 ~ '^[0-9a-f]{64}$'),
  note          text check (note is null or length(note) <= 300),
  paid_at       timestamptz not null default now(),
  created_by    uuid not null references profiles(id),
  confirmed_by  uuid references profiles(id) on delete set null,
  confirmed_at  timestamptz,
  void_reason   text,
  voided_by     uuid references profiles(id) on delete set null,
  voided_at     timestamptz,
  check (from_member <> to_member)
);
create index if not exists ap_payments_event_idx on ap_payments (event_id, paid_at desc);

-- ---------------------------------------------------------------------------
-- 4 · Proveedores, retro, informe y presupuesto por rubro
-- ---------------------------------------------------------------------------

create table if not exists provider_commitments (
  event_id       uuid not null references after_parties(event_id) on delete cascade,
  provider_id    uuid not null references providers(id) on delete cascade,
  promised       text check (promised is null or length(promised) <= 500),
  agreed_amount  numeric(12, 2) check (agreed_amount is null or agreed_amount >= 0),
  delivered      text not null default 'pendiente' check (delivered in ('pendiente', 'completo', 'parcial', 'no')),
  note           text check (note is null or length(note) <= 300),
  updated_by     uuid references profiles(id) on delete set null,
  updated_at     timestamptz not null default now(),
  primary key (event_id, provider_id)
);

create table if not exists provider_ratings (
  event_id     uuid not null references after_parties(event_id) on delete cascade,
  provider_id  uuid not null references providers(id) on delete cascade,
  profile_id   uuid not null references profiles(id) on delete cascade,
  stars        smallint not null check (stars between 1 and 5),
  comment      text check (comment is null or length(comment) <= 300),
  rehire       text not null default 'si' check (rehire in ('si', 'con_reparos', 'no')),
  updated_at   timestamptz not null default now(),
  primary key (event_id, provider_id, profile_id)
);

create table if not exists retro_answers (
  event_id    uuid not null references after_parties(event_id) on delete cascade,
  profile_id  uuid not null references profiles(id) on delete cascade,
  question    smallint not null check (question between 1 and 3),
  answer      text not null check (length(trim(answer)) between 1 and 800),
  moment_ids  uuid[] not null default '{}',
  alert_ids   uuid[] not null default '{}',
  updated_at  timestamptz not null default now(),
  primary key (event_id, profile_id, question)
);

create table if not exists closing_reports (
  id        uuid primary key default gen_random_uuid(),
  event_id  uuid not null references after_parties(event_id) on delete cascade,
  version   int not null,
  content   jsonb not null,
  sha256    text not null,
  sent_at   timestamptz not null default now(),
  sent_by   uuid references profiles(id) on delete set null,
  unique (event_id, version)
);

alter table event_budget_lines add column if not exists category text;

-- ---------------------------------------------------------------------------
-- 5 · Quién es quién dentro del After Party
-- ---------------------------------------------------------------------------

-- Mi papel: el backend del evento siempre aprueba; los demás, lo que diga su fila. Null = no está invitado.
create or replace function public._ap_role(p_event uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null or not exists (select 1 from after_parties where event_id = p_event) then null
    when public.is_event_backend(p_event) then 'aprueba'
    else (select ap_role from after_party_members
          where event_id = p_event and profile_id = auth.uid() and kind = 'persona' and active)
  end
$$;

create or replace function public._ap_my_member(p_event uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from after_party_members where event_id = p_event and profile_id = auth.uid() and active limit 1
$$;

create or replace function public._ap_kind_member(p_event uuid, p_kind text) returns uuid
language sql stable security definer set search_path = public as $$
  select id from after_party_members where event_id = p_event and kind = p_kind limit 1
$$;

-- ¿Puedo ver este gasto? Aprueba: todo. Paga: lo aprobado (y lo anulado, para cuadrar) más lo suyo.
-- Registra: lo que registró, lo que pagó, lo que tiene a su cargo y lo que se repartió con él.
create or replace function public._ap_sees_expense(p_expense uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare e expenses; v_role text; v_me uuid;
begin
  select * into e from expenses where id = p_expense;
  if not found then return false; end if;
  v_role := public._ap_role(e.event_id);
  if v_role is null then return false; end if;
  if v_role = 'aprueba' then return true; end if;
  v_me := public._ap_my_member(e.event_id);
  if e.created_by = auth.uid() or e.responsible_id = auth.uid() or e.paid_by = v_me
     or exists (select 1 from expense_shares s where s.expense_id = e.id and s.member_id = v_me and s.amount > 0) then
    return true;
  end if;
  return v_role = 'paga' and e.status in ('aprobado', 'anulado');
end $$;

create or replace function public._ap_sees_payment(p_payment uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare p ap_payments; v_role text; v_me uuid;
begin
  select * into p from ap_payments where id = p_payment;
  if not found then return false; end if;
  v_role := public._ap_role(p.event_id);
  if v_role in ('aprueba', 'paga') then return true; end if;
  if v_role is null then return false; end if;
  v_me := public._ap_my_member(p.event_id);
  return p.from_member = v_me or p.to_member = v_me or p.created_by = auth.uid();
end $$;

-- ---------------------------------------------------------------------------
-- 6 · Permisos por fila: se lee según el papel; nadie escribe directo (todo pasa por funciones)
-- ---------------------------------------------------------------------------

alter table after_party_settings enable row level security;
alter table after_parties enable row level security;
alter table after_party_members enable row level security;
alter table expenses enable row level security;
alter table expense_shares enable row level security;
alter table expense_history enable row level security;
alter table ap_payments enable row level security;
alter table provider_commitments enable row level security;
alter table provider_ratings enable row level security;
alter table retro_answers enable row level security;
alter table closing_reports enable row level security;

drop policy if exists ap_settings_read on after_party_settings;
create policy ap_settings_read on after_party_settings for select to authenticated using (public.is_org_member(organization_id));
drop policy if exists ap_read on after_parties;
create policy ap_read on after_parties for select to authenticated using (public._ap_role(event_id) is not null);
drop policy if exists ap_members_read on after_party_members;
create policy ap_members_read on after_party_members for select to authenticated using (public._ap_role(event_id) is not null);
drop policy if exists expenses_read on expenses;
create policy expenses_read on expenses for select to authenticated using (public._ap_sees_expense(id));
drop policy if exists expense_shares_read on expense_shares;
create policy expense_shares_read on expense_shares for select to authenticated using (public._ap_sees_expense(expense_id));
drop policy if exists expense_history_read on expense_history;
create policy expense_history_read on expense_history for select to authenticated using (public._ap_sees_expense(expense_id));
drop policy if exists ap_payments_read on ap_payments;
create policy ap_payments_read on ap_payments for select to authenticated using (public._ap_sees_payment(id));
drop policy if exists provider_commitments_read on provider_commitments;
create policy provider_commitments_read on provider_commitments for select to authenticated
  using (public._ap_role(event_id) in ('aprueba', 'paga'));
drop policy if exists provider_ratings_read on provider_ratings;
create policy provider_ratings_read on provider_ratings for select to authenticated
  using (profile_id = auth.uid() or public._ap_role(event_id) = 'aprueba');
drop policy if exists retro_answers_read on retro_answers;
create policy retro_answers_read on retro_answers for select to authenticated
  using (profile_id = auth.uid() or public._ap_role(event_id) = 'aprueba');
drop policy if exists closing_reports_read on closing_reports;
create policy closing_reports_read on closing_reports for select to authenticated using (public._ap_role(event_id) = 'aprueba');

revoke insert, update, delete, truncate on after_party_settings, after_parties, after_party_members, expenses, expense_shares,
  expense_history, ap_payments, provider_commitments, provider_ratings, retro_answers, closing_reports from anon, authenticated;
revoke select on after_party_settings, after_parties, after_party_members, expenses, expense_shares, expense_history, ap_payments,
  provider_commitments, provider_ratings, retro_answers, closing_reports from anon;
grant select on after_party_settings, after_parties, expenses, expense_shares, expense_history, ap_payments,
  provider_commitments, provider_ratings, retro_answers, closing_reports to authenticated;
-- El teléfono del freelance y su enlace privado no se leen de la tabla: solo los ve quien aprueba (por ap_summary).
revoke select on after_party_members from authenticated;
grant select (id, event_id, kind, profile_id, display_name, ap_role, active, created_by, created_at) on after_party_members to authenticated;

-- Nadie borra un gasto, un pago ni el historial, ni siquiera por fuera de las funciones.
create or replace function public._ap_no_delete() returns trigger
language plpgsql as $$
begin
  raise exception 'En After Party nada se borra: se anula con motivo.' using errcode = '42501';
end $$;
drop trigger if exists expenses_no_delete on expenses;
create trigger expenses_no_delete before delete on expenses for each row
  when (pg_trigger_depth() = 0) execute function public._ap_no_delete();
drop trigger if exists ap_payments_no_delete on ap_payments;
create trigger ap_payments_no_delete before delete on ap_payments for each row
  when (pg_trigger_depth() = 0) execute function public._ap_no_delete();
drop trigger if exists expense_history_no_change on expense_history;
create trigger expense_history_no_change before update or delete on expense_history for each row
  when (pg_trigger_depth() = 0) execute function public._ap_no_delete();

-- ---------------------------------------------------------------------------
-- 7 · Configuración y apertura
-- ---------------------------------------------------------------------------

create or replace function public.ap_save_settings(p_org uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cats text[];
  v_methods text[];
begin
  if p_org is null or not public.is_org_admin(p_org) then
    raise exception 'La configuración de After Party la cambia el productor general de la empresa.' using errcode = '42501';
  end if;
  if p ? 'categories' then
    select array_agg(distinct trim(x)) into v_cats from jsonb_array_elements_text(p->'categories') x where trim(x) <> '';
    if coalesce(array_length(v_cats, 1), 0) = 0 then raise exception 'Deja al menos una categoría.' using errcode = '22023'; end if;
  end if;
  if p ? 'payment_methods' then
    select array_agg(distinct trim(x)) into v_methods from jsonb_array_elements_text(p->'payment_methods') x where trim(x) <> '';
    if coalesce(array_length(v_methods, 1), 0) = 0 then raise exception 'Deja al menos un medio de pago.' using errcode = '22023'; end if;
  end if;
  insert into after_party_settings (organization_id) values (p_org) on conflict (organization_id) do nothing;
  update after_party_settings set
    enabled            = coalesce((p->>'enabled')::boolean, enabled),
    currency           = coalesce(p->>'currency', currency),
    igv_rate           = coalesce((p->>'igv_rate')::numeric, igv_rate),
    auto_approve_below = coalesce((p->>'auto_approve_below')::numeric, auto_approve_below),
    no_receipt_max     = coalesce((p->>'no_receipt_max')::numeric, no_receipt_max),
    close_hours        = coalesce((p->>'close_hours')::int, close_hours),
    categories         = coalesce(v_cats, categories),
    payment_methods    = coalesce(v_methods, payment_methods),
    updated_by = auth.uid(), updated_at = now()
  where organization_id = p_org;
end $$;

-- Abre el After Party de un evento cerrado. La llama el disparador al cerrar, o el backend a mano
-- (por ejemplo, si prendió el PLUS después de cerrar). Devuelve true si quedó abierto.
create or replace function public._ap_open(p_event uuid, p_actor uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  e events;
  s after_party_settings;
  v_brand text;
begin
  select * into e from events where id = p_event;
  if not found or e.status <> 'closed' then return false; end if;
  if exists (select 1 from after_parties where event_id = p_event) then return true; end if;
  select * into s from after_party_settings where organization_id = e.organization_id;
  if not found or not s.enabled then return false; end if;
  select coalesce(nullif(trim(brand_name), ''), name) into v_brand from organizations where id = e.organization_id;

  insert into after_parties (event_id, deadline_at, settings)
  values (p_event, now() + make_interval(hours => s.close_hours),
          jsonb_build_object('currency', s.currency, 'igv_rate', s.igv_rate, 'auto_approve_below', s.auto_approve_below,
                             'no_receipt_max', s.no_receipt_max, 'close_hours', s.close_hours,
                             'categories', to_jsonb(s.categories), 'payment_methods', to_jsonb(s.payment_methods)));
  insert into after_party_members (event_id, kind, display_name, created_by)
  values (p_event, 'empresa', left(coalesce(v_brand, 'La productora'), 80), p_actor),
         (p_event, 'cliente', left(coalesce(nullif(trim(e.client_name), ''), 'Cliente'), 80), p_actor);
  -- El equipo del evento entra solo: el backend aprueba, la producción registra. El cliente (viewer) no entra.
  insert into after_party_members (event_id, kind, profile_id, display_name, ap_role, created_by)
  select p_event, 'persona', m.profile_id, left(coalesce(nullif(trim(p.full_name), ''), 'Sin nombre'), 80),
         case when m.role = 'backend' then 'aprueba' else 'registra' end, p_actor
  from event_members m join profiles p on p.id = m.profile_id
  where m.event_id = p_event and m.role in ('producer', 'backend')
  on conflict do nothing;
  perform public._log(p_event, 'after_party', 'Se abrió el After Party: cuentas del evento en curso.', 1,
                      'after_party', p_event, jsonb_build_object('deadline_at', now() + make_interval(hours => s.close_hours)), false, p_actor);
  return true;
end $$;

create or replace function public._ap_on_event_closed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'closed' and old.status is distinct from 'closed' then
    perform public._ap_open(new.id, auth.uid());
  end if;
  return new;
end $$;
drop trigger if exists events_after_party on events;
create trigger events_after_party after update of status on events for each row execute function public._ap_on_event_closed();

create or replace function public.ap_open(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_status event_status; v_org uuid;
begin
  if p_event is null or not public.is_event_backend(p_event) then
    raise exception 'El After Party lo abre el productor general del evento.' using errcode = '42501';
  end if;
  select status, organization_id into v_status, v_org from events where id = p_event;
  if v_status <> 'closed' then
    raise exception 'El After Party se abre cuando el evento termina.' using errcode = '22023';
  end if;
  if not coalesce((select enabled from after_party_settings where organization_id = v_org), false) then
    raise exception 'After Party es un PLUS: actívalo primero en la configuración de tu empresa.' using errcode = '22023';
  end if;
  perform public._ap_open(p_event, auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- 8 · Equipo del After Party
-- ---------------------------------------------------------------------------

create or replace function public._ap_require(p_event uuid, p_roles text[], p_message text) returns text
language plpgsql security definer set search_path = public as $$
declare v_role text := public._ap_role(p_event);
begin
  if v_role is null or not (v_role = any (p_roles)) then
    raise exception '%', p_message using errcode = '42501';
  end if;
  if (select status from after_parties where event_id = p_event) = 'cerrado' then
    raise exception 'Este After Party ya se cerró: queda como archivo, sin cambios.' using errcode = '22023';
  end if;
  return v_role;
end $$;

-- Invita a alguien (con cuenta: perfil de la organización o del evento; sin cuenta: nombre y celular, recibe enlace).
create or replace function public.ap_add_member(
  p_event uuid, p_profile uuid, p_name text, p_phone text, p_role text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_org uuid;
  v_name text := nullif(trim(coalesce(p_name, '')), '');
  v_id uuid;
begin
  perform public._ap_require(p_event, array['aprueba'], 'Al After Party invita quien aprueba.');
  if p_role not in ('registra', 'aprueba', 'paga') then
    raise exception 'El papel es registra, aprueba o paga.' using errcode = '22023';
  end if;
  select organization_id into v_org from events where id = p_event;
  if p_profile is not null then
    if not exists (select 1 from organization_members where organization_id = v_org and profile_id = p_profile)
       and not exists (select 1 from event_members where event_id = p_event and profile_id = p_profile and role <> 'viewer') then
      raise exception 'Solo entra gente de tu empresa o del equipo del evento. El cliente recibe su informe aparte.' using errcode = '22023';
    end if;
    select coalesce(v_name, full_name) into v_name from profiles where id = p_profile;
    insert into after_party_members (event_id, kind, profile_id, display_name, ap_role, created_by)
    values (p_event, 'persona', p_profile, left(coalesce(v_name, 'Sin nombre'), 80), p_role, v_me)
    on conflict (event_id, profile_id) where profile_id is not null
      do update set ap_role = excluded.ap_role, active = true
    returning id into v_id;
  else
    if v_name is null then raise exception 'Escribe el nombre de la persona.' using errcode = '22023'; end if;
    insert into after_party_members (event_id, kind, display_name, phone, ap_role, access_token, created_by)
    values (p_event, 'persona', left(v_name, 80), nullif(trim(coalesce(p_phone, '')), ''), 'registra', gen_random_uuid(), v_me)
    returning id into v_id;
  end if;
  perform public._log(p_event, 'after_party', format('%s sumó a %s al After Party (%s).', public._actor_name(v_me), v_name, p_role),
                      1, 'after_party_member', v_id, '{}'::jsonb, false, v_me);
  return v_id;
end $$;

create or replace function public.ap_set_member(p_member uuid, p_role text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare m after_party_members;
begin
  select * into m from after_party_members where id = p_member;
  if not found or m.kind <> 'persona' then raise exception 'Esa persona no está en el After Party.' using errcode = '22023'; end if;
  perform public._ap_require(m.event_id, array['aprueba'], 'Los papeles los cambia quien aprueba.');
  if p_role is not null and p_role not in ('registra', 'aprueba', 'paga') then
    raise exception 'El papel es registra, aprueba o paga.' using errcode = '22023';
  end if;
  if m.profile_id = auth.uid() and (coalesce(p_active, true) = false or coalesce(p_role, m.ap_role) <> 'aprueba')
     and not public.is_event_backend(m.event_id) then
    raise exception 'No puedes quitarte tú mismo el papel de aprobar.' using errcode = '22023';
  end if;
  update after_party_members set ap_role = coalesce(p_role, ap_role), active = coalesce(p_active, active) where id = p_member;
end $$;

-- ---------------------------------------------------------------------------
-- 9 · Gastos
-- ---------------------------------------------------------------------------

-- Reparte el monto en soles entre los miembros, según el método. Las partes suman exacto; el sobrante va a la empresa
-- si participa, si no al primero. p_shares: [{member, value}].
create or replace function public._ap_compute_shares(p_event uuid, p_total numeric, p_method text, p_shares jsonb)
returns table (member_id uuid, value numeric, amount numeric)
language plpgsql volatile security definer set search_path = public as $$
declare
  v_sum numeric := 0;
  v_count int;
  v_empresa uuid := public._ap_kind_member(p_event, 'empresa');
  v_rest numeric;
  v_target uuid;
begin
  create temp table if not exists _ap_sh (mid uuid primary key, val numeric, amt numeric) on commit drop;
  delete from _ap_sh;
  insert into _ap_sh (mid, val)
  select (x->>'member')::uuid, coalesce((x->>'value')::numeric, 1)
  from jsonb_array_elements(coalesce(p_shares, '[]'::jsonb)) x
  on conflict (mid) do update set val = _ap_sh.val + excluded.val;
  delete from _ap_sh where _ap_sh.val <= 0;
  select count(*), coalesce(sum(_ap_sh.val), 0) into v_count, v_sum from _ap_sh;
  if v_count = 0 then raise exception 'Elige entre quiénes se reparte el gasto.' using errcode = '22023'; end if;
  if exists (select 1 from _ap_sh s where not exists (
      select 1 from after_party_members m where m.id = s.mid and m.event_id = p_event and m.active)) then
    raise exception 'Alguien del reparto no está en este After Party.' using errcode = '22023';
  end if;
  if p_method = 'igual' then
    update _ap_sh set val = 1, amt = floor(p_total * 100 / v_count) / 100;
  elsif p_method = 'porcentaje' then
    if abs(v_sum - 100) > 0.01 then
      raise exception 'Los porcentajes suman % y deben sumar 100.', round(v_sum, 2) using errcode = '22023';
    end if;
    update _ap_sh set amt = floor(p_total * _ap_sh.val) / 100;
  elsif p_method = 'monto' then
    if abs(v_sum - p_total) > 0.009 then
      raise exception 'Los montos suman % y el gasto es %.', round(v_sum, 2), p_total using errcode = '22023';
    end if;
    update _ap_sh set amt = round(_ap_sh.val, 2);
  else
    raise exception 'El reparto es en partes iguales, montos o porcentajes.' using errcode = '22023';
  end if;
  select p_total - coalesce(sum(_ap_sh.amt), 0) into v_rest from _ap_sh;
  if v_rest <> 0 then
    v_target := case when exists (select 1 from _ap_sh where _ap_sh.mid = v_empresa) then v_empresa
                     else (select _ap_sh.mid from _ap_sh order by _ap_sh.amt desc, _ap_sh.mid limit 1) end;
    update _ap_sh set amt = _ap_sh.amt + v_rest where _ap_sh.mid = v_target;
  end if;
  return query select s.mid, s.val, s.amt from _ap_sh s;
end $$;

create or replace function public._ap_expense_json(p_expense uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(e) - 'created_at' || jsonb_build_object('shares',
    coalesce((select jsonb_agg(jsonb_build_object('member', s.member_id, 'value', s.value, 'amount', s.amount) order by s.member_id)
              from expense_shares s where s.expense_id = e.id), '[]'::jsonb))
  from expenses e where e.id = p_expense
$$;

-- Valida y guarda los datos de un gasto (nuevo o editado). Devuelve el id.
create or replace function public._ap_write_expense(p_event uuid, p_expense uuid, p jsonb, v_role text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  ap after_parties;
  v_me uuid := auth.uid();
  v_my_member uuid := public._ap_my_member(p_event);
  v_empresa uuid := public._ap_kind_member(p_event, 'empresa');
  v_cliente uuid := public._ap_kind_member(p_event, 'cliente');
  v_amount numeric := round(coalesce((p->>'amount')::numeric, 0), 2);
  v_currency text := coalesce(nullif(p->>'currency', ''), 'PEN');
  v_fx numeric := case when coalesce(nullif(p->>'currency', ''), 'PEN') = 'PEN' then 1 else (p->>'fx_rate')::numeric end;
  v_pen numeric;
  v_doc text := coalesce(nullif(p->>'doc_type', ''), 'boleta');
  v_igv numeric;
  v_rate numeric;
  v_category text := trim(coalesce(p->>'category', ''));
  v_method text := trim(coalesce(p->>'payment_method', ''));
  v_paid_by uuid := coalesce(nullif(p->>'paid_by', '')::uuid, v_my_member);
  v_provider uuid := nullif(p->>'provider_id', '')::uuid;
  v_responsible uuid := coalesce(nullif(p->>'responsible_id', '')::uuid, v_me);
  v_split text := coalesce(nullif(p->>'split_method', ''), 'igual');
  v_request uuid := nullif(p->>'client_request_id', '')::uuid;
  v_comment text := nullif(trim(coalesce(p->>'comment', '')), '');
  v_receipt text := nullif(p->>'receipt_path', '');
  v_cliente_share numeric;
  v_id uuid := p_expense;
  v_org uuid;
begin
  select * into ap from after_parties where event_id = p_event;
  v_rate := coalesce((ap.settings->>'igv_rate')::numeric, 0.18);
  if v_amount <= 0 then raise exception 'Escribe el monto del gasto.' using errcode = '22023'; end if;
  if v_currency not in ('PEN', 'USD') then raise exception 'La moneda es soles o dólares.' using errcode = '22023'; end if;
  if v_fx is null or v_fx <= 0 then raise exception 'Para dólares, escribe el tipo de cambio del día.' using errcode = '22023'; end if;
  v_pen := round(v_amount * v_fx, 2);
  if not (ap.settings->'categories') ? v_category then
    raise exception 'Elige una categoría de la lista de tu empresa.' using errcode = '22023';
  end if;
  if not (ap.settings->'payment_methods') ? v_method then
    raise exception 'Elige un medio de pago aceptado por tu empresa.' using errcode = '22023';
  end if;
  if v_doc not in ('factura', 'boleta', 'recibo_honorarios', 'ticket', 'sin_comprobante') then
    raise exception 'El comprobante es factura, boleta, recibo por honorarios, ticket o sin comprobante.' using errcode = '22023';
  end if;
  if v_doc = 'sin_comprobante' then
    if v_pen > coalesce((ap.settings->>'no_receipt_max')::numeric, 50) then
      raise exception 'Sin comprobante se aceptan gastos hasta S/ %.', (ap.settings->>'no_receipt_max') using errcode = '22023';
    end if;
    if not coalesce((p->>'declaration')::boolean, false) or v_comment is null then
      raise exception 'Sin comprobante: marca la declaración y explica el gasto en el comentario.' using errcode = '22023';
    end if;
  elsif v_receipt is null then
    raise exception 'Toma la foto del comprobante.' using errcode = '22023';
  end if;
  if v_receipt is not null and split_part(v_receipt, '/', 1) <> p_event::text then
    raise exception 'El comprobante no es de este evento.' using errcode = '22023';
  end if;
  v_igv := case when v_doc = 'factura' then coalesce(round((p->>'igv_amount')::numeric, 2), round(v_pen * v_rate / (1 + v_rate), 2)) else 0 end;
  if v_igv > v_pen then raise exception 'El IGV no puede ser mayor que el monto.' using errcode = '22023'; end if;
  -- Quién pagó: uno mismo o la empresa; por otra persona solo registra quien aprueba.
  if not exists (select 1 from after_party_members where id = v_paid_by and event_id = p_event and active and kind <> 'cliente') then
    raise exception 'Elige quién pagó (una persona del After Party o la empresa).' using errcode = '22023';
  end if;
  if v_role <> 'aprueba' and v_paid_by is distinct from v_my_member and v_paid_by is distinct from v_empresa then
    raise exception 'Solo registras lo que pagaste tú o la empresa. Lo de otra persona lo registra ella o quien aprueba.' using errcode = '42501';
  end if;
  select organization_id into v_org from events where id = p_event;
  if v_provider is not null and not exists (select 1 from providers where id = v_provider and organization_id = v_org) then
    raise exception 'Ese proveedor no es de tu empresa.' using errcode = '22023';
  end if;
  if v_request is not null and not exists (select 1 from client_requests where id = v_request and event_id = p_event) then
    raise exception 'Ese pedido del cliente no es de este evento.' using errcode = '22023';
  end if;

  if v_id is null then
    insert into expenses (event_id, number, amount, currency, fx_rate, amount_pen, igv_amount, doc_type, doc_number, ruc, declaration,
                          category, provider_id, provider_name, paid_by, payment_method, responsible_id, receipt_path, receipt_sha256,
                          comment, spent_at, split_method, client_request_id, created_by)
    values (p_event, coalesce((select max(number) from expenses where event_id = p_event), 0) + 1,
            v_amount, v_currency, v_fx, v_pen, v_igv, v_doc, nullif(trim(coalesce(p->>'doc_number', '')), ''),
            nullif(regexp_replace(coalesce(p->>'ruc', ''), '\D', '', 'g'), ''), v_doc = 'sin_comprobante', v_category, v_provider,
            nullif(trim(coalesce(p->>'provider_name', '')), ''), v_paid_by, v_method, v_responsible, v_receipt,
            nullif(p->>'receipt_sha256', ''), v_comment, coalesce(nullif(p->>'spent_at', '')::timestamptz, now()), v_split, v_request, v_me)
    returning id into v_id;
  else
    update expenses set amount = v_amount, currency = v_currency, fx_rate = v_fx, amount_pen = v_pen, igv_amount = v_igv,
      doc_type = v_doc, doc_number = nullif(trim(coalesce(p->>'doc_number', '')), ''),
      ruc = nullif(regexp_replace(coalesce(p->>'ruc', ''), '\D', '', 'g'), ''), declaration = v_doc = 'sin_comprobante',
      category = v_category, provider_id = v_provider, provider_name = nullif(trim(coalesce(p->>'provider_name', '')), ''),
      paid_by = v_paid_by, payment_method = v_method, responsible_id = v_responsible,
      receipt_path = coalesce(v_receipt, receipt_path), receipt_sha256 = coalesce(nullif(p->>'receipt_sha256', ''), receipt_sha256),
      comment = v_comment, spent_at = coalesce(nullif(p->>'spent_at', '')::timestamptz, spent_at), split_method = v_split,
      client_request_id = v_request
    where id = v_id;
    delete from expense_shares where expense_id = v_id;
  end if;

  insert into expense_shares (expense_id, member_id, value, amount)
  select v_id, c.member_id, c.value, c.amount
  from public._ap_compute_shares(p_event, v_pen, v_split,
         coalesce(p->'shares', jsonb_build_array(jsonb_build_object('member', v_empresa, 'value', 1)))) c;

  -- Lo del cliente es reembolsable y necesita un motivo.
  select coalesce(sum(amount), 0) into v_cliente_share from expense_shares where expense_id = v_id and member_id = v_cliente;
  if v_cliente_share > 0 and v_request is null and v_comment is null then
    raise exception 'Lo que paga el cliente necesita un motivo: elige su pedido o explica el gasto en el comentario.' using errcode = '22023';
  end if;
  update expenses set reimbursable = v_cliente_share > 0 where id = v_id;
  return v_id;
end $$;

-- Registrar un gasto (meta: menos de 30 segundos). p: monto, moneda, categoría, comprobante, reparto, etc.
create or replace function public.ap_add_expense(p_event uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_role text := public._ap_require(p_event, array['registra', 'aprueba', 'paga'], 'No estás en el After Party de este evento.');
  ap after_parties;
  v_id uuid;
  e expenses;
  v_auto boolean;
begin
  select * into ap from after_parties where event_id = p_event;
  perform public._ap_check_deadline(p_event);
  v_id := public._ap_write_expense(p_event, null, p, v_role);
  select * into e from expenses where id = v_id;
  -- Quien aprueba no se espera a sí mismo. Lo chico con comprobante se aprueba solo (dentro del plazo).
  v_auto := v_role <> 'aprueba' and e.doc_type <> 'sin_comprobante' and now() <= ap.deadline_at
            and e.amount_pen < coalesce((ap.settings->>'auto_approve_below')::numeric, 0);
  if v_role = 'aprueba' or v_auto then
    update expenses set status = 'aprobado', reviewed_by = case when v_auto then null else auth.uid() end, reviewed_at = now()
    where id = v_id;
  end if;
  insert into expense_history (expense_id, event_id, actor_id, action, after)
  values (v_id, p_event, auth.uid(), 'creó', public._ap_expense_json(v_id));
  if v_auto then
    insert into expense_history (expense_id, event_id, actor_id, action, reason)
    values (v_id, p_event, null, 'aprobado solo', format('Menos de S/ %s con comprobante.', ap.settings->>'auto_approve_below'));
  end if;
  perform public._log(p_event, 'after_party',
    format('%s registró el gasto #%s: %s S/ %s.', public._actor_name(auth.uid()), e.number, e.category, to_char(e.amount_pen, 'FM999G999G990D00')),
    1, 'expense', v_id, jsonb_build_object('number', e.number, 'amount_pen', e.amount_pen), false, auth.uid());
  return v_id;
end $$;

-- Editar: solo lo que aún no se aprobó, quien lo registró o quien aprueba. Pide motivo; queda el antes y el después.
create or replace function public.ap_edit_expense(p_expense uuid, p jsonb, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare
  e expenses;
  v_role text;
  v_before jsonb;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into e from expenses where id = p_expense;
  if not found then raise exception 'Ese gasto no existe.' using errcode = '22023'; end if;
  v_role := public._ap_require(e.event_id, array['registra', 'aprueba', 'paga'], 'No estás en el After Party de este evento.');
  if e.status not in ('por_aprobar', 'observado') then
    raise exception 'Un gasto aprobado o anulado ya no se edita: anúlalo con motivo y registra uno nuevo.' using errcode = '22023';
  end if;
  if e.created_by <> auth.uid() and v_role <> 'aprueba' then
    raise exception 'Lo edita quien lo registró o quien aprueba.' using errcode = '42501';
  end if;
  if v_reason is null then raise exception 'Escribe por qué cambias el gasto.' using errcode = '22023'; end if;
  v_before := public._ap_expense_json(p_expense);
  perform public._ap_write_expense(e.event_id, p_expense, p, v_role);
  update expenses set status = case when v_role = 'aprueba' then 'aprobado' else 'por_aprobar' end,
    reviewed_by = case when v_role = 'aprueba' then auth.uid() end, reviewed_at = case when v_role = 'aprueba' then now() end
  where id = p_expense;
  insert into expense_history (expense_id, event_id, actor_id, action, before, after, reason)
  values (p_expense, e.event_id, auth.uid(), 'editó', v_before, public._ap_expense_json(p_expense), v_reason);
  perform public._log(e.event_id, 'after_party', format('%s editó el gasto #%s: %s', public._actor_name(auth.uid()), e.number, v_reason),
                      1, 'expense', p_expense, '{}'::jsonb, false, auth.uid());
end $$;

create or replace function public.ap_review_expense(p_expense uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare e expenses; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  select * into e from expenses where id = p_expense;
  if not found then raise exception 'Ese gasto no existe.' using errcode = '22023'; end if;
  perform public._ap_require(e.event_id, array['aprueba'], 'Los gastos los aprueba quien tiene ese papel.');
  if e.status not in ('por_aprobar', 'observado') then
    raise exception 'Ese gasto ya está %.', replace(e.status, '_', ' ') using errcode = '22023';
  end if;
  if not coalesce(p_approve, false) and v_note is null then
    raise exception 'Escribe qué hay que corregir.' using errcode = '22023';
  end if;
  update expenses set status = case when p_approve then 'aprobado' else 'observado' end, review_note = v_note,
    reviewed_by = auth.uid(), reviewed_at = now() where id = p_expense;
  insert into expense_history (expense_id, event_id, actor_id, action, reason)
  values (p_expense, e.event_id, auth.uid(), case when p_approve then 'aprobó' else 'observó' end, v_note);
  perform public._log(e.event_id, 'after_party',
    format('%s %s el gasto #%s.', public._actor_name(auth.uid()), case when p_approve then 'aprobó' else 'observó' end, e.number),
    1, 'expense', p_expense, '{}'::jsonb, false, auth.uid());
end $$;

-- Anular (nunca borrar): quien lo registró mientras no esté aprobado, o quien aprueba siempre.
create or replace function public.ap_void_expense(p_expense uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare e expenses; v_role text; v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into e from expenses where id = p_expense;
  if not found then raise exception 'Ese gasto no existe.' using errcode = '22023'; end if;
  v_role := public._ap_require(e.event_id, array['registra', 'aprueba', 'paga'], 'No estás en el After Party de este evento.');
  if e.status = 'anulado' then raise exception 'Ese gasto ya está anulado.' using errcode = '22023'; end if;
  if v_role <> 'aprueba' and (e.created_by <> auth.uid() or e.status = 'aprobado') then
    raise exception 'Un gasto aprobado lo anula quien aprueba.' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) < 5 then raise exception 'Escribe el motivo de la anulación.' using errcode = '22023'; end if;
  update expenses set status = 'anulado', void_reason = v_reason, voided_by = auth.uid(), voided_at = now() where id = p_expense;
  insert into expense_history (expense_id, event_id, actor_id, action, reason)
  values (p_expense, e.event_id, auth.uid(), 'anuló', v_reason);
  perform public._log(e.event_id, 'after_party', format('%s anuló el gasto #%s: %s', public._actor_name(auth.uid()), e.number, v_reason),
                      2, 'expense', p_expense, '{}'::jsonb, false, auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- 10 · Cuentas claras
-- ---------------------------------------------------------------------------

-- Saldo de cada miembro: positivo = le deben; negativo = debe. Cuenta solo lo aprobado y los pagos no anulados.
create or replace function public._ap_balances(p_event uuid) returns table (member_id uuid, balance numeric)
language sql stable security definer set search_path = public as $$
  select m.id, coalesce(sum(x.delta), 0)::numeric(12, 2)
  from after_party_members m
  left join (
    select e.paid_by as member_id, e.amount_pen as delta from expenses e where e.event_id = p_event and e.status = 'aprobado'
    union all
    select s.member_id, -s.amount from expense_shares s join expenses e on e.id = s.expense_id
      where e.event_id = p_event and e.status = 'aprobado'
    union all
    select p.from_member, p.amount from ap_payments p where p.event_id = p_event and p.void_reason is null
    union all
    select p.to_member, -p.amount from ap_payments p where p.event_id = p_event and p.void_reason is null
  ) x on x.member_id = m.id
  where m.event_id = p_event
  group by m.id
$$;

-- El menor número de pagos: primero el cliente le paga a la empresa; después, quien más debe le paga a quien más le deben.
create or replace function public._ap_suggest(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_ids uuid[];
  v_bal numeric[];
  v_cliente uuid := public._ap_kind_member(p_event, 'cliente');
  v_empresa uuid := public._ap_kind_member(p_event, 'empresa');
  v_out jsonb := '[]'::jsonb;
  i int; d int; c int; v_amt numeric; v_guard int := 0;
begin
  select array_agg(b.member_id order by b.member_id), array_agg(b.balance order by b.member_id) into v_ids, v_bal
  from public._ap_balances(p_event) b;
  if v_ids is null then return v_out; end if;
  i := array_position(v_ids, v_cliente);
  c := array_position(v_ids, v_empresa);
  if i is not null and c is not null and v_bal[i] < 0 then
    v_out := v_out || jsonb_build_object('from', v_cliente, 'to', v_empresa, 'amount', -v_bal[i]);
    v_bal[c] := v_bal[c] + v_bal[i];
    v_bal[i] := 0;
  end if;
  loop
    v_guard := v_guard + 1;
    exit when v_guard > 500;
    d := null; c := null;
    for i in 1 .. array_length(v_ids, 1) loop
      if v_bal[i] < -0.004 and (d is null or v_bal[i] < v_bal[d]) then d := i; end if;
      if v_bal[i] > 0.004 and (c is null or v_bal[i] > v_bal[c]) then c := i; end if;
    end loop;
    exit when d is null or c is null;
    v_amt := least(-v_bal[d], v_bal[c]);
    v_out := v_out || jsonb_build_object('from', v_ids[d], 'to', v_ids[c], 'amount', round(v_amt, 2));
    v_bal[d] := v_bal[d] + v_amt;
    v_bal[c] := v_bal[c] - v_amt;
  end loop;
  return v_out;
end $$;

-- Registrar un pago hecho por fuera (o un adelanto «por rendir»). Constancia obligatoria salvo en efectivo (nota).
create or replace function public.ap_record_payment(
  p_event uuid, p_kind text, p_from uuid, p_to uuid, p_amount numeric, p_method text,
  p_proof_path text, p_proof_sha256 text, p_note text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_role text := public._ap_require(p_event, array['registra', 'aprueba', 'paga'], 'No estás en el After Party de este evento.');
  ap after_parties;
  v_me_member uuid := public._ap_my_member(p_event);
  f after_party_members;
  t after_party_members;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  v_id uuid;
begin
  select * into ap from after_parties where event_id = p_event;
  select * into f from after_party_members where id = p_from and event_id = p_event;
  select * into t from after_party_members where id = p_to and event_id = p_event;
  if f.id is null or t.id is null or f.id = t.id then
    raise exception 'Elige quién paga y quién recibe.' using errcode = '22023';
  end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Escribe el monto del pago.' using errcode = '22023'; end if;
  if not (ap.settings->'payment_methods') ? coalesce(p_method, '') then
    raise exception 'Elige un medio de pago aceptado por tu empresa.' using errcode = '22023';
  end if;
  if p_kind = 'adelanto' then
    if f.kind <> 'empresa' or t.kind <> 'persona' or v_role not in ('aprueba', 'paga') then
      raise exception 'Un adelanto lo da la empresa a una persona, y lo registra quien paga o aprueba.' using errcode = '42501';
    end if;
  elsif p_kind = 'pago' then
    if not (f.id = v_me_member or (f.kind in ('empresa', 'cliente') and v_role in ('aprueba', 'paga')) or v_role = 'aprueba') then
      raise exception 'Registras los pagos que haces tú. Los de la empresa o el cliente, quien paga o aprueba.' using errcode = '42501';
    end if;
  else
    raise exception 'Es un pago o un adelanto.' using errcode = '22023';
  end if;
  if nullif(p_proof_path, '') is null and not (lower(p_method) = 'efectivo' and v_note is not null) then
    raise exception 'Sube la constancia del pago (en efectivo basta una nota de quién recibió).' using errcode = '22023';
  end if;
  if nullif(p_proof_path, '') is not null and split_part(p_proof_path, '/', 1) <> p_event::text then
    raise exception 'La constancia no es de este evento.' using errcode = '22023';
  end if;
  insert into ap_payments (event_id, kind, from_member, to_member, amount, method, proof_path, proof_sha256, note, created_by)
  values (p_event, p_kind, p_from, p_to, round(p_amount, 2), p_method, nullif(p_proof_path, ''), nullif(p_proof_sha256, ''), v_note, auth.uid())
  returning id into v_id;
  perform public._log(p_event, 'after_party',
    format('%s registró %s: %s → %s S/ %s.', public._actor_name(auth.uid()), case when p_kind = 'adelanto' then 'un adelanto' else 'un pago' end,
           f.display_name, t.display_name, to_char(round(p_amount, 2), 'FM999G999G990D00')),
    1, 'ap_payment', v_id, '{}'::jsonb, false, auth.uid());
  return v_id;
end $$;

-- Quien recibe confirma (si recibe la empresa o el cliente, quien paga o aprueba).
create or replace function public.ap_confirm_payment(p_payment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p ap_payments; t after_party_members; v_role text;
begin
  select * into p from ap_payments where id = p_payment;
  if not found or p.void_reason is not null then raise exception 'Ese pago no existe o está anulado.' using errcode = '22023'; end if;
  v_role := public._ap_require(p.event_id, array['registra', 'aprueba', 'paga'], 'No estás en el After Party de este evento.');
  select * into t from after_party_members where id = p.to_member;
  if not (t.profile_id = auth.uid() or (t.kind <> 'persona' and v_role in ('aprueba', 'paga'))) then
    raise exception 'El pago lo confirma quien lo recibe.' using errcode = '42501';
  end if;
  update ap_payments set confirmed_by = auth.uid(), confirmed_at = now() where id = p_payment and confirmed_at is null;
end $$;

create or replace function public.ap_void_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare p ap_payments; v_role text; v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into p from ap_payments where id = p_payment;
  if not found or p.void_reason is not null then raise exception 'Ese pago no existe o ya está anulado.' using errcode = '22023'; end if;
  v_role := public._ap_require(p.event_id, array['registra', 'aprueba', 'paga'], 'No estás en el After Party de este evento.');
  if v_role <> 'aprueba' and (p.created_by <> auth.uid() or p.confirmed_at is not null) then
    raise exception 'Un pago confirmado lo anula quien aprueba.' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) < 5 then raise exception 'Escribe el motivo de la anulación.' using errcode = '22023'; end if;
  update ap_payments set void_reason = v_reason, voided_by = auth.uid(), voided_at = now() where id = p_payment;
  perform public._log(p.event_id, 'after_party', format('%s anuló un pago: %s', public._actor_name(auth.uid()), v_reason),
                      2, 'ap_payment', p_payment, '{}'::jsonb, false, auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- 11 · Plazo, semáforo y resumen
-- ---------------------------------------------------------------------------

-- Si venció el plazo, una sola alerta roja al productor general (nunca la ve el cliente).
create or replace function public._ap_check_deadline(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare ap after_parties; v_alert uuid;
begin
  select * into ap from after_parties where event_id = p_event for update;
  if not found or ap.status = 'cerrado' or ap.expired_alerted or now() <= ap.deadline_at then return; end if;
  v_alert := public._raise_alert(p_event, 4, 'after_party_deadline', 'After Party: venció el plazo para cerrar cuentas',
    'Desde ahora todo gasto nuevo necesita aprobación. Cierra los saldos y envía el informe al cliente.', 'after_party', p_event, null);
  update alerts set visible_to_viewer = false where id = v_alert;
  update after_parties set expired_alerted = true where event_id = p_event;
end $$;

create or replace function public._ap_lights(p_event uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'saldos_en_cero', not exists (select 1 from public._ap_balances(p_event) b where abs(b.balance) >= 0.01),
    'nada_por_aprobar', not exists (select 1 from expenses where event_id = p_event and status in ('por_aprobar', 'observado')),
    'pagos_con_constancia', not exists (select 1 from ap_payments where event_id = p_event and void_reason is null
                                        and kind = 'pago' and proof_path is null and lower(method) <> 'efectivo'),
    'retro_completa', not exists (
      select 1 from after_party_members m where m.event_id = p_event and m.kind = 'persona' and m.active and m.profile_id is not null
        and (select count(*) from retro_answers r where r.event_id = p_event and r.profile_id = m.profile_id) < 3
        and m.ap_role = 'aprueba'),
    'hay_gastos', exists (select 1 from expenses where event_id = p_event and status = 'aprobado'))
$$;

-- Todo lo que ve una persona en el After Party, en una sola lectura. Lo de cada quien según su papel.
create or replace function public.ap_summary(p_event uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_role text := public._ap_role(p_event);
  v_me uuid;
  ap after_parties;
  v_full boolean;
  v_bal jsonb;
  v_sugg jsonb;
begin
  if v_role is null then
    return jsonb_build_object('open', exists (select 1 from after_parties where event_id = p_event), 'role', null,
      'enabled', coalesce((select s.enabled from after_party_settings s join events e on e.organization_id = s.organization_id
                           where e.id = p_event), false));
  end if;
  perform public._ap_check_deadline(p_event);
  select * into ap from after_parties where event_id = p_event;
  v_me := public._ap_my_member(p_event);
  v_full := v_role in ('aprueba', 'paga');
  select coalesce(jsonb_agg(jsonb_build_object('member', b.member_id, 'balance', b.balance)), '[]'::jsonb) into v_bal
  from public._ap_balances(p_event) b where v_full or b.member_id = v_me;
  select coalesce(jsonb_agg(x), '[]'::jsonb) into v_sugg
  from jsonb_array_elements(public._ap_suggest(p_event)) x
  where v_full or (x->>'from')::uuid = v_me or (x->>'to')::uuid = v_me;
  return jsonb_build_object(
    'open', true,
    'role', v_role,
    'me', v_me,
    'status', ap.status,
    'opened_at', ap.opened_at,
    'deadline_at', ap.deadline_at,
    'closed_at', ap.closed_at,
    'settings', ap.settings,
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'kind', m.kind, 'name', m.display_name, 'role', m.ap_role,
                  'profile', m.profile_id, 'active', m.active,
                  'phone', case when v_role = 'aprueba' then m.phone end,
                  'token', case when v_role = 'aprueba' then m.access_token end) order by m.kind desc, m.display_name), '[]'::jsonb)
                from after_party_members m where m.event_id = p_event),
    'balances', v_bal,
    'suggestions', v_sugg,
    'total', case when v_full then (select coalesce(sum(amount_pen), 0) from expenses where event_id = p_event and status = 'aprobado') end,
    'pending', case when v_role = 'aprueba' then (select count(*) from expenses where event_id = p_event and status = 'por_aprobar') end,
    'lights', case when v_full then public._ap_lights(p_event) end
  );
end $$;

-- Presupuesto contra real por rubro (quien aprueba o paga). Las líneas sin rubro van aparte.
create or replace function public.ap_budget_vs_real(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public._ap_role(p_event) not in ('aprueba', 'paga') then
    raise exception 'Presupuesto contra real lo ve quien aprueba o paga.' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'budget_total', (select total from event_budgets where event_id = p_event),
    'real_total', (select coalesce(sum(amount_pen), 0) from expenses where event_id = p_event and status = 'aprobado'),
    'reimbursable_total', (select coalesce(sum(s.amount), 0) from expense_shares s join expenses e on e.id = s.expense_id
                           join after_party_members m on m.id = s.member_id
                           where e.event_id = p_event and e.status = 'aprobado' and m.kind = 'cliente'),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('category', c, 'planned', pl, 'real', re, 'reimbursable', rb) order by c), '[]'::jsonb)
             from (
               select c, coalesce(sum(pl), 0) pl, coalesce(sum(re), 0) re, coalesce(sum(rb), 0) rb from (
                 select category c, quantity * unit_cost pl, 0 re, 0 rb from event_budget_lines where event_id = p_event and category is not null
                 union all
                 select e.category, 0, e.amount_pen, coalesce((select sum(s.amount) from expense_shares s join after_party_members m on m.id = s.member_id
                                                        where s.expense_id = e.id and m.kind = 'cliente'), 0)
                 from expenses e where e.event_id = p_event and e.status = 'aprobado'
               ) u group by c
             ) t),
    'unassigned', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'amount', quantity * unit_cost) order by title), '[]'::jsonb)
                   from event_budget_lines where event_id = p_event and category is null)
  );
end $$;

create or replace function public.ap_set_budget_category(p_line uuid, p_category text) returns void
language plpgsql security definer set search_path = public as $$
declare v_event uuid; ap after_parties;
begin
  select event_id into v_event from event_budget_lines where id = p_line;
  perform public._ap_require(v_event, array['aprueba'], 'El rubro de cada línea lo asigna quien aprueba.');
  select * into ap from after_parties where event_id = v_event;
  if p_category is not null and not (ap.settings->'categories') ? p_category then
    raise exception 'Elige una categoría de la lista de tu empresa.' using errcode = '22023';
  end if;
  update event_budget_lines set category = p_category where id = p_line;
end $$;

-- ---------------------------------------------------------------------------
-- 12 · Proveedores
-- ---------------------------------------------------------------------------

create or replace function public.ap_providers(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public._ap_role(p_event); v_full boolean;
begin
  if v_role is null then raise exception 'No estás en el After Party de este evento.' using errcode = '42501'; end if;
  v_full := v_role in ('aprueba', 'paga');
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', pr.id, 'name', pr.name, 'service', pr.service,
      'paid', case when v_full then (select coalesce(sum(amount_pen), 0) from expenses where event_id = p_event and provider_id = pr.id and status = 'aprobado') end,
      'agreed', case when v_full then c.agreed_amount end,
      'promised', c.promised, 'delivered', coalesce(c.delivered, 'pendiente'), 'note', case when v_full then c.note end,
      'my_stars', (select stars from provider_ratings where event_id = p_event and provider_id = pr.id and profile_id = auth.uid()),
      'my_rehire', (select rehire from provider_ratings where event_id = p_event and provider_id = pr.id and profile_id = auth.uid()),
      'avg_stars', case when v_role = 'aprueba' then (select round(avg(stars), 1) from provider_ratings where event_id = p_event and provider_id = pr.id) end
    ) order by pr.name), '[]'::jsonb)
    from providers pr
    left join provider_commitments c on c.event_id = p_event and c.provider_id = pr.id
    where pr.id in (select provider_id from event_providers where event_id = p_event
                    union select provider_id from expenses where event_id = p_event and provider_id is not null
                    union select provider_id from provider_commitments where event_id = p_event));
end $$;

create or replace function public.ap_set_commitment(
  p_event uuid, p_provider uuid, p_promised text, p_agreed numeric, p_delivered text, p_note text
) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._ap_require(p_event, array['aprueba', 'paga'], 'Lo prometido y el saldo de un proveedor los anota quien aprueba o paga.');
  if not exists (select 1 from providers pr join events e on e.organization_id = pr.organization_id where pr.id = p_provider and e.id = p_event) then
    raise exception 'Ese proveedor no es de tu empresa.' using errcode = '22023';
  end if;
  if p_delivered not in ('pendiente', 'completo', 'parcial', 'no') then
    raise exception 'Entregó: completo, parcial o no.' using errcode = '22023';
  end if;
  insert into provider_commitments (event_id, provider_id, promised, agreed_amount, delivered, note, updated_by)
  values (p_event, p_provider, nullif(trim(coalesce(p_promised, '')), ''), p_agreed, p_delivered, nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  on conflict (event_id, provider_id) do update set promised = excluded.promised, agreed_amount = excluded.agreed_amount,
    delivered = excluded.delivered, note = excluded.note, updated_by = excluded.updated_by, updated_at = now();
end $$;

create or replace function public.ap_rate_provider(p_event uuid, p_provider uuid, p_stars int, p_comment text, p_rehire text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._ap_require(p_event, array['registra', 'aprueba', 'paga'], 'No estás en el After Party de este evento.');
  if p_stars not between 1 and 5 then raise exception 'Elige de 1 a 5 estrellas.' using errcode = '22023'; end if;
  if coalesce(p_rehire, 'si') not in ('si', 'con_reparos', 'no') then
    raise exception '¿Lo vuelves a contratar? Sí, con reparos o no.' using errcode = '22023';
  end if;
  if not exists (select 1 from providers pr join events e on e.organization_id = pr.organization_id where pr.id = p_provider and e.id = p_event) then
    raise exception 'Ese proveedor no es de tu empresa.' using errcode = '22023';
  end if;
  insert into provider_ratings (event_id, provider_id, profile_id, stars, comment, rehire)
  values (p_event, p_provider, auth.uid(), p_stars, nullif(trim(coalesce(p_comment, '')), ''), coalesce(p_rehire, 'si'))
  on conflict (event_id, provider_id, profile_id) do update set stars = excluded.stars, comment = excluded.comment,
    rehire = excluded.rehire, updated_at = now();
end $$;

-- ---------------------------------------------------------------------------
-- 13 · Retro del equipo
-- ---------------------------------------------------------------------------

create or replace function public.ap_answer_retro(p_event uuid, p_question int, p_answer text, p_moments uuid[], p_alerts uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare v_answer text := nullif(trim(coalesce(p_answer, '')), '');
begin
  perform public._ap_require(p_event, array['registra', 'aprueba', 'paga'], 'No estás en el After Party de este evento.');
  if p_question not between 1 and 3 then raise exception 'Son tres preguntas.' using errcode = '22023'; end if;
  if v_answer is null then raise exception 'Escribe tu respuesta.' using errcode = '22023'; end if;
  if exists (select 1 from unnest(coalesce(p_moments, '{}')) x where not exists (select 1 from critical_moments where id = x and event_id = p_event))
     or exists (select 1 from unnest(coalesce(p_alerts, '{}')) x where not exists (select 1 from alerts where id = x and event_id = p_event)) then
    raise exception 'Solo se enlazan momentos y alertas de este evento.' using errcode = '22023';
  end if;
  insert into retro_answers (event_id, profile_id, question, answer, moment_ids, alert_ids)
  values (p_event, auth.uid(), p_question, left(v_answer, 800), coalesce(p_moments, '{}'), coalesce(p_alerts, '{}'))
  on conflict (event_id, profile_id, question) do update set answer = excluded.answer, moment_ids = excluded.moment_ids,
    alert_ids = excluded.alert_ids, updated_at = now();
end $$;

-- ---------------------------------------------------------------------------
-- 14 · Informe al cliente y cierre
-- ---------------------------------------------------------------------------

-- Lo que le toca al cliente: resumen y gastos reembolsables con comprobante. Nunca cuentas internas.
create or replace function public._ap_report(p_event uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'event', jsonb_build_object('name', e.name, 'client', e.client_name, 'venue', e.venue_name, 'starts_at', e.starts_at,
                                'ends_at', e.ends_at, 'closed_at', e.closed_at, 'timezone', e.timezone, 'code', e.service_code),
    'company', (select coalesce(nullif(trim(o.brand_name), ''), o.name) from organizations o where o.id = e.organization_id),
    'moments', jsonb_build_object('total', (select count(*) from critical_moments where event_id = p_event),
                                  'done', (select count(*) from critical_moments where event_id = p_event and status = 'resolved')),
    'alerts', jsonb_build_object('total', (select count(*) from alerts where event_id = p_event and visible_to_viewer),
                                 'resolved', (select count(*) from alerts where event_id = p_event and visible_to_viewer and status = 'resolved')),
    'evidences', (select count(*) from evidences where event_id = p_event and public._client_visible(event_id, 'evidence', id::text, visible_to_viewer)),
    'reimbursables', (select coalesce(jsonb_agg(jsonb_build_object(
        'number', x.number, 'date', x.spent_at, 'category', x.category,
        'provider', coalesce((select name from providers where id = x.provider_id), x.provider_name),
        'doc_type', x.doc_type, 'doc_number', x.doc_number, 'ruc', x.ruc,
        'amount', s.amount, 'igv', round(x.igv_amount * s.amount / x.amount_pen, 2), 'reason',
        coalesce((select r.body from client_requests r where r.id = x.client_request_id), x.comment),
        'receipt', x.receipt_path, 'receipt_sha256', x.receipt_sha256) order by x.number), '[]'::jsonb)
      from expenses x join expense_shares s on s.expense_id = x.id join after_party_members m on m.id = s.member_id
      where x.event_id = p_event and x.status = 'aprobado' and m.kind = 'cliente' and s.amount > 0),
    'reimbursable_total', (select coalesce(sum(s.amount), 0) from expenses x join expense_shares s on s.expense_id = x.id
      join after_party_members m on m.id = s.member_id where x.event_id = p_event and x.status = 'aprobado' and m.kind = 'cliente'),
    'currency', 'PEN'
  )
  from events e where e.id = p_event
$$;

create or replace function public.ap_report_preview(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if public._ap_role(p_event) is distinct from 'aprueba' then
    raise exception 'El informe al cliente lo prepara quien aprueba.' using errcode = '42501';
  end if;
  return public._ap_report(p_event) || jsonb_build_object('lights', public._ap_lights(p_event));
end $$;

-- Enviar el informe y cerrar. Solo con el semáforo en verde. Queda una copia sellada (huella) y el After Party se cierra.
create or replace function public.ap_send_report(p_event uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_lights jsonb;
  v_content jsonb;
  v_id uuid;
  v_version int;
begin
  perform public._ap_require(p_event, array['aprueba'], 'El informe al cliente lo envía quien aprueba.');
  v_lights := public._ap_lights(p_event);
  if not (v_lights->>'saldos_en_cero')::boolean then raise exception 'Aún hay saldos pendientes: las cuentas deben quedar en cero.' using errcode = '22023'; end if;
  if not (v_lights->>'nada_por_aprobar')::boolean then raise exception 'Aún hay gastos por aprobar u observados.' using errcode = '22023'; end if;
  if not (v_lights->>'pagos_con_constancia')::boolean then raise exception 'Hay pagos sin constancia.' using errcode = '22023'; end if;
  if not (v_lights->>'retro_completa')::boolean then raise exception 'Falta responder la retro de quien aprueba.' using errcode = '22023'; end if;
  v_content := public._ap_report(p_event);
  select coalesce(max(version), 0) + 1 into v_version from closing_reports where event_id = p_event;
  insert into closing_reports (event_id, version, content, sha256, sent_by)
  values (p_event, v_version, v_content, encode(sha256(convert_to(v_content::text, 'UTF8')), 'hex'), auth.uid())
  returning id into v_id;
  update after_parties set status = 'cerrado', closed_at = now(), closed_by = auth.uid() where event_id = p_event;
  insert into client_notices (event_id, kind, body, source, created_by)
  values (p_event, 'ok', 'Tu informe de cierre está listo: resumen del evento y gastos reembolsables con sus comprobantes.', 'system', auth.uid());
  perform public._log(p_event, 'after_party', format('%s envió el informe de cierre al cliente y cerró el After Party.', public._actor_name(auth.uid())),
                      1, 'closing_report', v_id, jsonb_build_object('version', v_version), false, auth.uid());
  return v_id;
end $$;

-- El cliente lee su informe enviado (y el backend, para «Ver como cliente»).
create or replace function public.ap_client_report(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r closing_reports;
begin
  if public.my_event_role(p_event) is null then
    raise exception 'No tienes acceso a este evento.' using errcode = '42501';
  end if;
  select * into r from closing_reports where event_id = p_event order by version desc limit 1;
  if not found then return null; end if;
  return r.content || jsonb_build_object('version', r.version, 'sent_at', r.sent_at, 'sha256', r.sha256);
end $$;

-- ---------------------------------------------------------------------------
-- 15 · Enlace privado del freelance (sin cuenta): solo ve su saldo
-- ---------------------------------------------------------------------------

create or replace function public.ap_member_view(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m after_party_members; v_bal numeric;
begin
  select * into m from after_party_members where access_token = p_token and active;
  if not found then return null; end if;
  select balance into v_bal from public._ap_balances(m.event_id) where member_id = m.id;
  return jsonb_build_object(
    'name', m.display_name,
    'event', (select name from events where id = m.event_id),
    'status', (select status from after_parties where event_id = m.event_id),
    'balance', coalesce(v_bal, 0),
    'suggestions', (select coalesce(jsonb_agg(x || jsonb_build_object(
                      'from_name', (select display_name from after_party_members where id = (x->>'from')::uuid),
                      'to_name', (select display_name from after_party_members where id = (x->>'to')::uuid))), '[]'::jsonb)
                    from jsonb_array_elements(public._ap_suggest(m.event_id)) x
                    where (x->>'from')::uuid = m.id or (x->>'to')::uuid = m.id),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('number', e.number, 'category', e.category, 'amount', e.amount_pen,
                   'status', e.status, 'paid_by_me', e.paid_by = m.id,
                   'my_share', (select amount from expense_shares where expense_id = e.id and member_id = m.id)) order by e.number), '[]'::jsonb)
                 from expenses e where e.event_id = m.event_id and e.status in ('aprobado', 'por_aprobar')
                   and (e.paid_by = m.id or exists (select 1 from expense_shares s where s.expense_id = e.id and s.member_id = m.id and s.amount > 0)))
  );
end $$;

-- ---------------------------------------------------------------------------
-- 16 · Archivos: cubo privado «after-party» (<evento>/<id>.<ext>)
-- ---------------------------------------------------------------------------

create or replace function public._ap_event_of(p_name text) returns uuid
language sql immutable as $$
  select case when split_part(p_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end
$$;

create or replace function public.can_upload_ap_file(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public._ap_event_of(p_name) is not null
     and public._ap_role(public._ap_event_of(p_name)) is not null
     and (select status from after_parties where event_id = public._ap_event_of(p_name)) = 'abierto'
$$;

create or replace function public.can_read_ap_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare v_event uuid := public._ap_event_of(p_name); v_role text;
begin
  if v_event is null then return false; end if;
  v_role := public._ap_role(v_event);
  if v_role in ('aprueba', 'paga') then return true; end if;
  if v_role is not null and (
       exists (select 1 from expenses e where e.event_id = v_event and e.receipt_path = p_name and public._ap_sees_expense(e.id))
    or exists (select 1 from ap_payments p where p.event_id = v_event and p.proof_path = p_name and public._ap_sees_payment(p.id))) then
    return true;
  end if;
  -- El cliente abre los comprobantes que van en su informe enviado.
  return public.my_event_role(v_event) is not null and exists (
    select 1 from closing_reports r, jsonb_array_elements(r.content->'reimbursables') x
    where r.event_id = v_event and x->>'receipt' = p_name);
end $$;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('after-party', 'after-party', false, 15728640)
    on conflict (id) do nothing;
  end if;
  if to_regclass('storage.objects') is not null then
    drop policy if exists ap_files_insert on storage.objects;
    create policy ap_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'after-party' and public.can_upload_ap_file(name));
    drop policy if exists ap_files_read on storage.objects;
    create policy ap_files_read on storage.objects for select to authenticated
      using (bucket_id = 'after-party' and public.can_read_ap_file(name));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 17 · Permisos de las funciones
-- ---------------------------------------------------------------------------

revoke execute on function public._ap_role(uuid) from public, anon;
revoke execute on function public._ap_my_member(uuid) from public, anon, authenticated;
revoke execute on function public._ap_kind_member(uuid, text) from public, anon, authenticated;
revoke execute on function public._ap_sees_expense(uuid) from public, anon;
revoke execute on function public._ap_sees_payment(uuid) from public, anon;
revoke execute on function public._ap_no_delete() from public, anon, authenticated;
revoke execute on function public._ap_open(uuid, uuid) from public, anon, authenticated;
revoke execute on function public._ap_on_event_closed() from public, anon, authenticated;
revoke execute on function public._ap_require(uuid, text[], text) from public, anon, authenticated;
revoke execute on function public._ap_compute_shares(uuid, numeric, text, jsonb) from public, anon, authenticated;
revoke execute on function public._ap_expense_json(uuid) from public, anon, authenticated;
revoke execute on function public._ap_write_expense(uuid, uuid, jsonb, text) from public, anon, authenticated;
revoke execute on function public._ap_balances(uuid) from public, anon, authenticated;
revoke execute on function public._ap_suggest(uuid) from public, anon, authenticated;
revoke execute on function public._ap_check_deadline(uuid) from public, anon, authenticated;
revoke execute on function public._ap_lights(uuid) from public, anon, authenticated;
revoke execute on function public._ap_report(uuid) from public, anon, authenticated;
revoke execute on function public._ap_event_of(text) from public, anon;
revoke execute on function public.can_upload_ap_file(text) from public, anon;
revoke execute on function public.can_read_ap_file(text) from public, anon;
grant execute on function public._ap_role(uuid), public._ap_sees_expense(uuid), public._ap_sees_payment(uuid),
  public._ap_event_of(text), public.can_upload_ap_file(text), public.can_read_ap_file(text) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.ap_save_settings(uuid, jsonb)', 'public.ap_open(uuid)', 'public.ap_add_member(uuid, uuid, text, text, text)',
    'public.ap_set_member(uuid, text, boolean)', 'public.ap_add_expense(uuid, jsonb)', 'public.ap_edit_expense(uuid, jsonb, text)',
    'public.ap_review_expense(uuid, boolean, text)', 'public.ap_void_expense(uuid, text)',
    'public.ap_record_payment(uuid, text, uuid, uuid, numeric, text, text, text, text)', 'public.ap_confirm_payment(uuid)',
    'public.ap_void_payment(uuid, text)', 'public.ap_summary(uuid)', 'public.ap_budget_vs_real(uuid)',
    'public.ap_set_budget_category(uuid, text)', 'public.ap_providers(uuid)',
    'public.ap_set_commitment(uuid, uuid, text, numeric, text, text)', 'public.ap_rate_provider(uuid, uuid, int, text, text)',
    'public.ap_answer_retro(uuid, int, text, uuid[], uuid[])', 'public.ap_report_preview(uuid)', 'public.ap_send_report(uuid)',
    'public.ap_client_report(uuid)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
-- El enlace del freelance funciona sin cuenta: la llave es el token.
revoke execute on function public.ap_member_view(uuid) from public;
grant execute on function public.ap_member_view(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 18 · Chequeo de piezas: suma la 48 (la 47 es la app de iPhone; solo aparece si está instalada)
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
    (46, 'Mando Cliente',                     to_regclass('public.client_requests') is not null),
    (47, 'App de iPhone',                     public._has_function('delete_my_account')),
    (48, 'After Party',                       to_regclass('public.expenses') is not null)
  ) as t(piece, name, installed)
  where t.piece <> 47 or t.installed
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;


-- ===================== 20270112000049_revision_archivos_y_avisos.sql =====================
-- Pieza 49 · Borrar para siempre también borra los archivos del evento (revisión del 10/12/2026).
-- Antes, «Borrar para siempre» quitaba solo las fotos del cubo «evidences». Los archivos subidos en
-- «Documentos máster» (cubo «documentos», carpeta <evento>/archivo/) y los comprobantes del After Party
-- (cubo «after-party», carpeta <evento>/) quedaban guardados sin dueño. Ahora se borran todos.
-- También: el aviso «no ha empezado» ya no se enciende para una pieza clave que la base no deja empezar
-- porque falta completar la planificación (se veía en la feria SODIMAC con el timeline bloqueado).
-- Y: el productor general puede cambiar el nombre de su productora (la cuenta en vivo seguía como
-- «Productora de ejemplo» y no había cómo cambiarlo desde el panel).
-- Se puede correr más de una vez. Las piezas 47 (app de iPhone) y 48 (After Party) solo aparecen en el
-- chequeo si están instaladas.

begin;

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
        -- evidences: fotos, expediente, aprobaciones, cliente · documentos: archivo del evento · after-party: comprobantes
        execute 'delete from storage.objects where bucket_id = any($1) and name like $2'
          using array['evidences', 'documentos', 'after-party'], v_id::text || '/%';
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

-- Reglas de reloj: sin «no ha empezado» para piezas clave bloqueadas por la planificación
create or replace function public._evaluate_clock_rules(p_event uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  e events;
  v_rule jsonb;
  v_now timestamptz := now();
  v_before int;
  v_after int;
  r record;
  v_blocked boolean := public._planning_missing(p_event) is not null;
begin
  select * into e from events where id = p_event;
  select count(*) into v_before from log_entries where event_id = p_event and kind = 'alert_raised';

  v_rule := public._rule(p_event, 'actividad_retrasada');
  if v_rule is not null then
    for r in
      select * from route_items
      where event_id = p_event and actual_start is null and status in ('pending', 'moved', 'at_risk')
        and current_start + make_interval(mins => public._rule_param(v_rule, 'tolerancia_min', 10)::int) < v_now
        -- Una pieza clave no se puede empezar mientras falte la planificación: no se avisa de un retraso
        -- que nadie puede corregir marcando el inicio (lo que falta ya lo avisa la planificación).
        and not (is_milestone and v_blocked)
    loop
      perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'actividad_retrasada',
        format('«%s» no ha empezado', r.title),
        format('Debía empezar a las %s.', public._hhmi(p_event, r.current_start)), 'route_item', r.id, null);
    end loop;
  end if;

  v_rule := public._rule(p_event, 'actividad_sin_responsable');
  if v_rule is not null then
    for r in
      select * from route_items
      where event_id = p_event and owner_id is null and status not in ('done', 'cancelled')
        and current_start > v_now
        and current_start - v_now <= make_interval(mins => public._rule_param(v_rule, 'minutos_antes', 120)::int)
    loop
      perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'actividad_sin_responsable',
        format('«%s» no tiene responsable', r.title),
        format('Empieza a las %s.', public._hhmi(p_event, r.current_start)), 'route_item', r.id, null);
    end loop;
  end if;

  v_rule := public._rule(p_event, 'momento_critico_sin_resolver');
  if v_rule is not null then
    for r in
      select * from critical_moments
      where event_id = p_event and status = 'open'
        and opened_at + make_interval(mins => public._rule_param(v_rule, 'minutos', 30)::int) < v_now
    loop
      perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'momento_critico_sin_resolver',
        format('«%s» sigue sin resolver', r.title),
        format('Abierto desde las %s.', public._hhmi(p_event, r.opened_at)), 'critical_moment', r.id, null);
    end loop;
  end if;

  if e.starts_at is not null then
    v_rule := public._rule(p_event, 'permiso_sin_aprobar_dia_del_evento');
    if v_rule is not null and (v_now at time zone e.timezone)::date >= (e.starts_at at time zone e.timezone)::date then
      for r in select * from permits where event_id = p_event and is_required and status <> 'approved' loop
        perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'permiso_sin_aprobar_dia_del_evento',
          format('«%s» sin aprobar el día del evento', r.title), null, 'permit', r.id, null);
      end loop;
    else
      v_rule := public._rule(p_event, 'permiso_sin_aprobar');
      if v_rule is not null and e.starts_at - v_now <= make_interval(days => public._rule_param(v_rule, 'dias_antes', 3)::int) then
        for r in select * from permits where event_id = p_event and is_required and status <> 'approved' loop
          perform public._raise_alert(p_event, (v_rule ->> 'nivel')::int, 'permiso_sin_aprobar',
            format('«%s» todavía no está aprobado', r.title), null, 'permit', r.id, null);
        end loop;
      end if;
    end if;
  end if;

  select count(*) into v_after from log_entries where event_id = p_event and kind = 'alert_raised';
  return v_after - v_before;
end $$;
revoke execute on function public._evaluate_clock_rules(uuid) from public, anon, authenticated;

-- Nombre de la productora: lo cambia quien la administra (2 a 80 letras).
create or replace function public.set_org_name(p_org uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare v_name text := nullif(regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g'), '');
begin
  if not public.is_org_admin(p_org) then
    raise exception 'El nombre de la productora lo cambia quien la administra.' using errcode = '42501';
  end if;
  if v_name is null or length(v_name) < 2 or lower(v_name) in ('productora de ejemplo', 'productora de prueba') then
    raise exception 'Escribe el nombre de tu productora.' using errcode = '22023';
  end if;
  if length(v_name) > 80 then
    raise exception 'El nombre de la productora es muy largo (máximo 80 letras).' using errcode = '22023';
  end if;
  update organizations set name = v_name where id = p_org;
end $$;
revoke execute on function public.set_org_name(uuid, text) from public, anon;
grant execute on function public.set_org_name(uuid, text) to authenticated;

-- Chequeo de piezas: suma la 49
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
    (46, 'Mando Cliente',                     to_regclass('public.client_requests') is not null),
    (47, 'App de iPhone',                     public._has_function('delete_my_account')),
    (48, 'After Party',                       to_regclass('public.expenses') is not null),
    (49, 'Revisión: archivos y avisos',      public._has_function('purge_events', 'after-party') and public._has_function('set_org_name'))
  ) as t(piece, name, installed)
  where t.piece not in (47, 48) or t.installed
  order by piece
$$;

revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;


-- ===================== 20270114000050_after_party_fiesta.sql =====================
-- Pieza 50 · After Party en modo Fiesta (decisión 160)
--
-- El After Party que Fer pidió es la reunión privada del equipo después del evento, con las cuentas entre amigos
-- al estilo Splitwise. La pieza 48 lo armó como cierre de cuentas del evento (comprobantes, aprobaciones, informe
-- al cliente). Nada de eso se borra: queda como «modo cierre». Esta pieza suma el «modo fiesta» sobre el mismo
-- motor (libro, reparto, saldos, menor número de pagos) y pasa a ser el modo por defecto.
--
--   * Se abre cuando el productor general quiera, con el evento en cualquier estado.
--   * Entra solo quien él invita. Cada invitado confirma «voy» o «no voy».
--   * «¿Qué llevo?», traslados y gastos que se anotan y valen: sin comprobante, sin aprobación, sin IGV.
--   * Todos los invitados ven todos los gastos y todos los saldos.
--   * Se cierra cuando todos quedan en cero. No hay plazo, ni alerta roja, ni informe al cliente.
--
-- Un evento tiene un solo After Party: fiesta o cierre.

begin;

-- ---------------------------------------------------------------------------
-- 1 · Modo, datos de la fiesta y confirmación
-- ---------------------------------------------------------------------------

alter table after_party_settings add column if not exists mode text not null default 'fiesta' check (mode in ('fiesta', 'cierre'));
alter table after_parties add column if not exists mode text not null default 'cierre' check (mode in ('fiesta', 'cierre'));
alter table after_parties add column if not exists party_at timestamptz;
alter table after_parties add column if not exists party_place text check (party_place is null or length(party_place) <= 160);
alter table after_parties add column if not exists party_note text check (party_note is null or length(party_note) <= 500);
alter table after_party_members add column if not exists rsvp text check (rsvp in ('voy', 'no_voy'));
grant select (rsvp) on after_party_members to authenticated;

-- «¿Qué llevo?»: cada quien se apunta con algo. Al comprarlo se enlaza con su gasto.
create table if not exists party_items (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references after_parties(event_id) on delete cascade,
  title       text not null check (length(trim(title)) between 1 and 120),
  taken_by    uuid references after_party_members(id) on delete set null,
  expense_id  uuid references expenses(id) on delete set null,
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists party_items_event_idx on party_items (event_id, created_at);

-- Traslados: quién recoge a quién. A cada persona la recoge una sola.
create table if not exists party_rides (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references after_parties(event_id) on delete cascade,
  driver_id   uuid not null references after_party_members(id) on delete cascade,
  rider_id    uuid not null references after_party_members(id) on delete cascade,
  pickup      text check (pickup is null or length(pickup) <= 160),
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (driver_id <> rider_id),
  unique (event_id, rider_id)
);

alter table party_items enable row level security;
alter table party_rides enable row level security;
drop policy if exists party_items_read on party_items;
create policy party_items_read on party_items for select to authenticated using (public._ap_role(event_id) is not null);
drop policy if exists party_rides_read on party_rides;
create policy party_rides_read on party_rides for select to authenticated using (public._ap_role(event_id) is not null);
grant select on party_items, party_rides to authenticated;

-- ---------------------------------------------------------------------------
-- 2 · En modo fiesta todos los invitados ven todo
-- ---------------------------------------------------------------------------

create or replace function public._ap_is_party(p_event uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select mode = 'fiesta' from after_parties where event_id = p_event), false)
$$;

create or replace function public._ap_sees_expense(p_expense uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare e expenses; v_role text; v_me uuid;
begin
  select * into e from expenses where id = p_expense;
  if not found then return false; end if;
  v_role := public._ap_role(e.event_id);
  if v_role is null then return false; end if;
  if v_role = 'aprueba' or public._ap_is_party(e.event_id) then return true; end if;
  v_me := public._ap_my_member(e.event_id);
  if e.created_by = auth.uid() or e.responsible_id = auth.uid() or e.paid_by = v_me
     or exists (select 1 from expense_shares s where s.expense_id = e.id and s.member_id = v_me and s.amount > 0) then
    return true;
  end if;
  return v_role = 'paga' and e.status in ('aprobado', 'anulado');
end $$;

create or replace function public._ap_sees_payment(p_payment uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare p ap_payments; v_role text; v_me uuid;
begin
  select * into p from ap_payments where id = p_payment;
  if not found then return false; end if;
  v_role := public._ap_role(p.event_id);
  if v_role in ('aprueba', 'paga') then return true; end if;
  if v_role is null then return false; end if;
  if public._ap_is_party(p.event_id) then return true; end if;
  v_me := public._ap_my_member(p.event_id);
  return p.from_member = v_me or p.to_member = v_me or p.created_by = auth.uid();
end $$;

-- En modo fiesta no hay informe al cliente.
create or replace function public._ap_no_report_in_party() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public._ap_is_party(new.event_id) then
    raise exception 'El After Party del equipo es privado: no lleva informe al cliente.' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists closing_reports_not_in_party on closing_reports;
create trigger closing_reports_not_in_party before insert on closing_reports for each row
  execute function public._ap_no_report_in_party();

-- ---------------------------------------------------------------------------
-- 3 · Configuración: el modo por defecto de la productora
-- ---------------------------------------------------------------------------

create or replace function public.ap_save_settings(p_org uuid, p jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_cats text[];
  v_methods text[];
begin
  if p_org is null or not public.is_org_admin(p_org) then
    raise exception 'La configuración de After Party la cambia el productor general de la empresa.' using errcode = '42501';
  end if;
  if p ? 'categories' then
    select array_agg(distinct trim(x)) into v_cats from jsonb_array_elements_text(p->'categories') x where trim(x) <> '';
    if coalesce(array_length(v_cats, 1), 0) = 0 then raise exception 'Deja al menos una categoría.' using errcode = '22023'; end if;
  end if;
  if p ? 'payment_methods' then
    select array_agg(distinct trim(x)) into v_methods from jsonb_array_elements_text(p->'payment_methods') x where trim(x) <> '';
    if coalesce(array_length(v_methods, 1), 0) = 0 then raise exception 'Deja al menos un medio de pago.' using errcode = '22023'; end if;
  end if;
  if p ? 'mode' and coalesce(p->>'mode', '') not in ('fiesta', 'cierre') then
    raise exception 'El modo es fiesta o cierre.' using errcode = '22023';
  end if;
  insert into after_party_settings (organization_id) values (p_org) on conflict (organization_id) do nothing;
  update after_party_settings set
    enabled            = coalesce((p->>'enabled')::boolean, enabled),
    mode               = coalesce(nullif(p->>'mode', ''), mode),
    currency           = coalesce(p->>'currency', currency),
    igv_rate           = coalesce((p->>'igv_rate')::numeric, igv_rate),
    auto_approve_below = coalesce((p->>'auto_approve_below')::numeric, auto_approve_below),
    no_receipt_max     = coalesce((p->>'no_receipt_max')::numeric, no_receipt_max),
    close_hours        = coalesce((p->>'close_hours')::int, close_hours),
    categories         = coalesce(v_cats, categories),
    payment_methods    = coalesce(v_methods, payment_methods),
    updated_by = auth.uid(), updated_at = now()
  where organization_id = p_org;
end $$;

-- Al cerrar el evento, el cierre de cuentas solo se abre solo si la productora eligió el modo cierre.
create or replace function public._ap_on_event_closed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'closed' and old.status is distinct from 'closed'
     and coalesce((select s.mode from after_party_settings s where s.organization_id = new.organization_id), 'fiesta') = 'cierre' then
    perform public._ap_open(new.id, auth.uid());
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · Abrir la fiesta y editar sus datos
-- ---------------------------------------------------------------------------

create or replace function public.ap_open_party(p_event uuid, p_when timestamptz, p_place text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  e events;
  s after_party_settings;
  v_me uuid := auth.uid();
begin
  if p_event is null or not public.is_event_backend(p_event) then
    raise exception 'El After Party lo abre el productor general del evento.' using errcode = '42501';
  end if;
  select * into e from events where id = p_event;
  select * into s from after_party_settings where organization_id = e.organization_id;
  if not found or not s.enabled then
    raise exception 'After Party es un PLUS: actívalo primero en Panel → After Party.' using errcode = '22023';
  end if;
  if exists (select 1 from after_parties where event_id = p_event) then
    raise exception 'Este evento ya tiene su After Party.' using errcode = '22023';
  end if;
  insert into after_parties (event_id, mode, deadline_at, party_at, party_place, party_note, settings)
  values (p_event, 'fiesta', 'infinity', p_when, nullif(trim(coalesce(p_place, '')), ''), nullif(trim(coalesce(p_note, '')), ''),
          jsonb_build_object('currency', s.currency, 'igv_rate', 0, 'auto_approve_below', 0, 'no_receipt_max', 99999999, 'close_hours', 0,
            'categories', to_jsonb(array['Comida', 'Bebidas', 'Hielo y descartables', 'Música y DJ', 'Local', 'Movilidad', 'Chanchita', 'Otros']),
            'payment_methods', to_jsonb(array['Yape', 'Plin', 'Transferencia', 'Efectivo'])));
  -- Quien la abre va de frente a la lista, y ya confirmado.
  insert into after_party_members (event_id, kind, profile_id, display_name, ap_role, rsvp, created_by)
  select p_event, 'persona', v_me, left(coalesce(nullif(trim(p.full_name), ''), 'Sin nombre'), 80), 'aprueba', 'voy', v_me
  from profiles p where p.id = v_me;
  perform public._log(p_event, 'after_party', 'Se abrió el After Party del equipo.', 1, 'after_party', p_event, '{}'::jsonb, false, v_me);
end $$;

create or replace function public.ap_party_update(p_event uuid, p_when timestamptz, p_place text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._ap_require(p_event, array['aprueba'], 'Los datos de la fiesta los cambia quien la organiza.');
  if not public._ap_is_party(p_event) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  update after_parties set party_at = p_when, party_place = nullif(trim(coalesce(p_place, '')), ''),
    party_note = nullif(trim(coalesce(p_note, '')), '') where event_id = p_event;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Confirmación: «voy» o «no voy»
-- ---------------------------------------------------------------------------

-- Cada quien confirma lo suyo; por alguien sin cuenta confirma quien organiza. p_going null = sin responder.
create or replace function public.ap_party_rsvp(p_member uuid, p_going boolean) returns void
language plpgsql security definer set search_path = public as $$
declare m after_party_members; v_role text;
begin
  select * into m from after_party_members where id = p_member and kind = 'persona' and active;
  if not found then raise exception 'Esa persona no está en la lista.' using errcode = '22023'; end if;
  v_role := public._ap_require(m.event_id, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  if not public._ap_is_party(m.event_id) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  if m.profile_id is distinct from auth.uid() and v_role <> 'aprueba' then
    raise exception 'Cada quien confirma lo suyo.' using errcode = '42501';
  end if;
  update after_party_members set rsvp = case when p_going is null then null when p_going then 'voy' else 'no_voy' end where id = p_member;
end $$;

-- ---------------------------------------------------------------------------
-- 6 · «¿Qué llevo?»
-- ---------------------------------------------------------------------------

create or replace function public.ap_party_add_item(p_event uuid, p_title text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_title text := nullif(trim(coalesce(p_title, '')), ''); v_id uuid;
begin
  perform public._ap_require(p_event, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  if not public._ap_is_party(p_event) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  if v_title is null then raise exception 'Escribe qué hace falta llevar.' using errcode = '22023'; end if;
  insert into party_items (event_id, title, created_by) values (p_event, left(v_title, 120), auth.uid()) returning id into v_id;
  return v_id;
end $$;

-- «Yo lo llevo» / «Ya no puedo». Lo que otro ya tomó solo lo suelta él o quien organiza.
create or replace function public.ap_party_take_item(p_item uuid, p_take boolean) returns void
language plpgsql security definer set search_path = public as $$
declare i party_items; v_role text; v_me uuid;
begin
  select * into i from party_items where id = p_item;
  if not found then raise exception 'Eso ya no está en la lista.' using errcode = '22023'; end if;
  v_role := public._ap_require(i.event_id, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  v_me := public._ap_my_member(i.event_id);
  if coalesce(p_take, true) then
    if v_me is null then raise exception 'Primero entra a la lista de invitados.' using errcode = '22023'; end if;
    if i.taken_by is not null and i.taken_by <> v_me then
      raise exception 'Eso ya lo lleva otra persona.' using errcode = '22023';
    end if;
    update party_items set taken_by = v_me where id = p_item;
  else
    if i.taken_by is distinct from v_me and v_role <> 'aprueba' then
      raise exception 'Lo suelta quien lo tomó o quien organiza.' using errcode = '42501';
    end if;
    if i.expense_id is not null then raise exception 'Eso ya se compró: está en los gastos.' using errcode = '22023'; end if;
    update party_items set taken_by = null where id = p_item;
  end if;
end $$;

create or replace function public.ap_party_remove_item(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
declare i party_items; v_role text;
begin
  select * into i from party_items where id = p_item;
  if not found then return; end if;
  v_role := public._ap_require(i.event_id, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  if i.created_by is distinct from auth.uid() and v_role <> 'aprueba' then
    raise exception 'Lo quita quien lo puso o quien organiza.' using errcode = '42501';
  end if;
  if i.expense_id is not null then raise exception 'Eso ya se compró: está en los gastos.' using errcode = '22023'; end if;
  delete from party_items where id = p_item;
end $$;

-- ---------------------------------------------------------------------------
-- 7 · Traslados
-- ---------------------------------------------------------------------------

-- «Yo recojo a…». Cada quien se apunta como conductor; por otros apunta quien organiza.
create or replace function public.ap_party_add_ride(p_event uuid, p_driver uuid, p_rider uuid, p_pickup text) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_role text; v_me uuid; v_driver uuid; v_id uuid;
begin
  v_role := public._ap_require(p_event, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  if not public._ap_is_party(p_event) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  v_me := public._ap_my_member(p_event);
  v_driver := coalesce(p_driver, v_me);
  if v_driver is null or p_rider is null or v_driver = p_rider then
    raise exception 'Elige quién recoge y a quién.' using errcode = '22023';
  end if;
  if v_driver is distinct from v_me and v_role <> 'aprueba' then
    raise exception 'Te apuntas tú como conductor; por otros apunta quien organiza.' using errcode = '42501';
  end if;
  if (select count(*) from after_party_members where id in (v_driver, p_rider) and event_id = p_event and kind = 'persona' and active) <> 2 then
    raise exception 'Los dos tienen que estar en la lista de invitados.' using errcode = '22023';
  end if;
  insert into party_rides (event_id, driver_id, rider_id, pickup, created_by)
  values (p_event, v_driver, p_rider, nullif(trim(coalesce(p_pickup, '')), ''), auth.uid())
  on conflict (event_id, rider_id) do update set driver_id = excluded.driver_id, pickup = excluded.pickup, created_by = excluded.created_by
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.ap_party_remove_ride(p_ride uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r party_rides; v_role text; v_me uuid;
begin
  select * into r from party_rides where id = p_ride;
  if not found then return; end if;
  v_role := public._ap_require(r.event_id, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  v_me := public._ap_my_member(r.event_id);
  if v_role <> 'aprueba' and v_me is distinct from r.driver_id and v_me is distinct from r.rider_id then
    raise exception 'El traslado lo quita quien maneja, quien viaja o quien organiza.' using errcode = '42501';
  end if;
  delete from party_rides where id = p_ride;
end $$;

-- ---------------------------------------------------------------------------
-- 8 · Gastos: se anotan y valen
-- ---------------------------------------------------------------------------

-- p: what (qué fue), amount, category, payment_method, paid_by (solo quien organiza anota por otro),
--    members (entre quiénes; vacío = los que van), item_id (si viene de «¿Qué llevo?»), receipt_path (foto opcional).
-- La chanchita es un gasto más: categoría «Chanchita», repartido entre los que van.
create or replace function public.ap_party_add_expense(p_event uuid, p jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_what text := nullif(trim(coalesce(p->>'what', '')), '');
  v_item uuid := nullif(p->>'item_id', '')::uuid;
  v_members jsonb;
  v_id uuid;
begin
  perform public._ap_require(p_event, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  if not public._ap_is_party(p_event) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  if v_what is null then raise exception 'Escribe qué se compró.' using errcode = '22023'; end if;
  if jsonb_typeof(p->'members') = 'array' and jsonb_array_length(p->'members') > 0 then
    select jsonb_agg(jsonb_build_object('member', x, 'value', 1)) into v_members from jsonb_array_elements_text(p->'members') x;
  else
    select jsonb_agg(jsonb_build_object('member', m.id, 'value', 1)) into v_members
    from after_party_members m where m.event_id = p_event and m.kind = 'persona' and m.active and m.rsvp = 'voy';
    if v_members is null then
      select jsonb_agg(jsonb_build_object('member', m.id, 'value', 1)) into v_members
      from after_party_members m where m.event_id = p_event and m.kind = 'persona' and m.active;
    end if;
  end if;
  v_id := public.ap_add_expense(p_event, jsonb_build_object(
    'amount', p->'amount', 'currency', 'PEN',
    'category', coalesce(nullif(p->>'category', ''), 'Otros'),
    'payment_method', coalesce(nullif(p->>'payment_method', ''), 'Efectivo'),
    'doc_type', 'sin_comprobante', 'declaration', true, 'comment', left(v_what, 500),
    'paid_by', p->>'paid_by', 'split_method', 'igual', 'shares', v_members,
    'receipt_path', p->>'receipt_path', 'receipt_sha256', p->>'receipt_sha256'));
  update expenses set status = 'aprobado', reviewed_at = now() where id = v_id and status = 'por_aprobar';
  if found then
    insert into expense_history (expense_id, event_id, actor_id, action, reason)
    values (v_id, p_event, null, 'aprobado solo', 'After Party en modo fiesta: los gastos se sinceran, no se aprueban.');
  end if;
  if v_item is not null then
    update party_items set expense_id = v_id, taken_by = coalesce(taken_by, public._ap_my_member(p_event))
    where id = v_item and event_id = p_event;
  end if;
  return v_id;
end $$;

-- Anular un gasto mal anotado: quien lo anotó o quien organiza. Nadie borra; queda el motivo.
create or replace function public.ap_party_void_expense(p_expense uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare e expenses; v_role text; v_reason text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into e from expenses where id = p_expense;
  if not found or e.status = 'anulado' then raise exception 'Ese gasto no existe o ya está anulado.' using errcode = '22023'; end if;
  v_role := public._ap_require(e.event_id, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  if not public._ap_is_party(e.event_id) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  if v_role <> 'aprueba' and e.created_by <> auth.uid() then
    raise exception 'El gasto lo anula quien lo anotó o quien organiza.' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) < 5 then raise exception 'Escribe por qué se anula.' using errcode = '22023'; end if;
  update expenses set status = 'anulado', void_reason = v_reason, voided_by = auth.uid(), voided_at = now() where id = p_expense;
  update party_items set expense_id = null where expense_id = p_expense;
  insert into expense_history (expense_id, event_id, actor_id, action, reason) values (p_expense, e.event_id, auth.uid(), 'anuló', v_reason);
  perform public._log(e.event_id, 'after_party', format('%s anuló el gasto #%s: %s', public._actor_name(auth.uid()), e.number, v_reason),
                      2, 'expense', p_expense, '{}'::jsonb, false, auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- 9 · Pagos entre amigos: «ya te pagué» y «ya me llegó»
-- ---------------------------------------------------------------------------

-- La plata se mueve por fuera (Yape, Plin, transferencia, efectivo). MANDO solo lo anota; la constancia es opcional.
-- p_from vacío = pago yo. Por alguien sin cuenta lo anota quien organiza.
create or replace function public.ap_party_pay(p_event uuid, p_from uuid, p_to uuid, p_amount numeric, p_method text, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_role text := public._ap_require(p_event, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  ap after_parties;
  v_me uuid := public._ap_my_member(p_event);
  v_from uuid := coalesce(p_from, public._ap_my_member(p_event));
  f after_party_members;
  t after_party_members;
  v_id uuid;
begin
  select * into ap from after_parties where event_id = p_event;
  if ap.mode <> 'fiesta' then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  select * into f from after_party_members where id = v_from and event_id = p_event and kind = 'persona';
  select * into t from after_party_members where id = p_to and event_id = p_event and kind = 'persona';
  if f.id is null or t.id is null or f.id = t.id then raise exception 'Elige quién paga y a quién.' using errcode = '22023'; end if;
  if f.id is distinct from v_me and v_role <> 'aprueba' then
    raise exception 'Anotas los pagos que haces tú.' using errcode = '42501';
  end if;
  if coalesce(p_amount, 0) <= 0 then raise exception 'Escribe cuánto pagaste.' using errcode = '22023'; end if;
  if not (ap.settings->'payment_methods') ? coalesce(p_method, '') then
    raise exception 'Elige cómo pagaste: Yape, Plin, transferencia o efectivo.' using errcode = '22023';
  end if;
  insert into ap_payments (event_id, kind, from_member, to_member, amount, method, note, created_by)
  values (p_event, 'pago', f.id, t.id, round(p_amount, 2), p_method, nullif(trim(coalesce(p_note, '')), ''), auth.uid())
  returning id into v_id;
  perform public._log(p_event, 'after_party',
    format('%s → %s: S/ %s por %s.', f.display_name, t.display_name, to_char(round(p_amount, 2), 'FM999G999G990D00'), p_method),
    1, 'ap_payment', v_id, '{}'::jsonb, false, auth.uid());
  return v_id;
end $$;

-- Confirma quien recibe; por alguien sin cuenta, quien organiza.
create or replace function public.ap_party_confirm(p_payment uuid) returns void
language plpgsql security definer set search_path = public as $$
declare p ap_payments; t after_party_members; v_role text;
begin
  select * into p from ap_payments where id = p_payment;
  if not found or p.void_reason is not null then raise exception 'Ese pago no existe o está anulado.' using errcode = '22023'; end if;
  v_role := public._ap_require(p.event_id, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  if not public._ap_is_party(p.event_id) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  select * into t from after_party_members where id = p.to_member;
  if t.profile_id is distinct from auth.uid() and v_role <> 'aprueba' then
    raise exception 'El pago lo confirma quien lo recibe.' using errcode = '42501';
  end if;
  update ap_payments set confirmed_by = auth.uid(), confirmed_at = now() where id = p_payment and confirmed_at is null;
end $$;

-- ---------------------------------------------------------------------------
-- 10 · Cerrar: cuando todos están en cero
-- ---------------------------------------------------------------------------

create or replace function public.ap_party_close(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._ap_require(p_event, array['aprueba'], 'El After Party lo cierra quien lo organiza.');
  if not public._ap_is_party(p_event) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  if exists (select 1 from public._ap_balances(p_event) b where abs(b.balance) >= 0.01) then
    raise exception 'Todavía hay cuentas pendientes: cierra cuando todos estén en cero.' using errcode = '22023';
  end if;
  update after_parties set status = 'cerrado', closed_at = now(), closed_by = auth.uid() where event_id = p_event;
  perform public._log(p_event, 'after_party', 'After Party cerrado: todos en cero.', 1, 'after_party', p_event, '{}'::jsonb, false, auth.uid());
end $$;

-- ---------------------------------------------------------------------------
-- 11 · Todo lo que ve un invitado, en una sola lectura
-- ---------------------------------------------------------------------------

-- Null = no está invitado (o no hay After Party). En modo cierre devuelve solo el modo.
create or replace function public.ap_party_view(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public._ap_role(p_event); ap after_parties;
begin
  if v_role is null then return null; end if;
  select * into ap from after_parties where event_id = p_event;
  if ap.mode <> 'fiesta' then return jsonb_build_object('mode', ap.mode); end if;
  return jsonb_build_object(
    'mode', 'fiesta', 'role', v_role, 'me', public._ap_my_member(p_event),
    'status', ap.status, 'closed_at', ap.closed_at,
    'party_at', ap.party_at, 'party_place', ap.party_place, 'party_note', ap.party_note,
    'categories', ap.settings->'categories', 'payment_methods', ap.settings->'payment_methods',
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.display_name, 'profile', m.profile_id, 'rsvp', m.rsvp,
                  'organizer', m.ap_role = 'aprueba', 'token', case when v_role = 'aprueba' then m.access_token end) order by m.display_name), '[]'::jsonb)
                from after_party_members m where m.event_id = p_event and m.kind = 'persona' and m.active),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'taken_by', i.taken_by, 'expense', i.expense_id,
                'mine', i.created_by = auth.uid()) order by i.created_at), '[]'::jsonb) from party_items i where i.event_id = p_event),
    'rides', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'driver', r.driver_id, 'rider', r.rider_id, 'pickup', r.pickup) order by r.created_at), '[]'::jsonb)
              from party_rides r where r.event_id = p_event),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'number', e.number, 'what', e.comment, 'amount', e.amount_pen,
                   'category', e.category, 'paid_by', e.paid_by, 'method', e.payment_method, 'mine', e.created_by = auth.uid(),
                   'shares', (select coalesce(jsonb_agg(s.member_id), '[]'::jsonb) from expense_shares s where s.expense_id = e.id and s.amount > 0))
                   order by e.number desc), '[]'::jsonb)
                 from expenses e where e.event_id = p_event and e.status = 'aprobado'),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'from', p.from_member, 'to', p.to_member, 'amount', p.amount,
                   'method', p.method, 'note', p.note, 'confirmed', p.confirmed_at is not null) order by p.paid_at desc), '[]'::jsonb)
                 from ap_payments p where p.event_id = p_event and p.void_reason is null),
    'balances', (select coalesce(jsonb_agg(jsonb_build_object('member', b.member_id, 'balance', b.balance)), '[]'::jsonb)
                 from public._ap_balances(p_event) b),
    'suggestions', public._ap_suggest(p_event),
    'total', (select coalesce(sum(amount_pen), 0) from expenses where event_id = p_event and status = 'aprobado'));
end $$;

-- ---------------------------------------------------------------------------
-- 12 · Permisos de las funciones
-- ---------------------------------------------------------------------------

revoke execute on function public._ap_is_party(uuid) from public, anon;
grant execute on function public._ap_is_party(uuid) to authenticated;
revoke execute on function public._ap_no_report_in_party() from public, anon, authenticated;
revoke execute on function public._ap_on_event_closed() from public, anon, authenticated;
revoke execute on function public._ap_sees_expense(uuid) from public, anon;
revoke execute on function public._ap_sees_payment(uuid) from public, anon;
grant execute on function public._ap_sees_expense(uuid), public._ap_sees_payment(uuid) to authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.ap_save_settings(uuid, jsonb)', 'public.ap_open_party(uuid, timestamptz, text, text)',
    'public.ap_party_update(uuid, timestamptz, text, text)', 'public.ap_party_rsvp(uuid, boolean)',
    'public.ap_party_add_item(uuid, text)', 'public.ap_party_take_item(uuid, boolean)', 'public.ap_party_remove_item(uuid)',
    'public.ap_party_add_ride(uuid, uuid, uuid, text)', 'public.ap_party_remove_ride(uuid)',
    'public.ap_party_add_expense(uuid, jsonb)', 'public.ap_party_void_expense(uuid, text)',
    'public.ap_party_pay(uuid, uuid, uuid, numeric, text, text)', 'public.ap_party_confirm(uuid)',
    'public.ap_party_close(uuid)', 'public.ap_party_view(uuid)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 13 · Chequeo de piezas: suma la 50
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
    (46, 'Mando Cliente',                     to_regclass('public.client_requests') is not null),
    (47, 'App de iPhone',                     public._has_function('delete_my_account')),
    (48, 'After Party',                       to_regclass('public.expenses') is not null),
    (49, 'Revisión: archivos y avisos',      public._has_function('purge_events', 'after-party') and public._has_function('set_org_name')),
    (50, 'After Party en modo fiesta',        to_regclass('public.party_items') is not null)
  ) as t(piece, name, installed)
  where t.piece not in (47, 48) or t.installed
  order by piece
$$;

revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;


-- ===================== 20270115000051_after_party_plan.sql =====================
-- Pieza 51 · After Party: el plan de la fiesta (decisión 161)
--
-- Pedido de Fer del 14/12/2026, sobre el modo fiesta de la pieza 50:
--   * Cada cosa de «¿Qué llevo?» lleva cuánto («2 cajas», «combo para 8») y para cuántos alcanza.
--   * Nadie repite el pedido: una cosa con el mismo nombre no entra dos veces, ni aunque dos la pongan a la vez.
--   * Qué se arma (piqueíto, jama completa, parrilla…): lo define quien organiza o lo vota el equipo.
--   * La invitación: un texto que quien organiza puede retocar, con los datos del evento.
--   * El invitado sin cuenta ve la fiesta en su enlace: día, lugar, quién va y qué lleva cada uno.
--
-- No toca el modo cierre ni el libro de gastos.

begin;

-- ---------------------------------------------------------------------------
-- 1 · Columnas y tabla de votos
-- ---------------------------------------------------------------------------

alter table after_parties add column if not exists party_style text check (party_style is null or party_style ~ '^[a-z_]{2,40}$');
alter table after_parties add column if not exists vote_open boolean not null default false;
alter table after_parties add column if not exists invite_text text check (invite_text is null or length(invite_text) <= 600);
alter table party_items add column if not exists qty text check (qty is null or length(qty) <= 60);
alter table party_items add column if not exists serves int check (serves is null or serves between 1 and 500);

-- Una cosa por nombre en cada fiesta: es lo que impide que dos lleguen con el mismo pollo.
create unique index if not exists party_items_one_per_name on party_items (event_id, lower(trim(title)));

create table if not exists party_votes (
  event_id   uuid not null references after_parties(event_id) on delete cascade,
  member_id  uuid not null references after_party_members(id) on delete cascade,
  style      text not null check (style ~ '^[a-z_]{2,40}$'),
  voted_at   timestamptz not null default now(),
  primary key (event_id, member_id)
);
alter table party_votes enable row level security;
drop policy if exists party_votes_read on party_votes;
create policy party_votes_read on party_votes for select to authenticated using (public._ap_role(event_id) is not null);
grant select on party_votes to authenticated;

-- ---------------------------------------------------------------------------
-- 2 · «¿Qué llevo?» con cantidad, y sin repetir
-- ---------------------------------------------------------------------------

drop function if exists public.ap_party_add_item(uuid, text);

-- Suma algo a la lista. Con p_take, quien lo suma dice de una vez «yo lo llevo».
create or replace function public.ap_party_add_item(
  p_event uuid, p_title text, p_qty text default null, p_serves int default null, p_take boolean default false
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_title text := nullif(trim(coalesce(p_title, '')), '');
  v_qty text := nullif(trim(coalesce(p_qty, '')), '');
  v_me uuid; v_id uuid; x party_items; v_who text;
begin
  perform public._ap_require(p_event, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  if not public._ap_is_party(p_event) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  if v_title is null then raise exception 'Escribe qué hace falta llevar.' using errcode = '22023'; end if;
  if p_serves is not null and (p_serves < 1 or p_serves > 500) then raise exception 'Dime para cuántos alcanza, entre 1 y 500.' using errcode = '22023'; end if;
  v_title := left(v_title, 120);
  v_me := public._ap_my_member(p_event);
  begin
    insert into party_items (event_id, title, qty, serves, taken_by, created_by)
    values (p_event, v_title, left(v_qty, 60), p_serves, case when coalesce(p_take, false) then v_me end, auth.uid())
    returning id into v_id;
  exception when unique_violation then
    select * into x from party_items where event_id = p_event and lower(trim(title)) = lower(v_title);
    select display_name into v_who from after_party_members where id = x.taken_by;
    raise exception '%', case when v_who is null
      then format('«%s» ya está en la lista y sigue libre: tómalo ahí.', x.title)
      else format('«%s» ya está en la lista: lo lleva %s. Si hace falta más, súmalo con otro nombre.', x.title, v_who) end
      using errcode = '23505';
  end;
  return v_id;
end $$;

-- Cuánto y para cuántos alcanza: lo cambia quien lo lleva, quien lo puso o quien organiza.
create or replace function public.ap_party_set_item(p_item uuid, p_qty text, p_serves int) returns void
language plpgsql security definer set search_path = public as $$
declare i party_items; v_role text;
begin
  select * into i from party_items where id = p_item;
  if not found then raise exception 'Eso ya no está en la lista.' using errcode = '22023'; end if;
  v_role := public._ap_require(i.event_id, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  if v_role <> 'aprueba' and i.created_by is distinct from auth.uid() and i.taken_by is distinct from public._ap_my_member(i.event_id) then
    raise exception 'Lo cambia quien lo lleva, quien lo puso o quien organiza.' using errcode = '42501';
  end if;
  if p_serves is not null and (p_serves < 1 or p_serves > 500) then raise exception 'Dime para cuántos alcanza, entre 1 y 500.' using errcode = '22023'; end if;
  update party_items set qty = left(nullif(trim(coalesce(p_qty, '')), ''), 60), serves = p_serves where id = p_item;
end $$;

-- ---------------------------------------------------------------------------
-- 3 · Qué se arma: lo define quien organiza o lo vota el equipo
-- ---------------------------------------------------------------------------

-- Define el plan (o lo borra con null) y cierra la votación.
create or replace function public.ap_party_set_style(p_event uuid, p_style text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._ap_require(p_event, array['aprueba'], 'El plan lo define quien organiza.');
  if not public._ap_is_party(p_event) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  if p_style is not null and p_style !~ '^[a-z_]{2,40}$' then raise exception 'Ese plan no existe.' using errcode = '22023'; end if;
  update after_parties set party_style = p_style, vote_open = false where event_id = p_event;
end $$;

-- Abre o cierra la votación. Al abrirla de nuevo se empieza de cero.
create or replace function public.ap_party_open_vote(p_event uuid, p_open boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._ap_require(p_event, array['aprueba'], 'La votación la abre quien organiza.');
  if not public._ap_is_party(p_event) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  if coalesce(p_open, true) and not (select vote_open from after_parties where event_id = p_event) then
    delete from party_votes where event_id = p_event;
  end if;
  update after_parties set vote_open = coalesce(p_open, true) where event_id = p_event;
end $$;

-- Un voto por invitado; se puede cambiar mientras la votación siga abierta.
create or replace function public.ap_party_vote(p_event uuid, p_style text) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid;
begin
  perform public._ap_require(p_event, array['registra', 'aprueba', 'paga'], 'No estás invitado a este After Party.');
  if not (select vote_open from after_parties where event_id = p_event) then raise exception 'La votación está cerrada.' using errcode = '22023'; end if;
  if p_style is null or p_style !~ '^[a-z_]{2,40}$' then raise exception 'Ese plan no existe.' using errcode = '22023'; end if;
  v_me := public._ap_my_member(p_event);
  if v_me is null then raise exception 'Vota quien está en la lista de invitados.' using errcode = '22023'; end if;
  insert into party_votes (event_id, member_id, style) values (p_event, v_me, p_style)
  on conflict (event_id, member_id) do update set style = excluded.style, voted_at = now();
end $$;

-- ---------------------------------------------------------------------------
-- 4 · La invitación
-- ---------------------------------------------------------------------------

create or replace function public.ap_party_set_invite(p_event uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare v_text text := nullif(trim(coalesce(p_text, '')), '');
begin
  perform public._ap_require(p_event, array['aprueba'], 'La invitación la escribe quien organiza.');
  if not public._ap_is_party(p_event) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  if length(v_text) > 600 then raise exception 'La invitación va en 600 letras como máximo.' using errcode = '22023'; end if;
  update after_parties set invite_text = v_text where event_id = p_event;
end $$;

-- Lo que la invitación puede contar del evento: nombre, días de trabajo, actividades y equipo. Sin datos de nadie.
create or replace function public._ap_party_facts(p_event uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'event', e.name,
    'days', (select count(distinct (r.planned_start at time zone e.timezone)::date)::int from route_items r where r.event_id = e.id),
    'activities', (select count(*)::int from route_items r where r.event_id = e.id),
    'team', (select count(*)::int from event_members m where m.event_id = e.id))
  from events e where e.id = p_event
$$;

-- ---------------------------------------------------------------------------
-- 5 · La lectura de la fiesta y el enlace del invitado sin cuenta
-- ---------------------------------------------------------------------------

create or replace function public.ap_party_view(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public._ap_role(p_event); ap after_parties;
begin
  if v_role is null then return null; end if;
  select * into ap from after_parties where event_id = p_event;
  if ap.mode <> 'fiesta' then return jsonb_build_object('mode', ap.mode); end if;
  return jsonb_build_object(
    'mode', 'fiesta', 'role', v_role, 'me', public._ap_my_member(p_event),
    'status', ap.status, 'closed_at', ap.closed_at,
    'party_at', ap.party_at, 'party_place', ap.party_place, 'party_note', ap.party_note,
    'style', ap.party_style, 'vote_open', ap.vote_open, 'invite_text', ap.invite_text,
    'votes', (select coalesce(jsonb_agg(jsonb_build_object('style', t.style, 'n', t.n) order by t.n desc, t.style), '[]'::jsonb)
              from (select v.style, count(*)::int as n from party_votes v
                    join after_party_members m on m.id = v.member_id and m.active
                    where v.event_id = p_event group by v.style) t),
    'my_vote', (select v.style from party_votes v where v.event_id = p_event and v.member_id = public._ap_my_member(p_event)),
    'facts', public._ap_party_facts(p_event),
    'categories', ap.settings->'categories', 'payment_methods', ap.settings->'payment_methods',
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.display_name, 'profile', m.profile_id, 'rsvp', m.rsvp,
                  'organizer', m.ap_role = 'aprueba', 'token', case when v_role = 'aprueba' then m.access_token end) order by m.display_name), '[]'::jsonb)
                from after_party_members m where m.event_id = p_event and m.kind = 'persona' and m.active),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'qty', i.qty, 'serves', i.serves, 'taken_by', i.taken_by, 'expense', i.expense_id,
                'mine', i.created_by = auth.uid()) order by i.created_at), '[]'::jsonb) from party_items i where i.event_id = p_event),
    'rides', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'driver', r.driver_id, 'rider', r.rider_id, 'pickup', r.pickup) order by r.created_at), '[]'::jsonb)
              from party_rides r where r.event_id = p_event),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'number', e.number, 'what', e.comment, 'amount', e.amount_pen,
                   'category', e.category, 'paid_by', e.paid_by, 'method', e.payment_method, 'mine', e.created_by = auth.uid(),
                   'shares', (select coalesce(jsonb_agg(s.member_id), '[]'::jsonb) from expense_shares s where s.expense_id = e.id and s.amount > 0))
                   order by e.number desc), '[]'::jsonb)
                 from expenses e where e.event_id = p_event and e.status = 'aprobado'),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'from', p.from_member, 'to', p.to_member, 'amount', p.amount,
                   'method', p.method, 'note', p.note, 'confirmed', p.confirmed_at is not null) order by p.paid_at desc), '[]'::jsonb)
                 from ap_payments p where p.event_id = p_event and p.void_reason is null),
    'balances', (select coalesce(jsonb_agg(jsonb_build_object('member', b.member_id, 'balance', b.balance)), '[]'::jsonb)
                 from public._ap_balances(p_event) b),
    'suggestions', public._ap_suggest(p_event),
    'total', (select coalesce(sum(amount_pen), 0) from expenses where event_id = p_event and status = 'aprobado'));
end $$;

-- El enlace privado de quien no tiene cuenta: en modo fiesta también lleva el plan (día, lugar, quién va, qué lleva cada uno).
create or replace function public.ap_member_view(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m after_party_members; v_bal numeric;
begin
  select * into m from after_party_members where access_token = p_token and active;
  if not found then return null; end if;
  select balance into v_bal from public._ap_balances(m.event_id) where member_id = m.id;
  return jsonb_build_object(
    'name', m.display_name,
    'event', (select name from events where id = m.event_id),
    'status', (select status from after_parties where event_id = m.event_id),
    'party', (select case when ap.mode = 'fiesta' then jsonb_build_object(
                'at', ap.party_at, 'place', ap.party_place, 'note', ap.party_note, 'style', ap.party_style,
                'invite_text', ap.invite_text, 'timezone', (select timezone from events where id = m.event_id),
                'rsvp', m.rsvp, 'facts', public._ap_party_facts(m.event_id),
                'going', (select coalesce(jsonb_agg(g.display_name order by g.display_name), '[]'::jsonb) from after_party_members g
                          where g.event_id = m.event_id and g.kind = 'persona' and g.active and g.rsvp = 'voy'),
                'items', (select coalesce(jsonb_agg(jsonb_build_object('title', i.title, 'qty', i.qty, 'mine', i.taken_by = m.id,
                            'who', (select display_name from after_party_members t where t.id = i.taken_by)) order by i.created_at), '[]'::jsonb)
                          from party_items i where i.event_id = m.event_id)) end
              from after_parties ap where ap.event_id = m.event_id),
    'balance', coalesce(v_bal, 0),
    'suggestions', (select coalesce(jsonb_agg(x || jsonb_build_object(
                      'from_name', (select display_name from after_party_members where id = (x->>'from')::uuid),
                      'to_name', (select display_name from after_party_members where id = (x->>'to')::uuid))), '[]'::jsonb)
                    from jsonb_array_elements(public._ap_suggest(m.event_id)) x
                    where (x->>'from')::uuid = m.id or (x->>'to')::uuid = m.id),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('number', e.number, 'category', e.category, 'amount', e.amount_pen,
                   'status', e.status, 'paid_by_me', e.paid_by = m.id,
                   'my_share', (select amount from expense_shares where expense_id = e.id and member_id = m.id)) order by e.number), '[]'::jsonb)
                 from expenses e where e.event_id = m.event_id and e.status in ('aprobado', 'por_aprobar')
                   and (e.paid_by = m.id or exists (select 1 from expense_shares s where s.expense_id = e.id and s.member_id = m.id and s.amount > 0)))
  );
end $$;

-- ---------------------------------------------------------------------------
-- 6 · Permisos
-- ---------------------------------------------------------------------------

revoke execute on function public._ap_party_facts(uuid) from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.ap_party_add_item(uuid, text, text, int, boolean)', 'public.ap_party_set_item(uuid, text, int)',
    'public.ap_party_set_style(uuid, text)', 'public.ap_party_open_vote(uuid, boolean)', 'public.ap_party_vote(uuid, text)',
    'public.ap_party_set_invite(uuid, text)', 'public.ap_party_view(uuid)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 7 · Chequeo de piezas: suma la 51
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
    (46, 'Mando Cliente',                     to_regclass('public.client_requests') is not null),
    (47, 'App de iPhone',                     public._has_function('delete_my_account')),
    (48, 'After Party',                       to_regclass('public.expenses') is not null),
    (49, 'Revisión: archivos y avisos',      public._has_function('purge_events', 'after-party') and public._has_function('set_org_name')),
    (50, 'After Party en modo fiesta',        to_regclass('public.party_items') is not null),
    (51, 'After Party: plan de la fiesta',    to_regclass('public.party_votes') is not null)
  ) as t(piece, name, installed)
  where t.piece not in (47, 48) or t.installed
  order by piece
$$;

revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;


-- ===================== 20270116000052_after_party_invitacion.sql =====================
-- Pieza 52 · After Party: la invitación con foto (decisión 162)
--
-- Pedido de Fer del 14/12/2026: la invitación deja de ser solo texto. Quien organiza elige una de cuatro
-- plantillas con foto («Cansados pero felices», «Nos merecemos celebrar», «¡En el último trago nos vamos!»,
-- «¡Felicidad! ¡Por fin unas chelas!»). Aquí solo se guarda cuál eligió; las fotos y las frases viven en la app.

begin;

alter table after_parties add column if not exists invite_template text check (invite_template is null or invite_template ~ '^[a-z_]{2,40}$');

-- Elige la plantilla de la invitación. Null vuelve a la que MANDO pone por defecto.
create or replace function public.ap_party_set_template(p_event uuid, p_template text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform public._ap_require(p_event, array['aprueba'], 'La invitación la arma quien organiza.');
  if not public._ap_is_party(p_event) then raise exception 'Este After Party no está en modo fiesta.' using errcode = '22023'; end if;
  if p_template is not null and p_template !~ '^[a-z_]{2,40}$' then raise exception 'Esa plantilla no existe.' using errcode = '22023'; end if;
  update after_parties set invite_template = p_template where event_id = p_event;
end $$;

revoke execute on function public.ap_party_set_template(uuid, text) from public, anon;
grant execute on function public.ap_party_set_template(uuid, text) to authenticated;

-- La lectura de la fiesta y el enlace del invitado sin cuenta llevan la plantilla elegida ('' = ninguna todavía).
create or replace function public.ap_party_view(p_event uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_role text := public._ap_role(p_event); ap after_parties;
begin
  if v_role is null then return null; end if;
  select * into ap from after_parties where event_id = p_event;
  if ap.mode <> 'fiesta' then return jsonb_build_object('mode', ap.mode); end if;
  return jsonb_build_object(
    'mode', 'fiesta', 'role', v_role, 'me', public._ap_my_member(p_event),
    'status', ap.status, 'closed_at', ap.closed_at,
    'party_at', ap.party_at, 'party_place', ap.party_place, 'party_note', ap.party_note,
    'style', ap.party_style, 'vote_open', ap.vote_open, 'invite_text', ap.invite_text, 'invite_template', coalesce(ap.invite_template, ''),
    'votes', (select coalesce(jsonb_agg(jsonb_build_object('style', t.style, 'n', t.n) order by t.n desc, t.style), '[]'::jsonb)
              from (select v.style, count(*)::int as n from party_votes v
                    join after_party_members m on m.id = v.member_id and m.active
                    where v.event_id = p_event group by v.style) t),
    'my_vote', (select v.style from party_votes v where v.event_id = p_event and v.member_id = public._ap_my_member(p_event)),
    'facts', public._ap_party_facts(p_event),
    'categories', ap.settings->'categories', 'payment_methods', ap.settings->'payment_methods',
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.display_name, 'profile', m.profile_id, 'rsvp', m.rsvp,
                  'organizer', m.ap_role = 'aprueba', 'token', case when v_role = 'aprueba' then m.access_token end) order by m.display_name), '[]'::jsonb)
                from after_party_members m where m.event_id = p_event and m.kind = 'persona' and m.active),
    'items', (select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'title', i.title, 'qty', i.qty, 'serves', i.serves, 'taken_by', i.taken_by, 'expense', i.expense_id,
                'mine', i.created_by = auth.uid()) order by i.created_at), '[]'::jsonb) from party_items i where i.event_id = p_event),
    'rides', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'driver', r.driver_id, 'rider', r.rider_id, 'pickup', r.pickup) order by r.created_at), '[]'::jsonb)
              from party_rides r where r.event_id = p_event),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'number', e.number, 'what', e.comment, 'amount', e.amount_pen,
                   'category', e.category, 'paid_by', e.paid_by, 'method', e.payment_method, 'mine', e.created_by = auth.uid(),
                   'shares', (select coalesce(jsonb_agg(s.member_id), '[]'::jsonb) from expense_shares s where s.expense_id = e.id and s.amount > 0))
                   order by e.number desc), '[]'::jsonb)
                 from expenses e where e.event_id = p_event and e.status = 'aprobado'),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'from', p.from_member, 'to', p.to_member, 'amount', p.amount,
                   'method', p.method, 'note', p.note, 'confirmed', p.confirmed_at is not null) order by p.paid_at desc), '[]'::jsonb)
                 from ap_payments p where p.event_id = p_event and p.void_reason is null),
    'balances', (select coalesce(jsonb_agg(jsonb_build_object('member', b.member_id, 'balance', b.balance)), '[]'::jsonb)
                 from public._ap_balances(p_event) b),
    'suggestions', public._ap_suggest(p_event),
    'total', (select coalesce(sum(amount_pen), 0) from expenses where event_id = p_event and status = 'aprobado'));
end $$;

create or replace function public.ap_member_view(p_token uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m after_party_members; v_bal numeric;
begin
  select * into m from after_party_members where access_token = p_token and active;
  if not found then return null; end if;
  select balance into v_bal from public._ap_balances(m.event_id) where member_id = m.id;
  return jsonb_build_object(
    'name', m.display_name,
    'event', (select name from events where id = m.event_id),
    'status', (select status from after_parties where event_id = m.event_id),
    'party', (select case when ap.mode = 'fiesta' then jsonb_build_object(
                'at', ap.party_at, 'place', ap.party_place, 'note', ap.party_note, 'style', ap.party_style,
                'invite_text', ap.invite_text, 'invite_template', coalesce(ap.invite_template, ''), 'timezone', (select timezone from events where id = m.event_id),
                'rsvp', m.rsvp, 'facts', public._ap_party_facts(m.event_id),
                'going', (select coalesce(jsonb_agg(g.display_name order by g.display_name), '[]'::jsonb) from after_party_members g
                          where g.event_id = m.event_id and g.kind = 'persona' and g.active and g.rsvp = 'voy'),
                'items', (select coalesce(jsonb_agg(jsonb_build_object('title', i.title, 'qty', i.qty, 'mine', i.taken_by = m.id,
                            'who', (select display_name from after_party_members t where t.id = i.taken_by)) order by i.created_at), '[]'::jsonb)
                          from party_items i where i.event_id = m.event_id)) end
              from after_parties ap where ap.event_id = m.event_id),
    'balance', coalesce(v_bal, 0),
    'suggestions', (select coalesce(jsonb_agg(x || jsonb_build_object(
                      'from_name', (select display_name from after_party_members where id = (x->>'from')::uuid),
                      'to_name', (select display_name from after_party_members where id = (x->>'to')::uuid))), '[]'::jsonb)
                    from jsonb_array_elements(public._ap_suggest(m.event_id)) x
                    where (x->>'from')::uuid = m.id or (x->>'to')::uuid = m.id),
    'expenses', (select coalesce(jsonb_agg(jsonb_build_object('number', e.number, 'category', e.category, 'amount', e.amount_pen,
                   'status', e.status, 'paid_by_me', e.paid_by = m.id,
                   'my_share', (select amount from expense_shares where expense_id = e.id and member_id = m.id)) order by e.number), '[]'::jsonb)
                 from expenses e where e.event_id = m.event_id and e.status in ('aprobado', 'por_aprobar')
                   and (e.paid_by = m.id or exists (select 1 from expense_shares s where s.expense_id = e.id and s.member_id = m.id and s.amount > 0)))
  );
end $$;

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
    (46, 'Mando Cliente',                     to_regclass('public.client_requests') is not null),
    (47, 'App de iPhone',                     public._has_function('delete_my_account')),
    (48, 'After Party',                       to_regclass('public.expenses') is not null),
    (49, 'Revisión: archivos y avisos',      public._has_function('purge_events', 'after-party') and public._has_function('set_org_name')),
    (50, 'After Party en modo fiesta',        to_regclass('public.party_items') is not null),
    (51, 'After Party: plan de la fiesta',    to_regclass('public.party_votes') is not null),
    (52, 'After Party: invitación con foto',  public._has_column('after_parties', 'invite_template'))
  ) as t(piece, name, installed)
  where t.piece not in (47, 48) or t.installed
  order by piece
$$;

revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;


-- ===================== 20270117000053_ia_de_mando.sql =====================
-- Pieza 53 · La IA de MANDO en la bitácora (decisión 164)
-- La IA tiene nombre propio en todo MANDO: «la IA de MANDO». Esta pieza cambia las tres
-- frases que la base escribe en la bitácora. No toca tablas ni datos: las notas ya escritas
-- se quedan como están; las nuevas salen con el nombre.

begin;

create or replace function public.accept_brief_recommendations(p_event uuid, p_items jsonb) returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_count int;
  v_version int;
begin
  perform public._require_team(p_event);
  if not public.is_event_backend(p_event) then
    raise exception 'Las recomendaciones del brief las acepta el backend.' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Faltan las recomendaciones.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count > 40 or length(p_items::text) > 20000 then
    raise exception 'Son demasiadas recomendaciones para guardar.' using errcode = '22023';
  end if;
  select version into v_version from event_briefs where event_id = p_event;
  return public._log(p_event, 'brief_recommendations_accepted',
    format('%s leyó %s recomendaciones de la IA de MANDO sobre el brief y decidió continuar.', public._actor_name(v_me), v_count),
    1, 'brief', p_event, jsonb_build_object('version', v_version, 'items', p_items), false, v_me);
end $$;

create or replace function public.record_document_review(
  p_requirement uuid, p_verdict text, p_summary text, p_expires_on date default null
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v event_requirements;
  v_summary text := left(nullif(trim(coalesce(p_summary, '')), ''), 400);
  v_reject boolean;
  v_label text;
begin
  select * into v from event_requirements where id = p_requirement for update;
  if not found then
    raise exception 'No tienes permiso para operar este evento.' using errcode = '42501';
  end if;
  perform public._require_team(v.event_id);
  if p_verdict not in ('vigente', 'sin_fecha', 'vencido', 'no_corresponde', 'ilegible') then
    raise exception 'Resultado de revisión desconocido.' using errcode = '22023';
  end if;
  if v.status <> 'done' or v.file_path is null then
    raise exception 'Primero adjunta el documento.' using errcode = '22023';
  end if;
  -- Solo se revisa lo que se acaba de subir: no sirve para reabrir documentos viejos de otros.
  if v.done_at < now() - interval '30 minutes' then
    raise exception 'La revisión se hace al adjuntar el documento.' using errcode = '22023';
  end if;

  v_reject := p_verdict in ('vencido', 'no_corresponde', 'ilegible');
  v_label := case p_verdict
    when 'vigente' then 'pase concedido, vigente' || coalesce(format(' hasta el %s', to_char(p_expires_on, 'DD/MM/YYYY')), '')
    when 'sin_fecha' then 'pase concedido, no muestra fecha de vencimiento'
    when 'vencido' then 'VENCIDO' || coalesce(format(' desde el %s', to_char(p_expires_on, 'DD/MM/YYYY')), '')
    when 'no_corresponde' then 'NO CORRESPONDE a lo que se pide'
    else 'NO SE LEE BIEN, hay que volver a tomar la foto' end;

  perform public._log(v.event_id, 'requirement_updated',
    format('Revisión de la IA de MANDO sobre «%s»: %s.%s%s', v.title, v_label,
      coalesce(' ' || v_summary, ''),
      case when v_reject then ' El documento vuelve a pendiente.' else '' end),
    case when v_reject then 3 else 1 end, 'requirement', v.id,
    jsonb_build_object('ai_review', p_verdict, 'expires_on', p_expires_on, 'file', v.file_name), false, auth.uid());

  if v_reject then
    update event_requirements
      set status = 'pending', done_by = null, done_at = null, sworn_at = null,
          note = left(format('Rechazado por la IA de MANDO: %s', v_label), 500)
      where id = v.id;
    perform public._evaluate_requirement_rules(v.event_id);
  end if;
  return p_verdict;
end $$;

create or replace function public.set_event_zone_sheet(p_event uuid, p_sheet jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
begin
  if not public.is_event_backend(p_event) and public._my_level(p_event) > 2 then
    raise exception 'La ficha de zona la guarda el backend o el productor a cargo.' using errcode = '42501';
  end if;
  if p_sheet is not null and (jsonb_typeof(p_sheet) <> 'object' or length(p_sheet::text) > 40000) then
    raise exception 'La ficha de zona no es válida.' using errcode = '22023';
  end if;

  update events set zone_sheet = p_sheet, zone_sheet_at = case when p_sheet is null then null else now() end
   where id = p_event;

  perform public._log(p_event, 'zone_sheet_updated',
    case when p_sheet is null
      then format('%s quitó la ficha de zona del lugar.', public._actor_name(v_me))
      else format('%s guardó la ficha de zona del lugar (referencia de la IA de MANDO, por confirmar en la visita técnica).', public._actor_name(v_me))
    end,
    1, 'event', p_event, jsonb_build_object('lugar', p_sheet->>'lugar'), false, v_me);
end $$;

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
    (46, 'Mando Cliente',                     to_regclass('public.client_requests') is not null),
    (47, 'App de iPhone',                     public._has_function('delete_my_account')),
    (48, 'After Party',                       to_regclass('public.expenses') is not null),
    (49, 'Revisión: archivos y avisos',      public._has_function('purge_events', 'after-party') and public._has_function('set_org_name')),
    (50, 'After Party en modo fiesta',        to_regclass('public.party_items') is not null),
    (51, 'After Party: plan de la fiesta',    to_regclass('public.party_votes') is not null),
    (52, 'After Party: invitación con foto',  public._has_column('after_parties', 'invite_template')),
    (53, 'La IA de MANDO en la bitácora',     public._has_function('record_document_review', 'la IA de MANDO'))
  ) as t(piece, name, installed)
  where t.piece not in (47, 48) or t.installed
  order by piece
$$;

revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;


commit;


-- ===================== 20270118000054_whatsapp.sql =====================
-- Pieza 54 · WhatsApp (decisión 165): el código de ingreso y las invitaciones también llegan por WhatsApp.
--
-- Cómo funciona:
--   * Proveedor: la API oficial de WhatsApp de Meta (WhatsApp Cloud API), sin intermediarios.
--   * La clave de Meta (token) y el número de WhatsApp de MANDO viven SOLO en esta base, en app_settings.
--     Nadie la puede leer desde la app: se escribe una vez desde «Panel → WhatsApp» y nunca se vuelve a mostrar.
--   * La base manda los mensajes ella misma con pg_net (igual que los avisos al iPhone).
--   * Código de ingreso: Supabase genera el código de 6 dígitos y, con el «Send SMS hook», se lo entrega a
--     public.mando_whatsapp_code_hook, que lo manda por WhatsApp con la plantilla de autenticación aprobada.
--     En Supabase: Authentication → Sign In / Providers → Phone activado, y Authentication → Hooks →
--     «Send SMS hook» = Postgres, función public.mando_whatsapp_code_hook.
--   * Cada persona activa su número una vez en «Mi perfil» (le llega un código por WhatsApp para confirmar que
--     el número es suyo). Desde ahí puede entrar con su número en lugar del correo.
--   * Invitaciones: si el backend escribe el WhatsApp de la persona, la invitación sale también por WhatsApp
--     con la plantilla de invitación aprobada.
-- Se puede correr más de una vez.

begin;

-- Registro de lo que salió por WhatsApp. Sin el número completo: solo los 4 últimos dígitos.
create table if not exists whatsapp_log (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('codigo', 'invitacion', 'prueba')),
  phone_tail  text,
  request_id  bigint,
  note        text,
  created_by  uuid,
  created_at  timestamptz not null default now()
);
alter table whatsapp_log enable row level security;  -- sin políticas: se lee solo con whatsapp_status()
revoke all on whatsapp_log from anon, authenticated;
grant all on whatsapp_log to service_role;

-- El WhatsApp que el backend escribió al invitar (opcional).
alter table invitations add column if not exists phone text
  check (phone is null or phone ~ '^\+[0-9]{8,15}$');

-- Número a formato internacional: «987 654 321» → «+51987654321». Perú por defecto. Nulo si no es un número.
create or replace function public._whatsapp_phone(p_phone text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if v like '00%' then v := substr(v, 3); end if;
  if length(v) = 9 and left(v, 1) = '9' then v := '51' || v; end if;
  if length(v) < 8 or length(v) > 15 then return null; end if;
  return '+' || v;
end $$;

-- Envía un mensaje por la API de WhatsApp. Nunca devuelve ni registra la clave.
-- Devuelve el id del pedido de pg_net, o nulo si WhatsApp no está conectado o no hay pg_net.
create or replace function public._whatsapp_send(p_kind text, p_to text, p_template text, p_components jsonb, p_by uuid default null)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_token text := (select value from app_settings where key = 'whatsapp_token');
  v_phone_id text := (select value from app_settings where key = 'whatsapp_phone_id');
  v_version text := coalesce((select value from app_settings where key = 'whatsapp_api_version'), 'v24.0');
  v_lang text := coalesce((select value from app_settings where key = 'whatsapp_lang'), 'es');
  v_to text := regexp_replace(coalesce(p_to, ''), '[^0-9]', '', 'g');
  v_request bigint;
  v_note text;
begin
  if v_token is null or v_phone_id is null then
    v_note := 'sin_conectar';
  elsif to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is null then
    v_note := 'sin_pg_net';
  else
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 8000)'
      into v_request
      using format('https://graph.facebook.com/%s/%s/messages', v_version, v_phone_id),
            jsonb_build_object(
              'messaging_product', 'whatsapp',
              'recipient_type', 'individual',
              'to', v_to,
              'type', 'template',
              'template', jsonb_build_object('name', p_template, 'language', jsonb_build_object('code', v_lang),
                                             'components', coalesce(p_components, '[]'::jsonb))),
            jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_token);
  end if;
  insert into whatsapp_log (kind, phone_tail, request_id, note, created_by)
  values (p_kind, right(v_to, 4), v_request, v_note, p_by);
  return v_request;
end $$;
revoke execute on function public._whatsapp_send(text, text, text, jsonb, uuid) from public, anon, authenticated;

-- «Send SMS hook» de Supabase: recibe el código y lo manda por WhatsApp (plantilla de autenticación con
-- botón «Copiar código»). Si WhatsApp no está conectado, Supabase muestra el error y no se manda nada.
create or replace function public.mando_whatsapp_code_hook(event jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := event #>> '{user,phone}';
  v_otp text := event #>> '{sms,otp}';
  v_template text := coalesce((select value from app_settings where key = 'whatsapp_template_codigo'), 'codigo_mando');
  v_request bigint;
begin
  if coalesce(v_phone, '') = '' or coalesce(v_otp, '') !~ '^[0-9]{4,10}$' then
    return jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'Falta el número o el código.'));
  end if;
  if not exists (select 1 from app_settings where key = 'whatsapp_token') then
    return jsonb_build_object('error', jsonb_build_object('http_code', 503, 'message', 'WhatsApp aún no está conectado en MANDO.'));
  end if;
  v_request := public._whatsapp_send('codigo', v_phone, v_template,
    jsonb_build_array(
      jsonb_build_object('type', 'body', 'parameters', jsonb_build_array(jsonb_build_object('type', 'text', 'text', v_otp))),
      jsonb_build_object('type', 'button', 'sub_type', 'url', 'index', '0',
                         'parameters', jsonb_build_array(jsonb_build_object('type', 'text', 'text', v_otp)))),
    nullif(event #>> '{user,id}', '')::uuid);
  return '{}'::jsonb;
exception when others then
  return jsonb_build_object('error', jsonb_build_object('http_code', 500, 'message', 'No se pudo mandar el código por WhatsApp.'));
end $$;
revoke execute on function public.mando_whatsapp_code_hook(jsonb) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant execute on function public.mando_whatsapp_code_hook(jsonb) to supabase_auth_admin';
  end if;
end $$;

-- Quién puede conectar WhatsApp: un backend (admin de una productora). El primero que lo conecta queda como
-- responsable; después solo esa persona puede cambiar la clave o desconectarlo.
create or replace function public._whatsapp_can_manage() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from organization_members where profile_id = auth.uid() and is_admin)
     and coalesce((select value from app_settings where key = 'whatsapp_owner') = auth.uid()::text,
                  not exists (select 1 from app_settings where key = 'whatsapp_owner'))
$$;
revoke execute on function public._whatsapp_can_manage() from public, anon;

create or replace function public.set_whatsapp_config(
  p_phone_id text, p_token text, p_template_codigo text default null, p_template_invitacion text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_phone_id text := regexp_replace(coalesce(p_phone_id, ''), '\s', '', 'g');
  v_token text := regexp_replace(coalesce(p_token, ''), '\s', '', 'g');
begin
  if not public._whatsapp_can_manage() then
    raise exception 'Solo el backend que conectó WhatsApp puede cambiarlo.' using errcode = '42501';
  end if;
  if v_phone_id !~ '^[0-9]{6,30}$' then
    raise exception 'El «Identificador del número de teléfono» son solo números. Cópialo de Meta.' using errcode = '22023';
  end if;
  if v_token <> '' and (length(v_token) < 40 or length(v_token) > 1000) then
    raise exception 'La clave (token) no parece completa. Cópiala de nuevo desde Meta.' using errcode = '22023';
  end if;
  if v_token = '' and not exists (select 1 from app_settings where key = 'whatsapp_token') then
    raise exception 'Pega la clave (token) de Meta.' using errcode = '22023';
  end if;
  insert into app_settings (key, value) values ('whatsapp_phone_id', v_phone_id)
    on conflict (key) do update set value = excluded.value, updated_at = now();
  if v_token <> '' then
    insert into app_settings (key, value) values ('whatsapp_token', v_token)
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  if nullif(trim(p_template_codigo), '') is not null then
    insert into app_settings (key, value) values ('whatsapp_template_codigo', lower(trim(p_template_codigo)))
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  if nullif(trim(p_template_invitacion), '') is not null then
    insert into app_settings (key, value) values ('whatsapp_template_invitacion', lower(trim(p_template_invitacion)))
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  insert into app_settings (key, value) values ('whatsapp_owner', auth.uid()::text)
    on conflict (key) do nothing;
end $$;
revoke execute on function public.set_whatsapp_config(text, text, text, text) from public, anon;
grant execute on function public.set_whatsapp_config(text, text, text, text) to authenticated;

create or replace function public.disconnect_whatsapp() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public._whatsapp_can_manage() then
    raise exception 'Solo el backend que conectó WhatsApp puede desconectarlo.' using errcode = '42501';
  end if;
  delete from app_settings where key in ('whatsapp_token', 'whatsapp_phone_id', 'whatsapp_owner');
end $$;
revoke execute on function public.disconnect_whatsapp() from public, anon;
grant execute on function public.disconnect_whatsapp() to authenticated;

-- Estado para «Panel → WhatsApp». Nunca devuelve la clave: solo si está, el final del número y los últimos envíos.
create or replace function public.whatsapp_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_recent jsonb;
begin
  if auth.uid() is null or not exists (select 1 from organization_members where profile_id = auth.uid() and is_admin) then
    raise exception 'Solo un backend ve el estado de WhatsApp.' using errcode = '42501';
  end if;
  if to_regclass('net._http_response') is not null then
    execute $q$
      select coalesce(jsonb_agg(x order by x.at desc), '[]'::jsonb) from (
        select l.kind, l.phone_tail, l.created_at as at, l.note, r.status_code,
               left(coalesce(r.error_msg, case when r.status_code >= 300 then r.content end), 300) as error
          from whatsapp_log l left join net._http_response r on r.id = l.request_id
         order by l.created_at desc limit 8) x $q$ into v_recent;
  else
    select coalesce(jsonb_agg(x order by x.at desc), '[]'::jsonb) into v_recent from (
      select l.kind, l.phone_tail, l.created_at as at, l.note, null::int as status_code, null::text as error
        from whatsapp_log l order by l.created_at desc limit 8) x;
  end if;
  return jsonb_build_object(
    'connected', exists (select 1 from app_settings where key = 'whatsapp_token')
                 and exists (select 1 from app_settings where key = 'whatsapp_phone_id'),
    'phone_id_tail', right((select value from app_settings where key = 'whatsapp_phone_id'), 4),
    'can_manage', public._whatsapp_can_manage(),
    'template_codigo', coalesce((select value from app_settings where key = 'whatsapp_template_codigo'), 'codigo_mando'),
    'template_invitacion', coalesce((select value from app_settings where key = 'whatsapp_template_invitacion'), 'invitacion_mando'),
    'pg_net', to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is not null,
    'recent', v_recent);
end $$;
revoke execute on function public.whatsapp_status() from public, anon;
grant execute on function public.whatsapp_status() to authenticated;

-- Para la app: ¿se puede mandar por WhatsApp? (sí/no, cualquiera con sesión)
create or replace function public.whatsapp_ready() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_settings where key = 'whatsapp_token')
     and exists (select 1 from app_settings where key = 'whatsapp_phone_id')
$$;
revoke execute on function public.whatsapp_ready() from public;
grant execute on function public.whatsapp_ready() to anon, authenticated;

-- Invitación por WhatsApp. Solo el backend del evento. Guarda el número en la invitación.
-- Plantilla de invitación (5 variables): nombre, quién invita, evento, cargo, enlace.
create or replace function public.send_whatsapp_invitation(p_invitation uuid, p_phone text, p_inviter text, p_link text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_inv invitations;
  v_event text;
  v_phone text := public._whatsapp_phone(p_phone);
  v_template text := coalesce((select value from app_settings where key = 'whatsapp_template_invitacion'), 'invitacion_mando');
  v_request bigint;
begin
  select * into v_inv from invitations where id = p_invitation;
  if v_inv.id is null or not public.is_event_backend(v_inv.event_id) then
    raise exception 'No tienes permiso para mandar esa invitación.' using errcode = '42501';
  end if;
  if v_inv.accepted_at is not null or v_inv.revoked_at is not null then
    raise exception 'Esa invitación ya no está pendiente.' using errcode = '22023';
  end if;
  if v_phone is null then
    raise exception 'Escribe un WhatsApp válido, por ejemplo 987 654 321.' using errcode = '22023';
  end if;
  if coalesce(p_link, '') !~ '^https://[^\s]+$' then
    raise exception 'Falta el enlace de la invitación.' using errcode = '22023';
  end if;
  update invitations set phone = v_phone where id = p_invitation;
  if not public.whatsapp_ready() then return false; end if;
  select name into v_event from events where id = v_inv.event_id;
  v_request := public._whatsapp_send('invitacion', v_phone, v_template,
    jsonb_build_array(jsonb_build_object('type', 'body', 'parameters', jsonb_build_array(
      jsonb_build_object('type', 'text', 'text', left(v_inv.full_name, 60)),
      jsonb_build_object('type', 'text', 'text', left(coalesce(nullif(trim(p_inviter), ''), 'El equipo de producción'), 60)),
      jsonb_build_object('type', 'text', 'text', left(coalesce(v_event, 'el evento'), 80)),
      jsonb_build_object('type', 'text', 'text', left(v_inv.title, 60)),
      jsonb_build_object('type', 'text', 'text', left(p_link, 300))))),
    auth.uid());
  return v_request is not null;
end $$;
revoke execute on function public.send_whatsapp_invitation(uuid, text, text, text) from public, anon;
grant execute on function public.send_whatsapp_invitation(uuid, text, text, text) to authenticated;

-- El WhatsApp con que me invitaron, para proponérmelo al activar mi número en «Mi perfil».
create or replace function public.my_invited_phone() returns text
language sql stable security definer set search_path = public as $$
  select phone from invitations where accepted_by = auth.uid() and phone is not null order by accepted_at desc nulls last limit 1
$$;
revoke execute on function public.my_invited_phone() from public, anon;
grant execute on function public.my_invited_phone() to authenticated;

-- Chequeo de piezas: suma la 54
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
    (46, 'Mando Cliente',                     to_regclass('public.client_requests') is not null),
    (47, 'App de iPhone',                     public._has_function('delete_my_account')),
    (48, 'After Party',                       to_regclass('public.expenses') is not null),
    (49, 'Revisión: archivos y avisos',      public._has_function('purge_events', 'after-party') and public._has_function('set_org_name')),
    (50, 'After Party en modo fiesta',        to_regclass('public.party_items') is not null),
    (51, 'After Party: plan de la fiesta',    to_regclass('public.party_votes') is not null),
    (52, 'After Party: invitación con foto',  public._has_column('after_parties', 'invite_template')),
    (53, 'La IA de MANDO en la bitácora',     public._has_function('record_document_review', 'la IA de MANDO')),
    (54, 'WhatsApp',                          public._has_function('mando_whatsapp_code_hook'))
  ) as t(piece, name, installed)
  where t.piece not in (47, 48) or t.installed
  order by piece
$$;

revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;


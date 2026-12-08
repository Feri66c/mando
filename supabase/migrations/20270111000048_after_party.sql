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

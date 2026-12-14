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

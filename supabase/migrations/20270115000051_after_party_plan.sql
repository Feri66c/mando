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

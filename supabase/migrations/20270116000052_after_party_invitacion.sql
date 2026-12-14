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

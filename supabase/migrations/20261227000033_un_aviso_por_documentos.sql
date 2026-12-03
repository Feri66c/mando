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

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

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

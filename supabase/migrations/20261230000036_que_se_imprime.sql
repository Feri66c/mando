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

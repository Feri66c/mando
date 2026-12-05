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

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

-- Pieza 47 · App de iPhone (decisión 150).
--
-- Apple exige que quien crea una cuenta dentro de la app también pueda eliminarla desde la app (guía 5.1.1(v)).
--   1. delete_my_account(): la persona elimina su cuenta. Como la bitácora no se borra (regla de oro), el perfil no se
--      borra: queda anónimo («Cuenta eliminada») y sin datos personales. Se quitan sus teléfonos de avisos, su lugar en
--      los equipos y organizaciones, y su acceso: el correo de ingreso se reemplaza, la contraseña se vuelve imposible
--      de adivinar, se cierran sus sesiones y queda bloqueada para siempre. Si la invitan de nuevo, entra como persona nueva.
--   2. Si es el único backend de una productora que tiene más gente, primero debe nombrar a otro backend: si no, esa
--      productora queda sin nadie que la administre.
-- Este script no borra eventos, bitácora ni evidencias.

begin;

alter table profiles add column if not exists deleted_at timestamptz;

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_email text;
  v_org record;
begin
  if v_uid is null then raise exception 'Inicia sesión primero.' using errcode = '42501'; end if;

  -- ¿Deja a una productora sin backend?
  for v_org in
    select o.id, o.name
    from organization_members m join organizations o on o.id = m.organization_id
    where m.profile_id = v_uid and m.is_admin
  loop
    if not exists (select 1 from organization_members where organization_id = v_org.id and is_admin and profile_id <> v_uid)
       and exists (select 1 from organization_members where organization_id = v_org.id and profile_id <> v_uid) then
      raise exception 'Eres el único backend de «%». Antes de eliminar tu cuenta, nombra a otro backend desde la web (Panel → Crear nuevo backend).', v_org.name;
    end if;
  end loop;

  select lower(email) into v_email from auth.users where id = v_uid;

  delete from push_tokens where profile_id = v_uid;
  update event_members set reports_to = null where reports_to = v_uid;
  delete from event_members where profile_id = v_uid;
  delete from organization_members where profile_id = v_uid;
  if v_email is not null then
    update invitations set revoked_at = now() where email = v_email and accepted_at is null and revoked_at is null;
  end if;

  update profiles
     set full_name = 'Cuenta eliminada', phone = null, photo_path = null, avatar_path = null,
         show_avatar = false, deleted_at = now()
   where id = v_uid;

  update auth.users
     set email = format('eliminada-%s@cuentas.mando.invalid', v_uid),
         encrypted_password = extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')),
         raw_user_meta_data = '{}'::jsonb,
         banned_until = '2999-01-01',
         updated_at = now()
   where id = v_uid;
  delete from auth.identities where user_id = v_uid;
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using v_uid;
  end if;
end $$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- Reportar contenido (guía 1.2 de Apple): una foto, nota o entrada de bitácora que alguien del equipo considera
-- inapropiada enciende una alerta «Contenido reportado» para la producción. El cliente no la ve.
-- ---------------------------------------------------------------------------

create or replace function public.report_content(p_event uuid, p_kind text, p_ref text, p_reason text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_entity uuid;
  v_what text;
  v_reason text := left(nullif(trim(coalesce(p_reason, '')), ''), 500);
begin
  perform public._require_team(p_event);
  if p_kind = 'evidence' then
    select id into v_entity from evidences where id = p_ref::uuid and event_id = p_event;
    if not found then raise exception 'La evidencia no es de este evento.'; end if;
    v_what := 'una evidencia';
  elsif p_kind = 'log' then
    if not exists (select 1 from log_entries where id = p_ref::bigint and event_id = p_event) then
      raise exception 'La entrada de bitácora no es de este evento.';
    end if;
    v_what := 'una entrada de la bitácora';
  else
    raise exception 'Tipo de contenido desconocido.';
  end if;

  insert into alerts (event_id, level, rule_key, title, detail, entity_type, entity_id, visible_to_viewer, raised_by)
  values (p_event, 2, 'contenido_reportado', format('Contenido reportado: %s', v_what),
          coalesce(v_reason, 'Sin motivo escrito.') || format(' (ref. %s %s)', p_kind, p_ref),
          case when p_kind = 'evidence' then 'evidence' else 'log_entry' end, v_entity, false, auth.uid())
  returning id into v_id;
  perform public._log(p_event, 'alert_raised', format('Contenido reportado: %s', v_what), 2, 'alert', v_id,
    jsonb_build_object('rule', 'contenido_reportado', 'kind', p_kind, 'ref', p_ref), false, auth.uid());
  return v_id;
end $$;

revoke execute on function public.report_content(uuid, text, text, text) from public, anon;
grant execute on function public.report_content(uuid, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Verificación de piezas instaladas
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
    (47, 'App de iPhone',                     public._has_function('delete_my_account'))
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

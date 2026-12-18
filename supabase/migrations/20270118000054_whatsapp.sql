-- Pieza 54 · WhatsApp (decisión 165): el código de ingreso y las invitaciones también llegan por WhatsApp.
--
-- Cómo funciona:
--   * Proveedor: la API oficial de WhatsApp de Meta (WhatsApp Cloud API), sin intermediarios.
--   * La clave de Meta (token) y el número de WhatsApp de MANDO viven SOLO en esta base, en app_settings.
--     Nadie la puede leer desde la app: se escribe una vez desde «Panel → WhatsApp» y nunca se vuelve a mostrar.
--   * La base manda los mensajes ella misma con pg_net (igual que los avisos al iPhone).
--   * Código de ingreso: Supabase genera el código de 6 dígitos y, con el «Send SMS hook», se lo entrega a
--     public.mando_whatsapp_code_hook, que lo manda por WhatsApp con la plantilla de autenticación aprobada.
--     En Supabase: Authentication → Sign In / Providers → Phone activado, y Authentication → Hooks →
--     «Send SMS hook» = Postgres, función public.mando_whatsapp_code_hook.
--   * Cada persona activa su número una vez en «Mi perfil» (le llega un código por WhatsApp para confirmar que
--     el número es suyo). Desde ahí puede entrar con su número en lugar del correo.
--   * Invitaciones: si el backend escribe el WhatsApp de la persona, la invitación sale también por WhatsApp
--     con la plantilla de invitación aprobada.
-- Se puede correr más de una vez.

begin;

-- Registro de lo que salió por WhatsApp. Sin el número completo: solo los 4 últimos dígitos.
create table if not exists whatsapp_log (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('codigo', 'invitacion', 'prueba')),
  phone_tail  text,
  request_id  bigint,
  note        text,
  created_by  uuid,
  created_at  timestamptz not null default now()
);
alter table whatsapp_log enable row level security;  -- sin políticas: se lee solo con whatsapp_status()
revoke all on whatsapp_log from anon, authenticated;
grant all on whatsapp_log to service_role;

-- El WhatsApp que el backend escribió al invitar (opcional).
alter table invitations add column if not exists phone text
  check (phone is null or phone ~ '^\+[0-9]{8,15}$');

-- Número a formato internacional: «987 654 321» → «+51987654321». Perú por defecto. Nulo si no es un número.
create or replace function public._whatsapp_phone(p_phone text) returns text
language plpgsql immutable set search_path = public as $$
declare
  v text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  if v like '00%' then v := substr(v, 3); end if;
  if length(v) = 9 and left(v, 1) = '9' then v := '51' || v; end if;
  if length(v) < 8 or length(v) > 15 then return null; end if;
  return '+' || v;
end $$;

-- Envía un mensaje por la API de WhatsApp. Nunca devuelve ni registra la clave.
-- Devuelve el id del pedido de pg_net, o nulo si WhatsApp no está conectado o no hay pg_net.
create or replace function public._whatsapp_send(p_kind text, p_to text, p_template text, p_components jsonb, p_by uuid default null)
returns bigint
language plpgsql security definer set search_path = public as $$
declare
  v_token text := (select value from app_settings where key = 'whatsapp_token');
  v_phone_id text := (select value from app_settings where key = 'whatsapp_phone_id');
  v_version text := coalesce((select value from app_settings where key = 'whatsapp_api_version'), 'v24.0');
  v_lang text := coalesce((select value from app_settings where key = 'whatsapp_lang'), 'es');
  v_to text := regexp_replace(coalesce(p_to, ''), '[^0-9]', '', 'g');
  v_request bigint;
  v_note text;
begin
  if v_token is null or v_phone_id is null then
    v_note := 'sin_conectar';
  elsif to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is null then
    v_note := 'sin_pg_net';
  else
    execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 8000)'
      into v_request
      using format('https://graph.facebook.com/%s/%s/messages', v_version, v_phone_id),
            jsonb_build_object(
              'messaging_product', 'whatsapp',
              'recipient_type', 'individual',
              'to', v_to,
              'type', 'template',
              'template', jsonb_build_object('name', p_template, 'language', jsonb_build_object('code', v_lang),
                                             'components', coalesce(p_components, '[]'::jsonb))),
            jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_token);
  end if;
  insert into whatsapp_log (kind, phone_tail, request_id, note, created_by)
  values (p_kind, right(v_to, 4), v_request, v_note, p_by);
  return v_request;
end $$;
revoke execute on function public._whatsapp_send(text, text, text, jsonb, uuid) from public, anon, authenticated;

-- «Send SMS hook» de Supabase: recibe el código y lo manda por WhatsApp (plantilla de autenticación con
-- botón «Copiar código»). Si WhatsApp no está conectado, Supabase muestra el error y no se manda nada.
create or replace function public.mando_whatsapp_code_hook(event jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_phone text := event #>> '{user,phone}';
  v_otp text := event #>> '{sms,otp}';
  v_template text := coalesce((select value from app_settings where key = 'whatsapp_template_codigo'), 'codigo_mando');
  v_request bigint;
begin
  if coalesce(v_phone, '') = '' or coalesce(v_otp, '') !~ '^[0-9]{4,10}$' then
    return jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'Falta el número o el código.'));
  end if;
  if not exists (select 1 from app_settings where key = 'whatsapp_token') then
    return jsonb_build_object('error', jsonb_build_object('http_code', 503, 'message', 'WhatsApp aún no está conectado en MANDO.'));
  end if;
  v_request := public._whatsapp_send('codigo', v_phone, v_template,
    jsonb_build_array(
      jsonb_build_object('type', 'body', 'parameters', jsonb_build_array(jsonb_build_object('type', 'text', 'text', v_otp))),
      jsonb_build_object('type', 'button', 'sub_type', 'url', 'index', '0',
                         'parameters', jsonb_build_array(jsonb_build_object('type', 'text', 'text', v_otp)))),
    nullif(event #>> '{user,id}', '')::uuid);
  return '{}'::jsonb;
exception when others then
  return jsonb_build_object('error', jsonb_build_object('http_code', 500, 'message', 'No se pudo mandar el código por WhatsApp.'));
end $$;
revoke execute on function public.mando_whatsapp_code_hook(jsonb) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'supabase_auth_admin') then
    execute 'grant execute on function public.mando_whatsapp_code_hook(jsonb) to supabase_auth_admin';
  end if;
end $$;

-- Quién puede conectar WhatsApp: un backend (admin de una productora). El primero que lo conecta queda como
-- responsable; después solo esa persona puede cambiar la clave o desconectarlo.
create or replace function public._whatsapp_can_manage() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from organization_members where profile_id = auth.uid() and is_admin)
     and coalesce((select value from app_settings where key = 'whatsapp_owner') = auth.uid()::text,
                  not exists (select 1 from app_settings where key = 'whatsapp_owner'))
$$;
revoke execute on function public._whatsapp_can_manage() from public, anon;

create or replace function public.set_whatsapp_config(
  p_phone_id text, p_token text, p_template_codigo text default null, p_template_invitacion text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_phone_id text := regexp_replace(coalesce(p_phone_id, ''), '\s', '', 'g');
  v_token text := regexp_replace(coalesce(p_token, ''), '\s', '', 'g');
begin
  if not public._whatsapp_can_manage() then
    raise exception 'Solo el backend que conectó WhatsApp puede cambiarlo.' using errcode = '42501';
  end if;
  if v_phone_id !~ '^[0-9]{6,30}$' then
    raise exception 'El «Identificador del número de teléfono» son solo números. Cópialo de Meta.' using errcode = '22023';
  end if;
  if v_token <> '' and (length(v_token) < 40 or length(v_token) > 1000) then
    raise exception 'La clave (token) no parece completa. Cópiala de nuevo desde Meta.' using errcode = '22023';
  end if;
  if v_token = '' and not exists (select 1 from app_settings where key = 'whatsapp_token') then
    raise exception 'Pega la clave (token) de Meta.' using errcode = '22023';
  end if;
  insert into app_settings (key, value) values ('whatsapp_phone_id', v_phone_id)
    on conflict (key) do update set value = excluded.value, updated_at = now();
  if v_token <> '' then
    insert into app_settings (key, value) values ('whatsapp_token', v_token)
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  if nullif(trim(p_template_codigo), '') is not null then
    insert into app_settings (key, value) values ('whatsapp_template_codigo', lower(trim(p_template_codigo)))
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  if nullif(trim(p_template_invitacion), '') is not null then
    insert into app_settings (key, value) values ('whatsapp_template_invitacion', lower(trim(p_template_invitacion)))
      on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
  insert into app_settings (key, value) values ('whatsapp_owner', auth.uid()::text)
    on conflict (key) do nothing;
end $$;
revoke execute on function public.set_whatsapp_config(text, text, text, text) from public, anon;
grant execute on function public.set_whatsapp_config(text, text, text, text) to authenticated;

create or replace function public.disconnect_whatsapp() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public._whatsapp_can_manage() then
    raise exception 'Solo el backend que conectó WhatsApp puede desconectarlo.' using errcode = '42501';
  end if;
  delete from app_settings where key in ('whatsapp_token', 'whatsapp_phone_id', 'whatsapp_owner');
end $$;
revoke execute on function public.disconnect_whatsapp() from public, anon;
grant execute on function public.disconnect_whatsapp() to authenticated;

-- Estado para «Panel → WhatsApp». Nunca devuelve la clave: solo si está, el final del número y los últimos envíos.
create or replace function public.whatsapp_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_recent jsonb;
begin
  if auth.uid() is null or not exists (select 1 from organization_members where profile_id = auth.uid() and is_admin) then
    raise exception 'Solo un backend ve el estado de WhatsApp.' using errcode = '42501';
  end if;
  if to_regclass('net._http_response') is not null then
    execute $q$
      select coalesce(jsonb_agg(x order by x.at desc), '[]'::jsonb) from (
        select l.kind, l.phone_tail, l.created_at as at, l.note, r.status_code,
               left(coalesce(r.error_msg, case when r.status_code >= 300 then r.content end), 300) as error
          from whatsapp_log l left join net._http_response r on r.id = l.request_id
         order by l.created_at desc limit 8) x $q$ into v_recent;
  else
    select coalesce(jsonb_agg(x order by x.at desc), '[]'::jsonb) into v_recent from (
      select l.kind, l.phone_tail, l.created_at as at, l.note, null::int as status_code, null::text as error
        from whatsapp_log l order by l.created_at desc limit 8) x;
  end if;
  return jsonb_build_object(
    'connected', exists (select 1 from app_settings where key = 'whatsapp_token')
                 and exists (select 1 from app_settings where key = 'whatsapp_phone_id'),
    'phone_id_tail', right((select value from app_settings where key = 'whatsapp_phone_id'), 4),
    'can_manage', public._whatsapp_can_manage(),
    'template_codigo', coalesce((select value from app_settings where key = 'whatsapp_template_codigo'), 'codigo_mando'),
    'template_invitacion', coalesce((select value from app_settings where key = 'whatsapp_template_invitacion'), 'invitacion_mando'),
    'pg_net', to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is not null,
    'recent', v_recent);
end $$;
revoke execute on function public.whatsapp_status() from public, anon;
grant execute on function public.whatsapp_status() to authenticated;

-- Para la app: ¿se puede mandar por WhatsApp? (sí/no, cualquiera con sesión)
create or replace function public.whatsapp_ready() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from app_settings where key = 'whatsapp_token')
     and exists (select 1 from app_settings where key = 'whatsapp_phone_id')
$$;
revoke execute on function public.whatsapp_ready() from public;
grant execute on function public.whatsapp_ready() to anon, authenticated;

-- Invitación por WhatsApp. Solo el backend del evento. Guarda el número en la invitación.
-- Plantilla de invitación (5 variables): nombre, quién invita, evento, cargo, enlace.
create or replace function public.send_whatsapp_invitation(p_invitation uuid, p_phone text, p_inviter text, p_link text)
returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_inv invitations;
  v_event text;
  v_phone text := public._whatsapp_phone(p_phone);
  v_template text := coalesce((select value from app_settings where key = 'whatsapp_template_invitacion'), 'invitacion_mando');
  v_request bigint;
begin
  select * into v_inv from invitations where id = p_invitation;
  if v_inv.id is null or not public.is_event_backend(v_inv.event_id) then
    raise exception 'No tienes permiso para mandar esa invitación.' using errcode = '42501';
  end if;
  if v_inv.accepted_at is not null or v_inv.revoked_at is not null then
    raise exception 'Esa invitación ya no está pendiente.' using errcode = '22023';
  end if;
  if v_phone is null then
    raise exception 'Escribe un WhatsApp válido, por ejemplo 987 654 321.' using errcode = '22023';
  end if;
  if coalesce(p_link, '') !~ '^https://[^\s]+$' then
    raise exception 'Falta el enlace de la invitación.' using errcode = '22023';
  end if;
  update invitations set phone = v_phone where id = p_invitation;
  if not public.whatsapp_ready() then return false; end if;
  select name into v_event from events where id = v_inv.event_id;
  v_request := public._whatsapp_send('invitacion', v_phone, v_template,
    jsonb_build_array(jsonb_build_object('type', 'body', 'parameters', jsonb_build_array(
      jsonb_build_object('type', 'text', 'text', left(v_inv.full_name, 60)),
      jsonb_build_object('type', 'text', 'text', left(coalesce(nullif(trim(p_inviter), ''), 'El equipo de producción'), 60)),
      jsonb_build_object('type', 'text', 'text', left(coalesce(v_event, 'el evento'), 80)),
      jsonb_build_object('type', 'text', 'text', left(v_inv.title, 60)),
      jsonb_build_object('type', 'text', 'text', left(p_link, 300))))),
    auth.uid());
  return v_request is not null;
end $$;
revoke execute on function public.send_whatsapp_invitation(uuid, text, text, text) from public, anon;
grant execute on function public.send_whatsapp_invitation(uuid, text, text, text) to authenticated;

-- El WhatsApp con que me invitaron, para proponérmelo al activar mi número en «Mi perfil».
create or replace function public.my_invited_phone() returns text
language sql stable security definer set search_path = public as $$
  select phone from invitations where accepted_by = auth.uid() and phone is not null order by accepted_at desc nulls last limit 1
$$;
revoke execute on function public.my_invited_phone() from public, anon;
grant execute on function public.my_invited_phone() to authenticated;

-- Chequeo de piezas: suma la 54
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
    (53, 'La IA de MANDO en la bitácora',     public._has_function('record_document_review', 'la IA de MANDO')),
    (54, 'WhatsApp',                          public._has_function('mando_whatsapp_code_hook'))
  ) as t(piece, name, installed)
  where t.piece not in (47, 48) or t.installed
  order by piece
$$;

revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

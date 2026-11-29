-- MANDO · Lectura en eventos cerrados y empezar con la planificación completa (decisiones 110 y 111).
--
-- La pieza 30 hizo que un evento cerrado, en la papelera o bloqueado no acepte cambios (_require_team).
-- El banco de talentos usaba ese mismo candado solo para leer, y su pantalla se caía en los eventos cerrados.
-- Leer pide ser del equipo con nivel 1 o 2; cambiar sigue pidiendo el candado completo.

create or replace function public.talent_bank(p_event uuid)
returns table (person_id uuid, full_name text, doc_type text, doc_number text, phone text, photo_path text, categories text[],
               profile jsonb, default_role text, consent boolean, events int, in_casting boolean, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if public._my_level(p_event) > 2 then
    raise exception 'Esto lo decide el productor general o el productor de campo.' using errcode = '42501';
  end if;
  return query
    select p.id, p.full_name, p.doc_type, p.doc_number, p.phone, p.photo_path, p.categories, p.profile, p.default_role,
           p.consent_at is not null,
           (select count(distinct x.event_id)::int from (
              select ep.event_id from event_people ep where ep.person_id = p.id
              union all
              select a.event_id from event_approvals a where a.person_id = p.id and a.removed_at is null) x),
           exists (select 1 from event_approvals a where a.event_id = p_event and a.person_id = p.id and a.removed_at is null),
           p.updated_at
    from people p join events e on e.id = p_event and e.organization_id = p.organization_id
    order by p.full_name;
end $$;

create or replace function public._sync_event_status(p_event uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  e events;
  v_end timestamptz;
  v_missing text;
begin
  select * into e from events where id = p_event for update;
  if not found or e.archived_at is not null or e.design_mode or e.status = 'closed' or e.starts_at is null then
    return false;
  end if;
  v_end := coalesce(e.ends_at, e.starts_at);
  if not e.auto_close_off and v_end + interval '12 hours' <= now() then
    update events set status = 'closed', closed_at = now(), closed_by = null, auto_closed = true where id = p_event;
    perform public._log(p_event, 'event_closed',
      'MANDO cerró el evento solo, 12 horas después de su fin. El backend lo puede reabrir.',
      1, 'event', p_event, jsonb_build_object('auto', true), true, null);
    return true;
  end if;
  if e.status in ('draft', 'planned') and e.starts_at <= now() then
    update events set status = 'live', started_at = coalesce(started_at, now()) where id = p_event;
    perform public._log(p_event, 'status_changed', 'El evento está en vivo: llegó su hora.',
      1, 'event', p_event, jsonb_build_object('status', 'live', 'auto', true), true, null);
    -- El evento ocurre igual, pero si llegó su hora con la planificación incompleta, es una red flag.
    v_missing := public._planning_missing(p_event);
    if v_missing is not null then
      perform public._raise_alert(p_event, 4, 'live_incomplete', 'El evento empezó con la planificación incompleta',
        left('Falta: ' || v_missing, 1000), 'event', p_event, null);
    end if;
    return true;
  end if;
  return false;
end $$;

-- Empezar antes de hora pide la planificación completa (la regla de Fer: no se empieza sin lo aprobado).
-- A su hora el evento entra en vivo igual, porque ocurre, pero levanta una red flag con lo que falta.
create or replace function public.start_event(p_event uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid(); e events; v_missing text;
begin
  if v_me is null or not public.is_event_backend(p_event) then
    raise exception 'Solo el backend del evento lo pone en vivo.' using errcode = '42501';
  end if;
  select * into e from events where id = p_event for update;
  if e.archived_at is not null or e.blocked_at is not null then
    raise exception 'El evento está bloqueado o en la papelera.' using errcode = '22023';
  end if;
  if e.status = 'live' then return; end if;
  if e.status = 'closed' then
    raise exception 'El evento está cerrado. Reábrelo primero.' using errcode = '22023';
  end if;
  v_missing := public._planning_missing(p_event);
  if v_missing is not null then
    raise exception 'Aún no se puede empezar. Falta: %', left(v_missing, 400) using errcode = '22023';
  end if;
  update events set status = 'live', started_at = now() where id = p_event;
  perform public._log(p_event, 'status_changed', format('%s puso el evento en vivo.', public._actor_name(v_me)),
    1, 'event', p_event, jsonb_build_object('status', 'live'), true, v_me);
end $$;

-- El chequeo de piezas suma la 31 y la 32.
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
    (32, 'Lectura en eventos cerrados',       public._has_function('talent_bank', '_my_level'))
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

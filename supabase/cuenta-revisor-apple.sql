-- MANDO · cuenta demo para el revisor de Apple (App Store, guía 2.1).
-- Pégalo en Supabase → SQL Editor → Run. Se puede correr más de una vez: cada vez genera una clave nueva.
--
-- Qué hace:
--   1. Crea (o renueva) el usuario revisor@mando.pe con una clave al azar. La clave aparece abajo, en el resultado:
--      cópiala en App Store Connect → App Review Information → Sign-in required. No queda escrita en ningún archivo.
--   2. Crea la productora «MANDO Demo» y un evento ficticio de hoy, «Activación demo · Centro comercial», con su
--      hoja de ruta, un momento crítico y una entrada de bitácora. El revisor entra como Productor de campo.
--   3. Todos los días a las 05:00 de Lima el evento demo se mueve a la fecha del día (pg_cron), para que el revisor
--      siempre vea un evento «de hoy», sin importar cuándo lo revise.
-- Todo es ficticio. No toca ningún evento real.

create or replace function public._demo_recenter() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_event constant uuid := '00000000-0000-0000-0000-00000000d0e1';
  v_days int;
begin
  select ((now() at time zone 'America/Lima')::date - (starts_at at time zone 'America/Lima')::date)
    into v_days from events where id = v_event;
  if v_days is null then return; end if;
  update events set starts_at = starts_at + make_interval(days => v_days), ends_at = ends_at + make_interval(days => v_days),
                    status = 'live'
   where id = v_event;
  update route_items
     set planned_start = planned_start + make_interval(days => v_days),
         planned_end   = planned_end   + make_interval(days => v_days),
         current_start = planned_start + make_interval(days => v_days),
         current_end   = planned_end   + make_interval(days => v_days),
         actual_start = null, actual_end = null, status = 'pending'
   where event_id = v_event;
  -- Las dos primeras actividades ya ocurrieron: así «Hoy» tiene historia y lo siguiente por marcar.
  update route_items set actual_start = current_start, actual_end = current_end, status = 'done'
   where event_id = v_event and sort_order <= 2;
  update alerts set status = 'resolved', resolved_at = now() where event_id = v_event and status <> 'resolved';
end $$;

create or replace function public._demo_reviewer_setup() returns text
language plpgsql security definer set search_path = public as $$
declare
  v_user  constant uuid := '00000000-0000-0000-0000-00000000d0a1';
  v_org   constant uuid := '00000000-0000-0000-0000-00000000d001';
  v_event constant uuid := '00000000-0000-0000-0000-00000000d0e1';
  v_pass  text := 'Mando-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  v_day   date := (now() at time zone 'America/Lima')::date;
  v_crit  jsonb := coalesce((select criticality_config from events where criticality_config <> '{}'::jsonb
                              order by created_at desc limit 1), '{}'::jsonb);
  t timestamptz;
begin
  -- 1 · Usuario (un trigger crea su perfil). Si ya existe, solo cambia la clave y se desbloquea.
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, email_change, email_change_token_new, recovery_token)
  values ('00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated', 'revisor@mando.pe',
    extensions.crypt(v_pass, extensions.gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}', '{"full_name":"Revisor de Apple"}', now(), now(), '', '', '', '')
  on conflict (id) do update set encrypted_password = excluded.encrypted_password, banned_until = null, updated_at = now();

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_user, v_user::text,
    jsonb_build_object('sub', v_user, 'email', 'revisor@mando.pe', 'email_verified', true), 'email', now(), now(), now())
  on conflict do nothing;

  insert into profiles (id, full_name) values (v_user, 'Revisor de Apple')
  on conflict (id) do update set full_name = 'Revisor de Apple', deleted_at = null;

  -- 2 · Productora y evento ficticios.
  insert into organizations (id, name) values (v_org, 'MANDO Demo') on conflict (id) do nothing;
  insert into organization_members (organization_id, profile_id, is_admin) values (v_org, v_user, false)
  on conflict do nothing;

  if not exists (select 1 from events where id = v_event) then
    t := (v_day::timestamp + time '07:00') at time zone 'America/Lima';
    insert into events (id, organization_id, name, event_type, client_name, venue_name, timezone,
                        starts_at, ends_at, status, criticality_config, created_by)
    values (v_event, v_org, 'Activación demo · Centro comercial', 'activación en centro comercial', 'Marca demo',
            'Centro comercial demo', 'America/Lima', t, t + interval '15 hours', 'live', v_crit, v_user);

    insert into areas (id, event_id, name, sort_order) values
      ('00000000-0000-0000-0000-00000000d0b1', v_event, 'Montaje', 1),
      ('00000000-0000-0000-0000-00000000d0b2', v_event, 'Sonido', 2),
      ('00000000-0000-0000-0000-00000000d0b3', v_event, 'Sampling', 3);

    insert into route_items (id, event_id, title, area_id, owner_id, planned_start, planned_end, current_start, current_end,
                             is_milestone, sort_order)
    select ('00000000-0000-0000-0000-00000000d0d' || n)::uuid, v_event, title, ('00000000-0000-0000-0000-00000000d0b' || area)::uuid,
           v_user, t + make_interval(mins => s), t + make_interval(mins => e), t + make_interval(mins => s), t + make_interval(mins => e),
           milestone, n
    from (values
      (1, 'Montaje del stand', 1, 0, 180, false),
      (2, 'Prueba de sonido y luces', 2, 180, 240, false),
      (3, 'Briefing del equipo', 3, 240, 270, false),
      (4, 'Apertura al público', 3, 300, 330, true),
      (5, 'Sampling · bloque 1', 3, 330, 480, false),
      (6, 'Show con invitado', 2, 480, 540, true),
      (7, 'Sampling · bloque 2', 3, 540, 720, false),
      (8, 'Cierre y desmontaje', 1, 720, 900, false)
    ) as r(n, title, area, s, e, milestone);

    insert into critical_moments (id, event_id, route_item_id, template_key, title) values
      ('00000000-0000-0000-0000-00000000d0f1', v_event, '00000000-0000-0000-0000-00000000d0d6', 'otro', 'Show con invitado');
    insert into moment_checks (moment_id, question, sort_order) values
      ('00000000-0000-0000-0000-00000000d0f1', '¿El micrófono inalámbrico funciona?', 1),
      ('00000000-0000-0000-0000-00000000d0f1', '¿El invitado llegó a la hora pactada?', 2);

    insert into log_entries (event_id, actor_id, kind, summary)
    values (v_event, v_user, 'event_created', 'Se creó el evento Activación demo · Centro comercial');
  end if;

  insert into event_members (event_id, profile_id, role, title, level, welcomed_at)
  values (v_event, v_user, 'producer', 'Productor de campo', 2, now())
  on conflict (event_id, profile_id) do nothing;

  perform public._demo_recenter();
  return v_pass;
end $$;

revoke execute on function public._demo_recenter() from public, anon, authenticated;
revoke execute on function public._demo_reviewer_setup() from public, anon, authenticated;

-- 3 · Mover el evento demo a la fecha del día, todos los días a las 05:00 de Lima (10:00 UTC).
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('mando-demo-revisor', '0 10 * * *', 'select public._demo_recenter()');
  end if;
exception when others then
  raise notice 'No se pudo programar pg_cron (%): el evento demo se queda con la fecha de hoy.', sqlerrm;
end $$;

-- Copia esta clave en App Store Connect (usuario: revisor@mando.pe).
select 'revisor@mando.pe' as usuario, public._demo_reviewer_setup() as clave;

-- MANDO · Ordenar, ocultar, bloquear y eliminar eventos desde «Mis eventos» (decisión 100).
--
-- 1. Cada persona ordena SU lista: prioridad (1 alta, 2 media, 3 baja) y puede ocultar un evento solo para ella.
-- 2. El backend del evento lo puede BLOQUEAR por crisis o por actualización: nadie más del equipo entra
--    hasta que lo desbloquee. Queda en la bitácora con el motivo.
-- 3. El backend lo puede ELIMINAR: va a la papelera de la productora, desaparece de la lista de todos y
--    se puede restaurar. No se borra de verdad, porque la bitácora no se borra.

alter table event_members add column if not exists priority  smallint not null default 2;
alter table event_members add column if not exists hidden_at timestamptz;
do $$
begin
  alter table event_members add constraint event_members_priority check (priority between 1 and 3);
exception when duplicate_object then null;
end $$;

alter table events add column if not exists blocked_at     timestamptz;
alter table events add column if not exists blocked_reason text;
alter table events add column if not exists blocked_note   text;
alter table events add column if not exists blocked_by     uuid references profiles(id);
alter table events add column if not exists archived_at     timestamptz;
alter table events add column if not exists archived_reason text;
alter table events add column if not exists archived_by     uuid references profiles(id);
do $$
begin
  alter table events add constraint events_blocked_reason check (blocked_reason is null or blocked_reason in ('crisis', 'actualizacion'));
exception when duplicate_object then null;
end $$;
do $$
begin
  alter table events add constraint events_archived_reason check (archived_reason is null or archived_reason in ('crisis', 'actualizacion', 'cancelado', 'duplicado', 'prueba'));
exception when duplicate_object then null;
end $$;

-- Mi vista: prioridad y oculto. Solo toca la fila propia.
create or replace function public.set_my_event_view(p_event uuid, p_priority smallint default null, p_hidden boolean default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_priority is not null and p_priority not between 1 and 3 then
    raise exception 'La prioridad va de 1 (alta) a 3 (baja).' using errcode = '22023';
  end if;
  update event_members
     set priority  = coalesce(p_priority, priority),
         hidden_at = case when p_hidden is null then hidden_at when p_hidden then coalesce(hidden_at, now()) else null end
   where event_id = p_event and profile_id = auth.uid();
  if not found then
    raise exception 'No eres parte de este evento.' using errcode = '42501';
  end if;
end $$;

-- Bloquear o desbloquear (p_reason null = desbloquear). Solo el backend del evento.
create or replace function public.set_event_block(p_event uuid, p_reason text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null or not public.is_event_backend(p_event) then
    raise exception 'Solo el productor general del evento puede bloquearlo.' using errcode = '42501';
  end if;
  if p_reason is not null and p_reason not in ('crisis', 'actualizacion') then
    raise exception 'El motivo es crisis o actualización.' using errcode = '22023';
  end if;
  if p_reason is null then
    update events set blocked_at = null, blocked_reason = null, blocked_note = null, blocked_by = null where id = p_event;
    perform public._log(p_event, 'status_changed', format('%s desbloqueó el evento.', public._actor_name(v_me)),
      2, 'event', p_event, '{}'::jsonb, false, v_me);
  else
    update events set blocked_at = now(), blocked_reason = p_reason,
                      blocked_note = nullif(left(trim(coalesce(p_note, '')), 300), ''), blocked_by = v_me
     where id = p_event;
    perform public._log(p_event, 'status_changed',
      format('%s bloqueó el evento por %s.%s', public._actor_name(v_me),
             case p_reason when 'crisis' then 'crisis' else 'actualización' end,
             coalesce(' ' || nullif(left(trim(coalesce(p_note, '')), 300), ''), '')),
      3, 'event', p_event, jsonb_build_object('reason', p_reason), false, v_me);
  end if;
end $$;

-- Eliminar (a la papelera) o restaurar (p_reason null). Solo el backend del evento.
create or replace function public.set_event_archived(p_event uuid, p_reason text)
returns void language plpgsql security definer set search_path = public as $$
declare v_me uuid := auth.uid();
begin
  if v_me is null or not public.is_event_backend(p_event) then
    raise exception 'Solo el productor general del evento puede eliminarlo.' using errcode = '42501';
  end if;
  if p_reason is not null and p_reason not in ('crisis', 'actualizacion', 'cancelado', 'duplicado', 'prueba') then
    raise exception 'Elige el motivo.' using errcode = '22023';
  end if;
  if p_reason is null then
    update events set archived_at = null, archived_reason = null, archived_by = null where id = p_event;
    perform public._log(p_event, 'status_changed', format('%s restauró el evento.', public._actor_name(v_me)),
      2, 'event', p_event, '{}'::jsonb, false, v_me);
  else
    update events set archived_at = now(), archived_reason = p_reason, archived_by = v_me where id = p_event;
    perform public._log(p_event, 'status_changed', format('%s eliminó el evento (motivo: %s).', public._actor_name(v_me), p_reason),
      3, 'event', p_event, jsonb_build_object('reason', p_reason), false, v_me);
  end if;
end $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.set_my_event_view(uuid, smallint, boolean)',
    'public.set_event_block(uuid, text, text)',
    'public.set_event_archived(uuid, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- MANDO · Un solo brief por evento (decisión 99).
--
-- El brief que el productor general escribe o dicta al crear el evento se guardaba en `briefs`
-- (la fuente cruda), pero la pantalla «Brief del evento» y la bienvenida del equipo leen
-- `event_briefs`. Por eso el brief no aparecía y el equipo no lo recibía al aceptar.
--
-- Desde ahora, el primer brief del evento pasa solo a `event_briefs` (versión 1), y los eventos
-- que ya existen sin brief del equipo lo reciben desde su brief de creación.

create or replace function public._brief_to_event_brief() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_body text := left(trim(coalesce(new.body, '')), 10000);
begin
  if v_body = '' then return new; end if;
  insert into event_briefs (event_id, summary, updated_by)
  values (new.event_id, v_body, new.created_by)
  on conflict (event_id) do nothing; -- si el backend ya cargó uno, no se pisa
  if found then
    perform public._log(new.event_id, 'brief_updated',
      format('%s cargó el brief al crear el evento (versión 1).', public._actor_name(new.created_by)),
      1, 'brief', new.event_id, jsonb_build_object('version', 1, 'origen', 'creacion'), false, new.created_by);
  end if;
  return new;
end $$;

revoke execute on function public._brief_to_event_brief() from public, anon, authenticated;

drop trigger if exists briefs_to_event_brief on briefs;
create trigger briefs_to_event_brief after insert on briefs
  for each row execute function public._brief_to_event_brief();

-- Eventos que ya existen: su brief de creación pasa a ser el brief del equipo.
insert into event_briefs (event_id, summary, updated_by)
select distinct on (b.event_id) b.event_id, left(trim(b.body), 10000), b.created_by
  from briefs b
 where coalesce(trim(b.body), '') <> ''
   and not exists (select 1 from event_briefs eb where eb.event_id = b.event_id)
 order by b.event_id, b.created_at desc
on conflict (event_id) do nothing;

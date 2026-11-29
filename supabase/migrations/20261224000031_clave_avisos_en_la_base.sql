-- MANDO · La clave de los correos de red flag vive solo en la base (decisión 109).
--
-- La base genera su propia clave al azar; nadie la escribe ni la copia. Cuando la base llama a la app
-- (/api/avisos), la app le pregunta a la base si la clave que llegó es la correcta. La respuesta es solo sí o no:
-- la clave nunca sale de la base por este camino.

insert into app_settings (key, value)
values ('avisos_secret', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

create or replace function public.avisos_key_ok(p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(length(p_key) >= 32 and p_key = (select value from app_settings where key = 'avisos_secret'), false)
$$;
revoke execute on function public.avisos_key_ok(text) from public;
grant execute on function public.avisos_key_ok(text) to anon, authenticated;

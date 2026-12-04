-- Pieza 42 · Carga masiva de presupuestos (decisión 137).
--
-- La Biblioteca de costos (pieza 41) aprende de cientos o miles de presupuestos a la vez:
--   * Se suben muchos archivos, una carpeta o un ZIP con carpetas a un cubo privado («costos»).
--   * Cada archivo entra a una cola. Un trabajador (la app, llamada por la base cada minuto) los lee con la IA
--     en segundo plano: se puede cerrar la página.
--   * Lo que la IA lee sin dudas entra solo a la biblioteca. Lo dudoso va a una bandeja de dudas.
--   * Los precios raros (más del triple o menos de un tercio de lo normal de esa partida) no ensucian el promedio.
--   * La IA propone unir partidas que son la misma («sonido» y «audio») y el productor general decide.
--   * Tablero de cruces: partida × tipo de evento × ciudad × año.
--
-- Todo sigue siendo PRIVADO del productor general (administrador de la organización). El trabajador entra con la
-- clave de avisos que vive solo en la base (pieza 31), nunca con la de una persona.
-- Este script no borra nada.

begin;

-- ---------------------------------------------------------------------------
-- 1 · Columnas nuevas
-- ---------------------------------------------------------------------------

alter table cost_sources add column if not exists city text;
alter table cost_sources add column if not exists folder text;
alter table cost_sources add column if not exists total numeric(18, 2);
alter table cost_items add column if not exists outlier boolean not null default false;
alter table cost_items add column if not exists outlier_override boolean not null default false;
create index if not exists cost_items_org_outlier_idx on cost_items (organization_id) where outlier;

-- ---------------------------------------------------------------------------
-- 2 · Cola de carga
-- ---------------------------------------------------------------------------

create table if not exists cost_imports (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  options          jsonb not null default '{}'::jsonb,       -- origin, foreign_adjust_pct
  file_count       int not null default 0,
  duplicates       int not null default 0,
  created_by       uuid references profiles(id) on delete set null,
  created_at       timestamptz not null default now()
);
create index if not exists cost_imports_org_idx on cost_imports (organization_id, created_at desc);

create table if not exists cost_import_files (
  id               uuid primary key default gen_random_uuid(),
  import_id        uuid not null references cost_imports(id) on delete cascade,
  organization_id  uuid not null references organizations(id) on delete cascade,
  name             text not null,
  folder           text,
  path             text not null,
  signed_url       text,
  size_bytes       bigint,
  sha256           text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  status           text not null default 'pending'
                   check (status in ('pending', 'processing', 'done', 'review', 'error', 'discarded')),
  attempts         int not null default 0,
  locked_at        timestamptz,
  error            text,
  draft            jsonb,     -- lo que leyó la IA, cuando queda en dudas
  doubts           jsonb,     -- las preguntas para el productor general
  source_id        uuid references cost_sources(id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists cost_import_files_queue_idx on cost_import_files (status, created_at) where status in ('pending', 'processing');
create index if not exists cost_import_files_import_idx on cost_import_files (import_id, status);
create index if not exists cost_import_files_hash_idx on cost_import_files (organization_id, sha256);

create table if not exists cost_suggestions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references organizations(id) on delete cascade,
  from_keys        text[] not null,
  to_key           text not null check (to_key ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  to_name          text not null,
  reason           text,
  status           text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at       timestamptz not null default now()
);
create index if not exists cost_suggestions_org_idx on cost_suggestions (organization_id, status);

alter table cost_imports enable row level security;
alter table cost_import_files enable row level security;
alter table cost_suggestions enable row level security;

-- Las políticas se crean solo si faltan: así Supabase no pide la confirmación naranja.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cost_imports' and policyname = 'cost_imports_admin_read') then
    create policy cost_imports_admin_read on cost_imports for select to authenticated using (public.is_org_admin(organization_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cost_import_files' and policyname = 'cost_import_files_admin_read') then
    create policy cost_import_files_admin_read on cost_import_files for select to authenticated using (public.is_org_admin(organization_id));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'cost_suggestions' and policyname = 'cost_suggestions_admin_read') then
    create policy cost_suggestions_admin_read on cost_suggestions for select to authenticated using (public.is_org_admin(organization_id));
  end if;
end $$;

revoke all on cost_imports, cost_import_files, cost_suggestions from public, anon, authenticated;
grant select on cost_imports, cost_suggestions to authenticated;
-- La URL firmada del archivo no se lee desde la app: solo el trabajador la recibe.
grant select (id, import_id, organization_id, name, folder, path, size_bytes, sha256, status, attempts, locked_at, error,
              draft, doubts, source_id, created_at, updated_at) on cost_import_files to authenticated;
grant all on cost_imports, cost_import_files, cost_suggestions to service_role;

-- ---------------------------------------------------------------------------
-- 3 · Guardar un presupuesto (una sola lógica para la carga suelta, la cola y la bandeja de dudas)
-- ---------------------------------------------------------------------------

create or replace function public._cost_insert_source(p_org uuid, p_source jsonb, p_items jsonb, p_by uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_rate numeric;
  v_adjust numeric;
  v_count int;
  v_keys text[];
  it jsonb;
begin
  if jsonb_typeof(p_source) <> 'object' or jsonb_typeof(p_items) <> 'array' then
    raise exception 'El presupuesto no es válido.' using errcode = '22023';
  end if;
  v_count := jsonb_array_length(p_items);
  if v_count = 0 then raise exception 'El presupuesto no tiene partidas.' using errcode = '22023'; end if;
  if v_count > 600 then raise exception 'Son más de 600 partidas: divide el presupuesto.' using errcode = '22023'; end if;

  v_rate := (p_source->>'usd_rate')::numeric;
  v_adjust := coalesce((p_source->>'adjust_pct')::numeric, 100);
  if v_rate is null or v_rate <= 0 then raise exception 'Falta el tipo de cambio.' using errcode = '22023'; end if;

  insert into cost_sources (organization_id, title, file_name, origin, event_type, country, city, folder, currency, budget_year,
                            adjust_pct, usd_rate, notes, item_count, uploaded_by, total)
  values (p_org, left(trim(coalesce(nullif(p_source->>'title', ''), p_source->>'file_name', 'Presupuesto')), 200), left(p_source->>'file_name', 200),
          coalesce(nullif(p_source->>'origin', ''), 'propio'), nullif(left(trim(p_source->>'event_type'), 120), ''),
          nullif(left(trim(p_source->>'country'), 80), ''), nullif(left(trim(p_source->>'city'), 80), ''),
          nullif(left(trim(p_source->>'folder'), 300), ''), upper(p_source->>'currency'),
          nullif(p_source->>'budget_year', '')::int, v_adjust, v_rate, nullif(left(trim(p_source->>'notes'), 1000), ''),
          v_count, p_by,
          (select round(sum(coalesce((x->>'quantity')::numeric, 1) * coalesce((x->>'days')::numeric, 1) * (x->>'unit_cost')::numeric), 2)
             from jsonb_array_elements(p_items) x))
  returning id into v_id;

  for it in select * from jsonb_array_elements(p_items) loop
    insert into cost_items (source_id, organization_id, rubro, concept_key, concept, original, unit, quantity, days,
                            unit_cost, unit_cost_usd)
    values (v_id, p_org, left(coalesce(nullif(it->>'rubro', ''), 'PRD'), 8), it->>'concept_key',
            left(trim(it->>'concept'), 200), left(it->>'original', 300), left(coalesce(nullif(trim(it->>'unit'), ''), 'unidad'), 40),
            coalesce((it->>'quantity')::numeric, 1), coalesce((it->>'days')::numeric, 1), (it->>'unit_cost')::numeric,
            round((it->>'unit_cost')::numeric / v_rate * v_adjust / 100, 4));
  end loop;

  select array_agg(distinct x->>'concept_key') into v_keys from jsonb_array_elements(p_items) x;
  perform public._cost_refresh_outliers(p_org, v_keys);
  return v_id;
end $$;

-- Precios raros: con 4 datos o más, lo que pasa del triple o baja de un tercio de la mediana de esa partida.
create or replace function public._cost_refresh_outliers(p_org uuid, p_keys text[]) returns void
language sql security definer set search_path = public as $$
  with s as (
    select concept_key, percentile_cont(0.5) within group (order by unit_cost_usd) as med, count(*) as n
      from cost_items
     where organization_id = p_org and concept_key = any(p_keys) and unit_cost_usd > 0
     group by concept_key
  )
  update cost_items i
     set outlier = (s.n >= 4 and s.med > 0 and (i.unit_cost_usd > s.med * 3 or i.unit_cost_usd < s.med / 3))
    from s
   where i.organization_id = p_org and i.concept_key = s.concept_key
$$;

create or replace function public.save_cost_source(p_org uuid, p_source jsonb, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  return public._cost_insert_source(p_org, p_source, p_items, auth.uid());
end $$;

create or replace function public.delete_cost_source(p_source uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_keys text[];
begin
  select organization_id into v_org from cost_sources where id = p_source;
  if v_org is null or auth.uid() is null or not public.is_org_admin(v_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  select array_agg(distinct concept_key) into v_keys from cost_items where source_id = p_source;
  update cost_import_files set status = 'discarded', updated_at = now() where source_id = p_source;
  delete from cost_sources where id = p_source;
  if v_keys is not null then perform public._cost_refresh_outliers(v_org, v_keys); end if;
end $$;

-- ---------------------------------------------------------------------------
-- 4 · La cola
-- ---------------------------------------------------------------------------

-- El productor general encola archivos ya subidos al cubo «costos». Un archivo igual (misma huella) no se repite.
create or replace function public.create_cost_import(p_org uuid, p_options jsonb, p_files jsonb, p_import uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_import uuid := p_import;
  v_queued int := 0;
  v_dupes int := 0;
  f jsonb;
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_files) <> 'array' or jsonb_array_length(p_files) > 500 then
    raise exception 'Manda los archivos en grupos de hasta 500.' using errcode = '22023';
  end if;
  if v_import is null then
    insert into cost_imports (organization_id, options, created_by)
    values (p_org, coalesce(p_options, '{}'::jsonb), auth.uid())
    returning id into v_import;
  elsif not exists (select 1 from cost_imports where id = v_import and organization_id = p_org) then
    raise exception 'Carga desconocida.' using errcode = '22023';
  end if;

  for f in select * from jsonb_array_elements(p_files) loop
    if exists (select 1 from cost_import_files
                where organization_id = p_org and sha256 = lower(f->>'sha256') and status not in ('error', 'discarded')) then
      v_dupes := v_dupes + 1;
      continue;
    end if;
    if f->>'path' is null or split_part(f->>'path', '/', 1) <> p_org::text then
      raise exception 'Archivo fuera de tu carpeta.' using errcode = '22023';
    end if;
    insert into cost_import_files (import_id, organization_id, name, folder, path, signed_url, size_bytes, sha256)
    values (v_import, p_org, left(f->>'name', 200), nullif(left(f->>'folder', 300), ''), f->>'path', f->>'signed_url',
            nullif(f->>'size', '')::bigint, lower(f->>'sha256'));
    v_queued := v_queued + 1;
  end loop;

  update cost_imports set file_count = file_count + v_queued, duplicates = duplicates + v_dupes where id = v_import;
  return jsonb_build_object('import_id', v_import, 'queued', v_queued, 'duplicates', v_dupes);
end $$;

-- ¿Quién trabaja la cola? El trabajador con la clave de la base, o el productor general de esa organización.
create or replace function public._cost_worker_ok(p_key text, p_org uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.avisos_key_ok(p_key), false)
      or (p_org is not null and auth.uid() is not null and public.is_org_admin(p_org))
$$;

create or replace function public.cost_import_claim(p_key text, p_org uuid default null, p_limit int default 1)
returns table (id uuid, organization_id uuid, name text, folder text, signed_url text, options jsonb, attempts int)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public._cost_worker_ok(p_key, p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  -- Lo que quedó «leyendo» más de 10 minutos (el trabajador se cortó) vuelve a la cola.
  update cost_import_files set status = 'pending', locked_at = null
   where status = 'processing' and locked_at < now() - interval '10 minutes';
  return query
    with c as (
      select f.id from cost_import_files f
       where f.status = 'pending' and (p_org is null or f.organization_id = p_org)
       order by f.created_at
       limit greatest(1, least(coalesce(p_limit, 1), 10))
       for update skip locked
    )
    update cost_import_files f
       set status = 'processing', locked_at = now(), attempts = f.attempts + 1, updated_at = now()
      from c, cost_imports im
     where f.id = c.id and im.id = f.import_id
    returning f.id, f.organization_id, f.name, f.folder, f.signed_url, im.options, f.attempts;
end $$;

-- Las partidas que ya conoce la biblioteca, para que la IA use las mismas claves.
create or replace function public.cost_known_concepts(p_key text, p_org uuid)
returns table (concept_key text, concept text, unit text, samples int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if not public._cost_worker_ok(p_key, p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  return query
    select i.concept_key, (array_agg(i.concept order by i.id desc))[1], (array_agg(i.unit order by i.id desc))[1], count(*)::int
      from cost_items i where i.organization_id = p_org
     group by i.concept_key
     order by count(*) desc
     limit 500;
end $$;

-- El trabajador entrega lo que leyó. «done» entra a la biblioteca; «review» va a la bandeja de dudas;
-- «retry» vuelve a la cola sin gastar un intento (la IA estaba ocupada); «error» reintenta hasta 3 veces.
create or replace function public.cost_import_complete(p_key text, p_file uuid, p_status text, p_source jsonb default null,
                                                       p_items jsonb default null, p_doubts jsonb default null, p_error text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  f cost_import_files;
  v_by uuid;
  v_source uuid;
  v_total numeric;
  v_twin record;
begin
  select * into f from cost_import_files where id = p_file for update;
  if not found or not public._cost_worker_ok(p_key, f.organization_id) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if f.status <> 'processing' then return f.status; end if;

  if p_status = 'retry' then
    update cost_import_files set status = 'pending', locked_at = null, attempts = greatest(0, attempts - 1),
           error = left(p_error, 500), updated_at = now() where id = p_file;
    return 'pending';
  end if;

  if p_status = 'error' then
    update cost_import_files
       set status = case when attempts >= 3 then 'error' else 'pending' end, locked_at = null,
           error = left(coalesce(p_error, 'No se pudo leer.'), 500), updated_at = now()
     where id = p_file
    returning status into p_status;
    return p_status;
  end if;

  if p_status = 'done' then
    -- ¿Ya está el mismo presupuesto con otro nombre de archivo? Mismo número de partidas y mismo total.
    select round(sum(coalesce((x->>'quantity')::numeric, 1) * coalesce((x->>'days')::numeric, 1) * (x->>'unit_cost')::numeric), 2)
      into v_total from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) x;
    select s.title, s.file_name into v_twin from cost_sources s
     where s.organization_id = f.organization_id and s.item_count = jsonb_array_length(coalesce(p_items, '[]'::jsonb))
       and s.total is not null and abs(s.total - coalesce(v_total, -1)) < 0.01
       and upper(s.currency) = upper(coalesce(p_source->>'currency', ''))
     limit 1;
    if found then
      p_status := 'review';
      p_doubts := coalesce(p_doubts, '[]'::jsonb) || to_jsonb(format('Parece el mismo presupuesto que «%s» (mismas partidas y mismo total). Si es otro, guárdalo; si no, descártalo.', v_twin.title));
    end if;
  end if;

  if p_status = 'review' then
    update cost_import_files set status = 'review', locked_at = null, error = null,
           draft = jsonb_build_object('source', p_source, 'items', coalesce(p_items, '[]'::jsonb)),
           doubts = coalesce(p_doubts, '[]'::jsonb), updated_at = now()
     where id = p_file;
    return 'review';
  end if;

  if p_status <> 'done' then raise exception 'Estado desconocido.' using errcode = '22023'; end if;
  select created_by into v_by from cost_imports where id = f.import_id;
  v_source := public._cost_insert_source(f.organization_id,
                p_source || jsonb_build_object('file_name', f.name, 'folder', f.folder), p_items, v_by);
  update cost_import_files set status = 'done', locked_at = null, error = null, draft = null, doubts = null,
         source_id = v_source, updated_at = now() where id = p_file;
  return 'done';
end $$;

-- Bandeja de dudas: el productor general corrige y guarda, o descarta.
create or replace function public.resolve_cost_review(p_file uuid, p_source jsonb, p_items jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  f cost_import_files;
  v_source uuid;
begin
  select * into f from cost_import_files where id = p_file for update;
  if not found or auth.uid() is null or not public.is_org_admin(f.organization_id) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if f.status <> 'review' then raise exception 'Ese presupuesto ya no está en dudas.' using errcode = '22023'; end if;
  v_source := public._cost_insert_source(f.organization_id, p_source || jsonb_build_object('file_name', f.name, 'folder', f.folder), p_items, auth.uid());
  update cost_import_files set status = 'done', draft = null, doubts = null, source_id = v_source, updated_at = now() where id = p_file;
  return v_source;
end $$;

create or replace function public.discard_cost_file(p_file uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from cost_import_files where id = p_file;
  if v_org is null or auth.uid() is null or not public.is_org_admin(v_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  update cost_import_files set status = 'discarded', draft = null, updated_at = now()
   where id = p_file and status in ('review', 'error', 'pending');
end $$;

create or replace function public.retry_cost_errors(p_org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_n int;
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  update cost_import_files set status = 'pending', attempts = 0, error = null, updated_at = now()
   where organization_id = p_org and status = 'error';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- 5 · Análisis: precios raros, unir partidas, cruces
-- ---------------------------------------------------------------------------

-- «Sí cuenta»: un precio raro que el productor general sabe que es real vuelve al promedio (o al revés).
create or replace function public.set_cost_item_counts(p_item uuid, p_counts boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from cost_items where id = p_item;
  if v_org is null or auth.uid() is null or not public.is_org_admin(v_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  update cost_items set outlier_override = coalesce(p_counts, false) where id = p_item;
end $$;

create or replace function public.add_cost_suggestions(p_org uuid, p_items jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare
  it jsonb;
  v_n int := 0;
  v_from text[];
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) limit 100 loop
    select array_agg(distinct k) into v_from from jsonb_array_elements_text(it->'from_keys') k where k ~ '^[a-z0-9][a-z0-9-]{0,79}$';
    if v_from is null or array_length(v_from, 1) < 2 then continue; end if;
    -- No repetir una propuesta que ya está pendiente o que se rechazó con las mismas partidas.
    if exists (select 1 from cost_suggestions s where s.organization_id = p_org and s.from_keys @> v_from and s.from_keys <@ v_from) then continue; end if;
    insert into cost_suggestions (organization_id, from_keys, to_key, to_name, reason)
    values (p_org, v_from, it->>'to_key', left(trim(it->>'to_name'), 200), left(it->>'reason', 400));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create or replace function public.resolve_cost_suggestion(p_id uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  s cost_suggestions;
begin
  select * into s from cost_suggestions where id = p_id for update;
  if not found or auth.uid() is null or not public.is_org_admin(s.organization_id) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  if s.status <> 'pending' then return; end if;
  update cost_suggestions set status = case when p_accept then 'accepted' else 'rejected' end where id = p_id;
  if p_accept then
    update cost_items set concept_key = s.to_key, concept = s.to_name
     where organization_id = s.organization_id and concept_key = any(s.from_keys);
    perform public._cost_refresh_outliers(s.organization_id, array[s.to_key]);
  end if;
end $$;

-- Mínimo, promedio y máximo por partida, sin precios raros, con filtros de tipo, ciudad y año.
create or replace function public.cost_market(p_org uuid, p_event_type text default null, p_city text default null, p_year int default null)
returns table (concept_key text, concept text, rubro text, unit text, samples int, sources int,
               min_usd numeric, avg_usd numeric, max_usd numeric, outliers int, last_year int)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  return query
    select i.concept_key,
           (array_agg(i.concept order by s.created_at desc))[1],
           (array_agg(i.rubro order by s.created_at desc))[1],
           (array_agg(i.unit order by s.created_at desc))[1],
           (count(*) filter (where not i.outlier or i.outlier_override))::int,
           (count(distinct i.source_id) filter (where not i.outlier or i.outlier_override))::int,
           round(min(i.unit_cost_usd) filter (where not i.outlier or i.outlier_override), 2),
           round(avg(i.unit_cost_usd) filter (where not i.outlier or i.outlier_override), 2),
           round(max(i.unit_cost_usd) filter (where not i.outlier or i.outlier_override), 2),
           (count(*) filter (where i.outlier and not i.outlier_override))::int,
           max(s.budget_year)
      from cost_items i join cost_sources s on s.id = i.source_id
     where i.organization_id = p_org
       and (p_event_type is null or lower(s.event_type) = lower(p_event_type))
       and (p_city is null or lower(s.city) = lower(p_city))
       and (p_year is null or s.budget_year = p_year)
     group by i.concept_key
    having count(*) filter (where not i.outlier or i.outlier_override) > 0
     order by 3, 2;
end $$;

-- Una partida abierta en sus cruces: por tipo de evento, ciudad y año.
create or replace function public.cost_concept_breakdown(p_org uuid, p_key text)
returns table (event_type text, city text, budget_year int, samples int, min_usd numeric, avg_usd numeric, max_usd numeric)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if auth.uid() is null or not public.is_org_admin(p_org) then
    raise exception 'La biblioteca de costos es solo del productor general.' using errcode = '42501';
  end if;
  return query
    select coalesce(s.event_type, '—'), coalesce(s.city, '—'), s.budget_year, count(*)::int,
           round(min(i.unit_cost_usd), 2), round(avg(i.unit_cost_usd), 2), round(max(i.unit_cost_usd), 2)
      from cost_items i join cost_sources s on s.id = i.source_id
     where i.organization_id = p_org and i.concept_key = p_key and (not i.outlier or i.outlier_override)
     group by 1, 2, 3
     order by 1, 2, 3 desc nulls last;
end $$;

-- El presupuesto del evento usa los mismos números: sin precios raros.
create or replace function public.cost_library_stats(p_org uuid, p_event_type text default null)
returns table (concept_key text, concept text, rubro text, unit text, samples int, sources int,
               min_usd numeric, avg_usd numeric, max_usd numeric, last_year int)
language plpgsql stable security definer set search_path = public as $$
begin
  return query
    select m.concept_key, m.concept, m.rubro, m.unit, m.samples, m.sources, m.min_usd, m.avg_usd, m.max_usd, m.last_year
      from public.cost_market(p_org, p_event_type, null, null) m;
end $$;

-- ---------------------------------------------------------------------------
-- 6 · El trabajador: la base lo despierta cada minuto mientras haya cola
-- ---------------------------------------------------------------------------

create or replace function public.kick_cost_imports() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_url text;
  v_secret text := (select value from app_settings where key = 'avisos_secret');
begin
  if not exists (select 1 from cost_import_files
                  where status = 'pending' or (status = 'processing' and locked_at < now() - interval '10 minutes')) then
    return;
  end if;
  v_url := coalesce((select value from app_settings where key = 'costos_url'),
                    replace((select value from app_settings where key = 'avisos_url'), '/api/avisos', '/api/costos/procesar'));
  if v_url is null or v_secret is null or to_regprocedure('net.http_post(text, jsonb, jsonb, jsonb, integer)') is null then
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using v_url, '{}'::jsonb, jsonb_build_object('Content-Type', 'application/json', 'x-mando-clave', v_secret);
exception when others then
  return;   -- un aviso que falla no frena nada: el próximo minuto se intenta de nuevo
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.schedule('mando-costos', '* * * * *', 'select public.kick_cost_imports()');
    exception when others then
      raise notice 'No se pudo programar la cola de costos (%): se lee solo con la página abierta.', sqlerrm;
    end;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 7 · Cubo privado «costos»: solo el productor general sube y lee lo de su organización
-- ---------------------------------------------------------------------------

create or replace function public.can_use_cost_file(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_org uuid;
begin
  begin
    v_org := split_part(p_name, '/', 1)::uuid;
  exception when others then
    return false;
  end;
  return auth.uid() is not null and public.is_org_admin(v_org);
end $$;

do $$
begin
  if to_regclass('storage.objects') is not null then
    insert into storage.buckets (id, name, public, file_size_limit)
    values ('costos', 'costos', false, 26214400)
    on conflict (id) do nothing;
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'costos_files_insert') then
      create policy costos_files_insert on storage.objects for insert to authenticated
        with check (bucket_id = 'costos' and public.can_use_cost_file(name));
    end if;
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'costos_files_read') then
      create policy costos_files_read on storage.objects for select to authenticated
        using (bucket_id = 'costos' and public.can_use_cost_file(name));
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- 8 · Permisos de las funciones
-- ---------------------------------------------------------------------------

revoke execute on function public._cost_insert_source(uuid, jsonb, jsonb, uuid) from public, anon, authenticated;
revoke execute on function public._cost_refresh_outliers(uuid, text[]) from public, anon, authenticated;
revoke execute on function public._cost_worker_ok(text, uuid) from public, anon, authenticated;
revoke execute on function public.kick_cost_imports() from public, anon, authenticated;

revoke execute on function public.create_cost_import(uuid, jsonb, jsonb, uuid) from public, anon;
revoke execute on function public.resolve_cost_review(uuid, jsonb, jsonb) from public, anon;
revoke execute on function public.discard_cost_file(uuid) from public, anon;
revoke execute on function public.retry_cost_errors(uuid) from public, anon;
revoke execute on function public.set_cost_item_counts(uuid, boolean) from public, anon;
revoke execute on function public.add_cost_suggestions(uuid, jsonb) from public, anon;
revoke execute on function public.resolve_cost_suggestion(uuid, boolean) from public, anon;
revoke execute on function public.cost_market(uuid, text, text, int) from public, anon;
revoke execute on function public.cost_concept_breakdown(uuid, text) from public, anon;
revoke execute on function public.can_use_cost_file(text) from public, anon;
grant execute on function public.create_cost_import(uuid, jsonb, jsonb, uuid) to authenticated, service_role;
grant execute on function public.resolve_cost_review(uuid, jsonb, jsonb) to authenticated, service_role;
grant execute on function public.discard_cost_file(uuid) to authenticated, service_role;
grant execute on function public.retry_cost_errors(uuid) to authenticated, service_role;
grant execute on function public.set_cost_item_counts(uuid, boolean) to authenticated, service_role;
grant execute on function public.add_cost_suggestions(uuid, jsonb) to authenticated, service_role;
grant execute on function public.resolve_cost_suggestion(uuid, boolean) to authenticated, service_role;
grant execute on function public.cost_market(uuid, text, text, int) to authenticated, service_role;
grant execute on function public.cost_concept_breakdown(uuid, text) to authenticated, service_role;
grant execute on function public.can_use_cost_file(text) to authenticated, service_role;

-- El trabajador entra sin sesión, con la clave de la base: estas tres revisan la clave o al productor general.
revoke execute on function public.cost_import_claim(text, uuid, int) from public;
revoke execute on function public.cost_known_concepts(text, uuid) from public;
revoke execute on function public.cost_import_complete(text, uuid, text, jsonb, jsonb, jsonb, text) from public;
grant execute on function public.cost_import_claim(text, uuid, int) to anon, authenticated, service_role;
grant execute on function public.cost_known_concepts(text, uuid) to anon, authenticated, service_role;
grant execute on function public.cost_import_complete(text, uuid, text, jsonb, jsonb, jsonb, text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 9 · Registro de piezas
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
    (42, 'Carga masiva de costos',            to_regclass('public.cost_import_files') is not null)
  ) as t(piece, name, installed)
  order by piece
$$;

revoke execute on function public._has_column(text, text) from public, anon, authenticated;
revoke execute on function public._has_function(text, text) from public, anon, authenticated;
revoke execute on function public.mando_check() from public, anon;
grant execute on function public.mando_check() to authenticated, service_role;

commit;

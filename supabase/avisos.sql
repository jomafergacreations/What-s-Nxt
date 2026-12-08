-- What's Nxt: avisos de estreno (Web Push). Ejecutar en Supabase → SQL Editor después de schema.sql.

-- Suscripciones de cada móvil (una fila por dispositivo). Cada persona solo ve y cambia las suyas.
create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null references auth.users on delete cascade,
  sub jsonb not null,
  prefs jsonb not null default '{"ep":1,"mv":1,"rn":1,"pv":1}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.push_subs enable row level security;
create policy "ver mis avisos" on public.push_subs for select using (auth.uid() = user_id);
create policy "crear mis avisos" on public.push_subs for insert with check (auth.uid() = user_id);
create policy "cambiar mis avisos" on public.push_subs for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "borrar mis avisos" on public.push_subs for delete using (auth.uid() = user_id);

-- Lo que ya se ha avisado y el último número de temporadas visto (solo lo usa la función «notify»).
create table if not exists public.push_state (
  user_id uuid not null references auth.users on delete cascade,
  k text not null,
  v text,
  at timestamptz not null default now(),
  primary key (user_id, k)
);
alter table public.push_state enable row level security; -- sin políticas: solo la función (service role) entra.

-- Ejecutar la función cada hora. Cambia TU-PROYECTO y CRON_SECRET por los tuyos (el mismo valor que el secreto CRON_SECRET).
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('whatsnxt-avisos', '5 * * * *', $$
  select net.http_post(
    url := 'https://TU-PROYECTO.supabase.co/functions/v1/notify',
    headers := '{"content-type":"application/json","x-cron-secret":"CRON_SECRET"}'::jsonb,
    body := '{}'::jsonb
  );
$$);

-- What's Nxt: tabla donde se guarda la lista de cada usuario (series seguidas, vistos y preferencias).
-- Cada persona solo puede leer y escribir su propia fila.
create table if not exists public.user_data (
  user_id uuid primary key references auth.users on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_data enable row level security;

create policy "leer mis datos" on public.user_data
  for select using (auth.uid() = user_id);
create policy "crear mis datos" on public.user_data
  for insert with check (auth.uid() = user_id);
create policy "cambiar mis datos" on public.user_data
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

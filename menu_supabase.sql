-- ============================================================
-- Vanilla Cafe — таблица для облачного хранения данных меню
-- Запустить один раз в Supabase: SQL Editor -> New query -> Run
-- (скрипт безопасно перезапускать — он пересоздаёт только политики)
-- ============================================================

-- 1. Таблица: одна строка (id=1) с полными данными меню в jsonb
create table if not exists public.menu_data (
  id integer primary key,
  payload jsonb not null,
  updated_at timestamptz not null default now()
);

-- 2. Даём права публичному ключу (anon) читать/писать таблицу
grant select, insert, update on public.menu_data to anon;
grant select, insert, update on public.menu_data to authenticated;

-- 3. Включаем Row Level Security
alter table public.menu_data enable row level security;

-- 3. Политики для публичного (anon/publishable) ключа
drop policy if exists "menu_data_select" on public.menu_data;
create policy "menu_data_select" on public.menu_data
  for select using (true);

drop policy if exists "menu_data_insert" on public.menu_data;
create policy "menu_data_insert" on public.menu_data
  for insert with check (true);

drop policy if exists "menu_data_update" on public.menu_data;
create policy "menu_data_update" on public.menu_data
  for update using (true) with check (true);

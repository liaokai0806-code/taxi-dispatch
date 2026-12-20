-- 計程車派遣 SaaS：orders 資料表擴充
-- 在 Supabase Dashboard → SQL Editor 貼上整份執行即可，可重複執行。
-- 前端會自動偵測欄位；未執行前畫面以預設值顯示，不會崩潰。

-- 1. 欄位：沿用既有的 status / fare / driver_info / source_channel，只補缺少的欄位
alter table public.orders add column if not exists status         text default 'pending';
alter table public.orders add column if not exists fare           numeric;
alter table public.orders add column if not exists driver_info    text;
alter table public.orders add column if not exists source_channel text default '一般叫車';

-- 多租戶：既有訂單一律歸屬仟合計程車
alter table public.orders add column if not exists tenant_id      text not null default 'qianhe';

-- 乘客不再填電話：passenger_phone 可空，既有 phone / customer_name 也改為可空
alter table public.orders add column if not exists passenger_phone text;
alter table public.orders add column if not exists line_user_id text;
alter table public.orders add column if not exists line_display_name text;
alter table public.orders alter column phone drop not null;
alter table public.orders alter column customer_name drop not null;

-- 叫車試算
alter table public.orders add column if not exists estimated_fare numeric;
alter table public.orders add column if not exists distance_km    numeric;
alter table public.orders add column if not exists note           text;

-- 結算與敬老愛心卡拆帳（payment_type：cash／senior_card）
alter table public.orders add column if not exists payment_type   text not null default 'cash';
alter table public.orders add column if not exists subsidy_amount numeric not null default 0;

-- 行程時間點
alter table public.orders add column if not exists accepted_at    timestamptz;
alter table public.orders add column if not exists picked_up_at   timestamptz;
alter table public.orders add column if not exists completed_at   timestamptz;

-- 狀態值：pending 待派車、assigned 已接單、picked_up 載客中、dropped_off 已完成、cancelled 已取消
update public.orders set status = 'pending' where status is null;

create index if not exists orders_tenant_created_idx on public.orders (tenant_id, created_at desc);

-- 司機名冊：姓名、電話、車牌、車型顏色、LINE、方案、狀態，以及證件照片路徑。
create table if not exists public.drivers (
  id bigint generated always as identity primary key,
  tenant_id text not null default 'qianhe',
  name text not null,
  plate text,
  vehicle text,
  phone text,
  line_id text,
  plan text not null default 'project199',
  status text not null default 'active',
  documents jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.drivers add column if not exists vehicle text;
alter table public.drivers add column if not exists phone text;
alter table public.drivers add column if not exists line_id text;
alter table public.drivers add column if not exists plan text not null default 'project199';
alter table public.drivers add column if not exists status text not null default 'active';
alter table public.drivers add column if not exists documents jsonb not null default '[]'::jsonb;

-- 證件照片 bucket。路徑與上傳時間寫在 drivers.documents。
insert into storage.buckets (id, name, public)
values ('driver-documents', 'driver-documents', true)
on conflict (id) do update set public = excluded.public;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'driver_docs_anon_select') then
    create policy driver_docs_anon_select on storage.objects for select to anon using (bucket_id = 'driver-documents');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'driver_docs_anon_insert') then
    create policy driver_docs_anon_insert on storage.objects for insert to anon with check (bucket_id = 'driver-documents');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'driver_docs_anon_update') then
    create policy driver_docs_anon_update on storage.objects for update to anon using (bucket_id = 'driver-documents') with check (bucket_id = 'driver-documents');
  end if;
end $$;

-- 2. 權限：叫車頁新增訂單、司機與總控台更新狀態
grant select, insert, update on public.orders to anon;
grant select, insert, update, delete on public.drivers to anon;
do $$
declare
  seq text;
begin
  select pg_get_serial_sequence('public.drivers', 'id') into seq;
  if seq is not null then
    execute format('grant usage, select on sequence %s to anon', seq);
  end if;
end $$;

-- 若 orders 已開啟 Row Level Security，需要以下 policy（RLS 未開啟時不影響）
do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'orders' and policyname = 'orders_anon_select') then
    create policy orders_anon_select on public.orders for select to anon using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'orders' and policyname = 'orders_anon_insert') then
    create policy orders_anon_insert on public.orders for insert to anon with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'orders' and policyname = 'orders_anon_update') then
    create policy orders_anon_update on public.orders for update to anon using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'drivers' and policyname = 'drivers_anon_all') then
    alter table public.drivers enable row level security;
    create policy drivers_anon_all on public.drivers for all to anon using (true) with check (true);
  end if;
end $$;

-- 3. 即時同步：讓司機面板與總控台收到新訂單推播
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
end $$;

-- 乘客識別、司機預估抵達、載客中預接下一單
alter table public.orders add column if not exists passenger_key text;
alter table public.orders add column if not exists eta_minutes integer;
alter table public.orders add column if not exists is_queued boolean not null default false;
alter table public.orders add column if not exists fare_type text;

-- 司機即時位置、抵達上車點、乘客取消原因
alter table public.orders add column if not exists driver_lat double precision;
alter table public.orders add column if not exists driver_lng double precision;
alter table public.orders add column if not exists driver_location_updated_at timestamptz;
alter table public.orders add column if not exists arrived_at timestamptz;
alter table public.orders add column if not exists cancel_reason text;

create table if not exists public.passenger_profiles (
  tenant_id text not null default 'qianhe',
  passenger_key text not null,
  display_name text,
  phone text,
  default_note text,
  updated_at timestamptz not null default now(),
  primary key (tenant_id, passenger_key)
);

create table if not exists public.saved_addresses (
  id bigint generated always as identity primary key,
  tenant_id text not null default 'qianhe',
  passenger_key text not null,
  label text not null,
  address text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.settlement_records (
  tenant_id text not null default 'qianhe',
  year integer not null,
  month integer not null,
  driver_name text not null,
  status text not null default 'unsettled',
  settled_at timestamptz,
  primary key (tenant_id, year, month, driver_name)
);

grant select, insert, update, delete on public.passenger_profiles to anon;
grant select, insert, update, delete on public.saved_addresses to anon;
grant select, insert, update, delete on public.settlement_records to anon;

do $$
declare
  seq text;
begin
  select pg_get_serial_sequence('public.saved_addresses', 'id') into seq;
  if seq is not null then
    execute format('grant usage, select on sequence %s to anon', seq);
  end if;
end $$;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'passenger_profiles' and policyname = 'passenger_profiles_anon_all') then
    alter table public.passenger_profiles enable row level security;
    create policy passenger_profiles_anon_all on public.passenger_profiles for all to anon using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'saved_addresses' and policyname = 'saved_addresses_anon_all') then
    alter table public.saved_addresses enable row level security;
    create policy saved_addresses_anon_all on public.saved_addresses for all to anon using (true) with check (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'settlement_records' and policyname = 'settlement_records_anon_all') then
    alter table public.settlement_records enable row level security;
    create policy settlement_records_anon_all on public.settlement_records for all to anon using (true) with check (true);
  end if;
end $$;

-- 注意：以上權限適合示範階段。持有公開金鑰的人都能讀取與修改所有車行的訂單。
-- 正式販售前請改為：車行／司機帳號登入（Supabase Auth），
-- 並把 policy 改成只允許存取 tenant_id 等於登入者所屬車行的資料。

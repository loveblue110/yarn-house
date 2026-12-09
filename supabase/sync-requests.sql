-- 구글 드라이브 동기화 신청: 누구나(로그인 없이) 이름+구글 메일을 남기고, 관리자(쩡)만 볼 수 있어요.
-- SQL Editor에서 이 파일을 한 번 실행한 뒤, 맨 아래 "관리자 등록" 줄을 본인 메일로 바꿔 한 번 실행하세요.

create table if not exists admins (user_id uuid primary key references auth.users on delete cascade);
alter table admins enable row level security;
revoke all on admins from anon, authenticated;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from admins where user_id = auth.uid())
$$;
grant execute on function is_admin() to anon, authenticated;

create table if not exists sync_requests (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 40),
  email text not null check (char_length(email) between 6 and 120 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  memo text not null default '' check (char_length(memo) <= 300),
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists sync_requests_done_idx on sync_requests(done, created_at desc);
alter table sync_requests enable row level security;

drop policy if exists "sync req add" on sync_requests;
create policy "sync req add" on sync_requests for insert to anon, authenticated with check (done = false);
drop policy if exists "sync req admin read" on sync_requests;
create policy "sync req admin read" on sync_requests for select to authenticated using (is_admin());
drop policy if exists "sync req admin update" on sync_requests;
create policy "sync req admin update" on sync_requests for update to authenticated using (is_admin()) with check (is_admin());
drop policy if exists "sync req admin delete" on sync_requests;
create policy "sync req admin delete" on sync_requests for delete to authenticated using (is_admin());

revoke all on sync_requests from anon, authenticated;
grant insert (name, email, memo) on sync_requests to anon, authenticated;
grant select, update (done), delete on sync_requests to authenticated;

-- 관리자 등록 (자랑하기에 한 번 로그인한 뒤, 아래 메일을 본인 구글 메일로 바꿔서 이 줄만 실행)
-- insert into admins select id from auth.users where email = '내구글메일@gmail.com' on conflict do nothing;

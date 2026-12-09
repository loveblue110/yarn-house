-- My yarn List: 자랑하기(커뮤니티) 데이터베이스 설정
-- Supabase 대시보드 > SQL Editor 에 통째로 붙여넣고 Run 하면 돼요.
-- 개인 데이터(실 목록, 작품 등)는 여기에 올라가지 않아요. 자랑하기에 올린 카드만 저장돼요.

-- (gen_random_uuid 는 Postgres 기본 함수라 확장이 필요 없어요)

-- 사람: 구글 로그인한 사용자마다 한 줄. share_code 는 자랑방 링크의 비밀 코드.
create table if not exists profiles (
  id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  avatar text not null default '',
  share_code text unique not null default substr(replace(gen_random_uuid()::text,'-',''),1,18),
  created_at timestamptz not null default now()
);

-- 자랑 글: 작품 카드 이미지 + 소개. visibility: private(나만) / friends(친구+링크) / public(전체)
create table if not exists posts (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references profiles on delete cascade,
  image_path text not null,
  title text not null default '',
  caption text not null default '',
  visibility text not null default 'friends' check (visibility in ('private','friends','public')),
  created_at timestamptz not null default now()
);
create index if not exists posts_owner_idx on posts(owner, created_at desc);

-- 친구: requester 가 신청, addressee 가 수락하면 status = accepted
create table if not exists friendships (
  requester uuid not null references profiles on delete cascade,
  addressee uuid not null references profiles on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

-- 자랑방 링크로 들어와 로그인한 사람 기록 (친구가 아니어도 친구 공개 글에 좋아요/댓글 가능)
create table if not exists room_access (
  owner uuid not null references profiles on delete cascade,
  viewer uuid not null references profiles on delete cascade,
  code text not null,
  created_at timestamptz not null default now(),
  primary key (owner, viewer)
);

create table if not exists likes (
  post_id uuid not null references posts on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references posts on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists comments_post_idx on comments(post_id, created_at);

-- 도우미 함수 ------------------------------------------------------------
create or replace function is_friend(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from friendships
    where status='accepted' and ((requester=a and addressee=b) or (requester=b and addressee=a)))
$$;

-- 링크 코드가 지금도 유효한지 (링크를 새로 만들면 예전 코드로 얻은 권한은 사라짐)
create or replace function has_room_access(o uuid, v uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from room_access r join profiles p on p.id=r.owner
    where r.owner=o and r.viewer=v and r.code=p.share_code)
$$;

create or replace function can_see(p posts) returns boolean
language sql stable security definer set search_path = public as $$
  select p.owner = auth.uid()
      or p.visibility = 'public'
      or (p.visibility = 'friends' and auth.uid() is not null
          and (is_friend(p.owner, auth.uid()) or has_room_access(p.owner, auth.uid())))
$$;

-- 로그인 없이 링크로 보기: 코드에 맞는 사람의 친구/전체 공개 글
create or replace function room_posts(p_code text)
returns table(id uuid, owner uuid, owner_name text, image_path text, title text, caption text,
              visibility text, created_at timestamptz, like_count bigint, comment_count bigint)
language sql stable security definer set search_path = public as $$
  select po.id, po.owner, pr.name, po.image_path, po.title, po.caption, po.visibility, po.created_at,
    (select count(*) from likes l where l.post_id=po.id), (select count(*) from comments c where c.post_id=po.id)
  from posts po join profiles pr on pr.id=po.owner
  where pr.share_code = p_code and po.visibility in ('friends','public')
  order by po.created_at desc
$$;

create or replace function room_comments(p_code text, pid uuid)
returns table(id uuid, user_name text, body text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, pr2.name, c.body, c.created_at
  from comments c join posts po on po.id=c.post_id join profiles pr on pr.id=po.owner join profiles pr2 on pr2.id=c.user_id
  where pr.share_code = p_code and po.id = pid and po.visibility in ('friends','public')
  order by c.created_at
$$;

-- 로그인한 사람이 링크로 들어오면 권한 기록
create or replace function claim_room(p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  select id into o from profiles where share_code = p_code;
  if o is null or auth.uid() is null or o = auth.uid() then return o; end if;
  insert into room_access(owner, viewer, code) values (o, auth.uid(), p_code)
    on conflict (owner, viewer) do update set code = excluded.code;
  return o;
end $$;

-- 링크 새로 만들기 (예전 링크는 더 이상 안 열림)
create or replace function reset_share_code() returns text
language sql security definer set search_path = public as $$
  update profiles set share_code = substr(replace(gen_random_uuid()::text,'-',''),1,18) where id = auth.uid() returning share_code
$$;

-- 처음 로그인하면 profiles 줄 자동 생성
create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles(id, name, avatar)
  values (new.id, coalesce(new.raw_user_meta_data->>'name',''), coalesce(new.raw_user_meta_data->>'avatar_url',''))
  on conflict do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- 보안 규칙 (RLS) ----------------------------------------------------------
alter table profiles enable row level security;
alter table posts enable row level security;
alter table friendships enable row level security;
alter table room_access enable row level security;
alter table likes enable row level security;
alter table comments enable row level security;

-- 이름과 사진은 로그인한 사람끼리 보임. share_code 는 본인만 직접 조회 (아래 뷰 참고)
drop policy if exists "profiles read" on profiles;
create policy "profiles read" on profiles for select using (auth.uid() is not null);
drop policy if exists "profiles update self" on profiles;
create policy "profiles update self" on profiles for update using (id = auth.uid()) with check (id = auth.uid());
revoke all on profiles from anon, authenticated;
grant select (id, name, avatar, created_at) on profiles to authenticated;
grant update (name, avatar) on profiles to authenticated;
create or replace function my_share_code() returns text
language sql stable security definer set search_path = public as $$ select share_code from profiles where id = auth.uid() $$;

drop policy if exists "posts read" on posts;
create policy "posts read" on posts for select using (can_see(posts));
drop policy if exists "posts write" on posts;
create policy "posts write" on posts for all using (owner = auth.uid()) with check (owner = auth.uid());

drop policy if exists "friends read" on friendships;
create policy "friends read" on friendships for select using (auth.uid() in (requester, addressee));
drop policy if exists "friends request" on friendships;
create policy "friends request" on friendships for insert with check (requester = auth.uid() and status = 'pending');
drop policy if exists "friends accept" on friendships;
create policy "friends accept" on friendships for update using (addressee = auth.uid()) with check (addressee = auth.uid());
drop policy if exists "friends remove" on friendships;
create policy "friends remove" on friendships for delete using (auth.uid() in (requester, addressee));

drop policy if exists "room read own" on room_access;
create policy "room read own" on room_access for select using (auth.uid() in (owner, viewer));

drop policy if exists "likes read" on likes;
create policy "likes read" on likes for select using (exists(select 1 from posts p where p.id = post_id));
drop policy if exists "likes add" on likes;
create policy "likes add" on likes for insert with check (user_id = auth.uid() and exists(select 1 from posts p where p.id = post_id));
drop policy if exists "likes remove" on likes;
create policy "likes remove" on likes for delete using (user_id = auth.uid());

drop policy if exists "comments read" on comments;
create policy "comments read" on comments for select using (exists(select 1 from posts p where p.id = post_id));
drop policy if exists "comments add" on comments;
create policy "comments add" on comments for insert with check (user_id = auth.uid() and exists(select 1 from posts p where p.id = post_id));
drop policy if exists "comments remove" on comments;
create policy "comments remove" on comments for delete
  using (user_id = auth.uid() or exists(select 1 from posts p where p.id = post_id and p.owner = auth.uid()));

-- 카드 이미지 저장소: 'cards' 버킷. 경로는 <내 id>/<무작위>.png, 본인 폴더에만 올리고 지울 수 있음
insert into storage.buckets (id, name, public) values ('cards', 'cards', true) on conflict (id) do nothing;
drop policy if exists "cards upload own" on storage.objects;
create policy "cards upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'cards' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "cards delete own" on storage.objects;
create policy "cards delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'cards' and (storage.foldername(name))[1] = auth.uid()::text);

-- 권한 (API 자동 권한을 껐을 때도 동작하도록 명시) ----------------------------
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on posts, friendships, likes, comments to authenticated;
grant select on room_access to authenticated;
grant select on posts, likes, comments to anon;
revoke all on room_access from anon;
grant execute on function room_posts(text), room_comments(text, uuid) to anon, authenticated;
grant execute on function claim_room(text), reset_share_code(), my_share_code() to authenticated;

-- 좋아요 V2 (likes-v2.sql 과 같은 내용) ------------------------------------

do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema='public' and table_name='posts' and column_name='like_count') then
    alter table posts add column like_count bigint not null default 0;
    update posts p set like_count = (select count(*) from likes l where l.post_id = p.id);
  end if;
end $$;

create table if not exists like_log (
  id bigserial primary key,
  post_id uuid not null references posts on delete cascade,
  user_id uuid references profiles on delete set null,   -- 로그인 안 했으면 비어 있음
  created_at timestamptz not null default now()
);
create index if not exists like_log_post_idx on like_log(post_id, created_at);
alter table like_log enable row level security;           -- 규칙이 없으니 앱(anon/로그인)에서는 읽기·쓰기 불가
revoke all on like_log from anon, authenticated;

-- 좋아요 +1. 볼 수 있는 글에만: 내 글, 전체 공개, 친구 공개(친구/링크 권한, 또는 지금 링크 코드가 맞을 때)
create or replace function add_like(pid uuid, p_code text default null) returns bigint
language plpgsql security definer set search_path = public as $$
declare po posts; n bigint;
begin
  select * into po from posts where id = pid;
  if po.id is null then raise exception 'not found'; end if;
  if not (can_see(po) or (po.visibility = 'friends' and p_code is not null
          and exists(select 1 from profiles where id = po.owner and share_code = p_code))) then
    raise exception 'not allowed';
  end if;
  update posts set like_count = like_count + 1 where id = pid returning like_count into n;
  insert into like_log(post_id, user_id) values (pid, auth.uid());
  return n;
end $$;
grant execute on function add_like(uuid, text) to anon, authenticated;

-- 링크로 볼 때 좋아요 수도 새 숫자로
create or replace function room_posts(p_code text)
returns table(id uuid, owner uuid, owner_name text, image_path text, title text, caption text,
              visibility text, created_at timestamptz, like_count bigint, comment_count bigint)
language sql stable security definer set search_path = public as $$
  select po.id, po.owner, pr.name, po.image_path, po.title, po.caption, po.visibility, po.created_at,
    po.like_count, (select count(*) from comments c where c.post_id=po.id)
  from posts po join profiles pr on pr.id=po.owner
  where pr.share_code = p_code and po.visibility in ('friends','public')
  order by po.created_at desc
$$;

-- 친구 V2 (friends-v2.sql 과 같은 내용) ------------------------------------
-- 6자리 친구 코드 만들기 (0-9, A-F)
create or replace function gen_friend_code() returns text
language plpgsql volatile set search_path = public as $$
declare c text;
begin
  loop
    c := upper(substr(replace(gen_random_uuid()::text,'-',''),1,6));
    exit when not exists(select 1 from profiles where friend_code = c);
  end loop;
  return c;
end $$;

alter table profiles add column if not exists friend_code text;
update profiles set friend_code = gen_friend_code() where friend_code is null;
alter table profiles alter column friend_code set default gen_friend_code();
create unique index if not exists profiles_friend_code_idx on profiles(friend_code);

-- 내 친구 코드 (본인만)
create or replace function my_friend_code() returns text
language sql stable security definer set search_path = public as $$ select friend_code from profiles where id = auth.uid() $$;

-- 친구 코드로 신청. 상대가 이미 나에게 신청했으면 바로 친구가 돼요. 돌려주는 값: 상대 이름과 결과
create or replace function friend_request_by_code(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare o profiles; r friendships;
begin
  if auth.uid() is null then raise exception '로그인이 필요해요'; end if;
  select * into o from profiles where friend_code = upper(trim(p_code));
  if o.id is null then raise exception '그런 친구 코드가 없어요'; end if;
  if o.id = auth.uid() then raise exception '내 코드예요'; end if;
  select * into r from friendships
    where (requester = auth.uid() and addressee = o.id) or (requester = o.id and addressee = auth.uid());
  if r.requester is null then
    insert into friendships(requester, addressee) values (auth.uid(), o.id);
    return json_build_object('name', o.name, 'result', 'sent');
  elsif r.status = 'accepted' then
    return json_build_object('name', o.name, 'result', 'already');
  elsif r.requester = o.id then
    update friendships set status = 'accepted' where requester = o.id and addressee = auth.uid();
    return json_build_object('name', o.name, 'result', 'accepted');
  else
    return json_build_object('name', o.name, 'result', 'pending');
  end if;
end $$;

revoke execute on function gen_friend_code() from anon, authenticated, public;
grant execute on function my_friend_code(), friend_request_by_code(text) to authenticated;

-- 동기화 신청 (sync-requests.sql 과 같은 내용) ------------------------------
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

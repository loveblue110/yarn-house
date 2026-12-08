-- 좋아요 V2: 로그인 없이 누구나, 누를 때마다 +1 (여러 번 가능)
-- 누가 눌렀는지는 like_log 표에만 남고, 앱에서는 아무도 못 봐요 (Supabase 대시보드 Table Editor에서만 확인).
-- 이미 schema.sql 을 실행했다면 이 파일만 SQL Editor에서 한 번 실행하면 돼요. 여러 번 실행해도 괜찮아요.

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

-- 친구 V2: 링크 없이 친구 코드로 신청 (+ 전체 공개 글에서 바로 신청은 앱에서 처리)
-- 이미 schema.sql 을 실행했다면 이 파일만 SQL Editor에서 한 번 실행하면 돼요. 여러 번 실행해도 괜찮아요.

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

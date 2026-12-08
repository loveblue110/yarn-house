-- 좋아요 숫자 되살리기: 예전 방식(likes 표)으로 눌린 좋아요 + 새 방식(like_log)으로 눌린 좋아요를 합쳐서 다시 계산
-- 숫자가 지금보다 줄어드는 일은 없어요. 여러 번 실행해도 괜찮아요.
update posts p set like_count = greatest(p.like_count,
  (select count(*) from likes l where l.post_id = p.id) + (select count(*) from like_log g where g.post_id = p.id));

-- 확인용: 글마다 예전 좋아요 / 새 좋아요 / 지금 숫자
select p.title, (select count(*) from likes l where l.post_id = p.id) as old_likes,
       (select count(*) from like_log g where g.post_id = p.id) as new_likes, p.like_count
from posts p order by p.created_at desc;

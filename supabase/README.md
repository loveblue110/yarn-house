# 자랑하기 서버 (Supabase) 설계

- 개인 데이터는 지금처럼 각자 기기 + 구글 드라이브. 자랑하기에 올린 카드만 Supabase에 저장.
- 로그인: Supabase Auth의 Google 로그인 (기존 구글 클라우드 프로젝트에 리디렉션 URI 추가).
- 공개 범위
  - private: 나만
  - friends: 친구(수락됨) + 내 자랑방 링크로 들어온 사람. 링크만 있으면 로그인 없이 보기 가능(room_posts), 댓글은 로그인 필요(claim_room 후).
  - public: 앱 쓰는 모든 로그인 사용자
- 링크 새로 만들기(reset_share_code)를 하면 예전 링크와 그 링크로 얻은 권한이 모두 막힘.
- 카드 이미지는 공개 버킷 'cards'에 무작위 경로로 저장 (주소를 아는 사람만 열 수 있음).
- 설정: schema.sql 을 SQL Editor에서 한 번 실행.
- 좋아요(V2): 로그인 없이 누구나 여러 번 누를 수 있음(add_like). posts.like_count 에 숫자, like_log 에 기록(로그인한 사람이면 누군지, 아니면 빈칸). like_log 는 앱에서 못 읽고 대시보드에서만 볼 수 있음. 기존 프로젝트는 likes-v2.sql 만 한 번 실행.
- 친구(V2): 6자리 친구 코드(profiles.friend_code, 본인만 my_friend_code 로 조회)로 신청(friend_request_by_code). 상대가 먼저 신청했으면 바로 수락. 기존 프로젝트는 friends-v2.sql 만 한 번 실행.
- 동기화 신청: sync_requests 에 누구나 이름·메일을 남길 수 있고(insert만), admins 에 등록된 사람만 읽기·처리. 관리자 메일은 저장소에 적지 않고 SQL Editor에서 직접 등록.

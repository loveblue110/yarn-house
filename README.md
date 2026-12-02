# My yarn List

실, 작품, 코바늘, 부자재, 뜨개 시간을 관리하는 웹앱이에요. 서버 없이 동작해요.

- **데이터 저장**: 각 사용자의 브라우저(IndexedDB) 안에 저장돼요. 앱 만든 사람도 남의 데이터를 볼 수 없어요.
- **구글 드라이브 동기화(선택)**: 사용자가 자기 구글 계정으로 로그인하면, 자기 드라이브의 숨김 앱 폴더(appDataFolder)에 데이터와 사진이 저장돼서 여러 기기가 맞춰져요.
- **백업**: 화면 위 `백업` 버튼에서 파일로 내보내고 불러올 수 있어요.

## 파일
| 파일 | 역할 |
|---|---|
| `index.html` | 앱 화면 (build.py로 만들어져요) |
| `store.js` | 기기 저장소 (IndexedDB) |
| `drive.js` | 구글 드라이브 동기화 |
| `config.js` | 설정: `googleClientId` |
| `sw.js`, `manifest.webmanifest`, `icon-*.png` | 홈 화면 앱 설정과 오프라인 지원 |
| `netlify.toml` | 넷리파이 배포 설정 |

## 배포
넷리파이에서 이 저장소를 연결하면 따로 빌드 없이 그대로 배포돼요 (publish 폴더 `.`).

## 구글 드라이브 동기화 켜기
1. Google Cloud Console에서 프로젝트를 만들고 **Google Drive API**를 사용 설정해요.
2. OAuth 동의 화면을 만들고 범위에 `.../auth/drive.appdata`를 추가해요.
3. 사용자 인증 정보 → OAuth 클라이언트 ID (웹 애플리케이션)을 만들고, 승인된 JavaScript 원본에 넷리파이 주소(예: `https://이름.netlify.app`)를 넣어요.
4. 받은 클라이언트 ID를 `config.js`의 `googleClientId`에 넣어요.

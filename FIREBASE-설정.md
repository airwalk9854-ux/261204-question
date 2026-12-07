# Firebase 연결 설정

`airwalk9854@gmail.com`은 최초 관리자 계정입니다. 관리자가 교육과정 설정 화면에서 교사 Google 이메일을 추가하며, 명단에 없는 Google 로그인 계정은 학생으로 처리됩니다. 학생은 첫 로그인 때 이름과 학번을 입력합니다.

## 1. Firebase 프로젝트와 웹 앱

1. Firebase Console에서 프로젝트를 만들고 웹 앱을 추가합니다.
2. 저장소 루트의 `.env.example`을 `.env`로 복사하고 Firebase 웹 설정값 여섯 개를 입력합니다.
3. `.env`에는 Firebase 웹 앱 설정값만 입력합니다. 교사 명단은 앱에서 관리하므로 `.env`에 계정별 이메일을 추가하지 않습니다.

Firebase 웹 설정값은 브라우저용 공개 설정입니다. `OPENAI_API_KEY`나 서비스 계정 비공개 키에는 `VITE_`를 붙이지 말고, 브라우저에 노출하지 마세요.

## 2. Google 로그인

Firebase Console의 **Authentication → 시작하기 → 로그인 방법 → Google**을 사용 설정합니다. 승인된 도메인에 배포 도메인과 개발 주소 `localhost`를 추가합니다.

## 3. Firestore

1. **Firestore Database → 데이터베이스 만들기**에서 데이터베이스를 만듭니다.
2. **규칙** 탭에 저장소의 `firestore.rules`를 게시합니다.

학생별 현재 작업은 `classroomStudents/{Firebase UID}`에 저장됩니다. 학생은 본인 기록만 읽고 쓸 수 있고, 교사 이메일 목록의 계정은 전체 학생 기록을 실시간으로 읽을 수 있습니다.

교사가 저장한 과목·단원·교육과정 정보는 `classroomSettings/curriculum` 문서에 저장됩니다. 로그인한 학생은 이 설정을 읽고, 교사만 변경할 수 있습니다.

## 4. 교사 계정 관리

최신 규칙을 게시한 후 `airwalk9854@gmail.com`으로 로그인하면 교사 명단 문서가 Firestore에 준비됩니다. 교사 대시보드의 **교육과정 설정 → 교사용 계정 관리**에서 이메일을 여러 줄로 입력하고 **교사 목록 저장**을 누르세요. 새 교사는 자기 Google 계정으로 로그인하면 교사 대시보드에 들어갑니다. 목록에 없는 계정은 학생으로 처리되며, 최초 관리자 계정은 목록에서 제외할 수 없습니다.

명단은 `classroomSettings/teachers` 한 곳에서 관리되고 앱·API·Firestore·Storage 권한이 같은 명단을 확인합니다. 추가할 때 코드와 규칙 파일을 매번 수정할 필요가 없습니다.
## 5. Firebase Storage

1. Firebase Console의 **Storage → 시작하기**에서 기본 버킷을 만듭니다. Cloud Storage for Firebase를 쓰려면 현재 Blaze 종량제 요금제와 결제 계정 연결이 필요합니다. 무료 사용량이 있더라도 초과분은 과금될 수 있으니 [요금 안내](https://firebase.google.com/pricing)를 먼저 확인하세요.
2. 버킷 위치를 고릅니다. 한국에서 사용한다면 서울(`asia-northeast3`)을 고려할 수 있습니다. 위치는 데이터 보관 지역과 요금에 영향을 주므로 학교 정책을 확인하세요.
3. Storage **Rules** 탭에 저장소의 `storage.rules` 내용을 붙여 넣고 게시합니다. Storage 규칙이 Firestore 교사 명단을 읽도록 연결 권한을 요청하면 허용합니다.

업로드 파일은 `materials/{고유ID}_{파일명}` 경로에 저장됩니다. 이 폴더를 Console에서 미리 만들 필요는 없습니다. 규칙은 지정 교사의 업로드·삭제를 허용하고, 로그인 사용자의 자료 읽기를 허용합니다. [Storage 시작 안내](https://firebase.google.com/docs/storage/web/start) · [Storage 보안 규칙](https://firebase.google.com/docs/storage/security)

## 6. RAG API 서버 인증

앱은 Storage에 원본을 저장한 뒤 같은 파일을 기존 API 서버에 보내 OpenAI File Search 색인에 등록합니다. 서버 API는 Firebase 로그인 토큰을 확인하고, 교사만 자료 업로드·삭제를 할 수 있도록 Firebase Admin SDK로 인증합니다.

1. Firebase Console에서 **프로젝트 설정 → 서비스 계정 → 새 비공개 키 생성**을 선택해 JSON 키 파일을 받습니다.
2. 키 파일을 저장소 바깥의 안전한 위치에 둡니다. GitHub에 올리거나 채팅으로 공유하지 마세요.
3. `.env`의 `GOOGLE_APPLICATION_CREDENTIALS`에 파일의 전체 경로를 넣습니다.

```env
GOOGLE_APPLICATION_CREDENTIALS=C:/secure/firebase-admin-key.json
```

`.env`에는 이미 `VITE_FIREBASE_PROJECT_ID`가 있으므로 별도 프로젝트 ID 입력은 필요하지 않습니다. Firebase Admin 키는 서버에서만 사용됩니다.

## 7. 실행

두 명령을 각각 별도 터미널에서 실행합니다.

```powershell
npm.cmd run api
```

```powershell
npm.cmd run dev
```

지원 파일은 PDF, DOCX, TXT, MD이며 최대 20MB입니다. 업로드는 Firebase Storage 원본 저장과 OpenAI 검색 색인을 모두 수행합니다. 앱을 배포할 때는 API 서버도 외부에서 접근할 수 있는 서버 환경에 배포하고, 서비스 계정 키와 OpenAI 키를 서버 비밀 설정에 보관해야 합니다.

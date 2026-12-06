# Firebase 연결 설정

이 저장소에는 Firebase SDK가 설치되어 있고, Firebase 웹 설정값을 `.env`에서 읽도록 준비했습니다. `.env`는 Git에 올라가지 않습니다. 단, Firebase 웹 설정은 브라우저에서 사용되는 공개 설정이며 비공개 키가 아닙니다.

## 1. Firebase 프로젝트와 웹 앱 만들기

1. Firebase Console에서 프로젝트를 만든 뒤 프로젝트에 웹 앱을 추가합니다.
2. 앱 등록 화면에서 나온 `firebaseConfig` 값을 확인합니다.
3. 저장소 루트의 `.env.example`을 복사해 `.env`를 만들고 여섯 항목을 채웁니다.

```env
VITE_FIREBASE_API_KEY=콘솔의 apiKey
VITE_FIREBASE_AUTH_DOMAIN=프로젝트ID.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=프로젝트ID
VITE_FIREBASE_STORAGE_BUCKET=콘솔의 storageBucket
VITE_FIREBASE_MESSAGING_SENDER_ID=콘솔의 messagingSenderId
VITE_FIREBASE_APP_ID=콘솔의 appId
```

기존 OpenAI `OPENAI_API_KEY`도 같은 `.env`에 유지하되, `VITE_` 접두어를 붙이지 마세요. 서비스 계정 JSON, 개인 키, OpenAI 키는 브라우저에 노출하면 안 됩니다. `.env`를 바꾼 뒤에는 Vite 개발 서버를 다시 시작해야 합니다.

## 2. Google 로그인 켜기

Firebase Console에서 **Authentication → 시작하기 → 로그인 방법 → Google → 사용 설정**을 켜고 저장합니다. 같은 Authentication 설정의 승인된 도메인에 로컬 개발 호스트와 실제 배포 도메인을 추가합니다. OAuth 동의 화면이 요구되면 서비스 이름과 지원 이메일도 설정합니다.

## 3. Firestore 만들기 및 규칙 게시

1. **Firestore Database → 데이터베이스 만들기**를 선택합니다.
2. 프로덕션 모드로 시작합니다.
3. Firestore 규칙 탭에 저장소의 `firestore.rules` 내용을 붙여 넣고 게시합니다.
4. 앱을 처음 사용할 때는 테스트 반 ID를 정합니다(예: `science-2026`).
5. Authentication에서 교사 Google 계정을 만든 후 Firestore에 다음 문서를 관리자가 직접 추가합니다.

```text
classes/science-2026/members/{교사 Firebase UID}
  role: "teacher"
  name: "교사 이름"
```

학생도 Authentication에 등록한 뒤 같은 위치에 각 UID로 문서를 만들고 `role: "student"`, `name`, `studentNumber` 필드를 넣습니다. 이 문서 생성은 교사가 앱에서 임의로 권한을 부여하지 못하도록 현재 규칙에서 막아 두었습니다. 문서 ID는 이메일이나 학번이 아니라 Authentication의 **UID**를 사용하세요.

현재 앱의 대시보드 코드는 기존 `classroomStudents` 컬렉션을 읽도록 되어 있어 새 규칙의 `classes/{classId}/students/{uid}` 구조와 연결하는 코드 변경이 추가로 필요합니다. 따라서 규칙을 게시해도 기존 화면 데이터 흐름이 자동 전환되지는 않습니다.

## 4. Cloud Storage 만들기 및 규칙 게시

1. **Storage → 시작하기**에서 버킷을 만듭니다.
2. 규칙 탭에 저장소의 `storage.rules`를 게시합니다.
3. 업로드 파일 경로는 다음 형태로 사용합니다.

```text
classes/{classId}/materials/{fileName}
```

현재 RAG 업로드 화면/API는 Firebase Storage를 사용하지 않고 OpenAI File Search에 직접 올립니다. Storage 원본 보관을 함께 하려면 업로드 코드를 추가 연결해야 합니다. 검색 인덱스와 원본 파일 저장소는 별도입니다.

## 5. 연결 확인과 다음 코드 작업

```powershell
npm.cmd run dev
```

설정 누락 여부는 브라우저 개발자 도구에서 `missingFirebaseConfig`로 확인할 수 있습니다. 실제 Google 로그인을 완료하기 전까지 현재 로그인 화면과 Firestore 데이터 연결은 데모 동작이 남아 있습니다. 다음 코드 단계는 Google 버튼을 Firebase Auth 팝업으로 교체하고, 사용자 UID 기반 Firestore 저장·실시간 구독과 교사 권한 검사를 연결하는 것입니다.

학생 기록에는 이름, 학번, 학습 내용이 포함될 수 있으므로, 실제 학생에게 열기 전에 학교 계정 정책과 보호자/학생 고지 요건을 확인하고 테스트 계정으로 규칙을 점검하세요.

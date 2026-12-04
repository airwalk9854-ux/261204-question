# OpenAI API 연결

## 1. 키 등록

1. 프로젝트 루트의 `.env.example`을 복사해 `.env` 파일을 만듭니다.
2. `.env`에서 `OPENAI_API_KEY=` 뒤에 OpenAI API 키를 입력합니다.
3. 필요한 경우 `OPENAI_MODEL` 값을 사용할 수 있는 모델명으로 바꿉니다.

예시: OPENAI_API_KEY=여기에_발급받은_API_키 / OPENAI_MODEL=gpt-4.1-mini / API_PORT=8787

키는 서버 전용 `.env`에서만 읽습니다. 브라우저 코드나 VITE_ 환경 변수에 API 키를 넣지 마세요. `.env`는 Git에서 제외됩니다.

## 2. 실행

터미널 두 개에서 프로젝트 폴더로 이동한 뒤 각각 실행합니다.

터미널 1: `npm.cmd run api`

터미널 2: `npm.cmd run dev`

Vite가 `/api` 요청을 로컬 API 서버로 전달합니다. 서버 상태는 `http://127.0.0.1:8787/api/health`에서 확인할 수 있습니다. `configured`가 `true`이면 키가 읽힌 것입니다.

## 3. 앱에서 사용

학생 화면에서 질문을 분석하거나 수정 질문을 제출하면 `/api/analyze`가 OpenAI Responses API를 호출합니다. 입력한 질문과 교사 교육과정 맥락이 모델에 전달되고 유형·깊이 점수·발전 제안·배경 지식을 돌려받습니다.

Firebase 웹 설정은 `src/firebase-config.js`에 별도로 입력합니다. Firebase 웹 설정의 `apiKey`는 브라우저용 프로젝트 식별 설정이며, OpenAI 비밀 키와 다릅니다.

현재 자료 라이브러리는 업로드한 문서 내용을 RAG 인덱스로 만들지 않습니다. API는 참고 자료 텍스트 입력을 받을 수 있도록 되어 있으나, PDF/DOCX 텍스트 추출과 검색 저장소는 별도 구현이 필요합니다.

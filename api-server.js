import http from 'node:http'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { applicationDefault, getApp, getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore'

const root = fileURLToPath(new URL('.', import.meta.url))
try {
  const env = readFileSync(root + '.env', 'utf8')
  for (const line of env.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
  }
} catch { }

const port = Number(process.env.API_PORT || 8787)
const projectId = process.env.VITE_FIREBASE_PROJECT_ID || process.env.FIREBASE_PROJECT_ID
const bootstrapTeacherEmail = 'airwalk9854@gmail.com'
const statePath = root + '.openai-vector-store.json'
const loadState = () => { try { return JSON.parse(readFileSync(statePath, 'utf8')) } catch { return { vectorStoreId: process.env.OPENAI_VECTOR_STORE_ID || '', documents: [] } } }
const state = loadState()
const send = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(data))
}

function parseModelJson(text) {
  const cleaned = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start < 0 || end < start) throw new Error('AI 응답에서 분석 결과를 찾지 못했습니다.')
  return JSON.parse(cleaned.slice(start, end + 1))
}

async function authenticate(req, res, teacherOnly = false) {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) {
    send(res, 401, { error: 'Google 로그인이 필요합니다.' })
    return null
  }
  try {
    const adminApp = getApps().length ? getApp() : initializeApp({ credential: applicationDefault(), ...(projectId ? { projectId } : {}) })
    const user = await getAuth(adminApp).verifyIdToken(token)
    let isTeacher = user.email?.toLowerCase() === bootstrapTeacherEmail
    if (teacherOnly && !isTeacher) {
      const roster = await getAdminFirestore(adminApp).doc('classroomSettings/teachers').get()
      isTeacher = roster.exists && (roster.data().emails || []).includes(user.email?.toLowerCase())
    }
    if (teacherOnly && !isTeacher) {
      send(res, 403, { error: '교사 계정만 사용할 수 있습니다.' })
      return null
    }
    return user
  } catch (error) {
    console.error('Firebase token verification failed:', error.message)
    send(res, 401, { error: '로그인 확인에 실패했습니다. 다시 로그인해 주세요.' })
    return null
  }
}

async function openai(path, options = {}) {
  const response = await fetch('https://api.openai.com/v1' + path, {
    ...options,
    signal: options.signal || AbortSignal.timeout(60_000),
    headers: { authorization: 'Bearer ' + process.env.OPENAI_API_KEY, ...(options.headers || {}) },
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error?.message || 'OpenAI API 요청에 실패했습니다.')
  return data
}

async function ensureVectorStore() {
  if (state.vectorStoreId) return state.vectorStoreId
  const created = await openai('/vector_stores', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: '개념 기반 탐구 수업 자료' }),
  })
  state.vectorStoreId = created.id
  writeFileSync(statePath, JSON.stringify(state, null, 2))
  return state.vectorStoreId
}

async function respond(input, instructions, { searchFiles = false, webSearch = false, returnSources = false, maxOutputTokens = 1000 } = {}) {
  const body = {
    model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
    input,
    instructions,
    max_output_tokens: maxOutputTokens,
  }
  const tools = []
  if (searchFiles && state.vectorStoreId) {
    tools.push({ type: 'file_search', vector_store_ids: [state.vectorStoreId], max_num_results: 5 })
    body.include = ['file_search_call.results']
  }
  if (webSearch) {
    tools.push({
      type: 'web_search',
      search_context_size: 'medium',
    })
    body.tool_choice = { type: 'web_search' }
    body.include = [...(body.include || []), 'web_search_call.action.sources']
  }
  if (tools.length) body.tools = tools
  const result = await openai('/responses', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(webSearch ? 85_000 : 60_000),
  })
  const outputText = (result.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('\n')
  if (!returnSources) return outputText
  const sources = []
  for (const item of result.output || []) {
    for (const content of item.content || []) {
      for (const annotation of content.annotations || []) {
        if (annotation.type === 'url_citation' && annotation.url) sources.push({ title: annotation.title || '', url: annotation.url })
      }
    }
    if (item.type === 'web_search_call') {
      for (const source of item.action?.sources || []) {
        if (source.url) sources.push({ title: source.title || '', url: source.url })
      }
    }
  }
  return { text: outputText, sources: [...new Map(sources.map(source => [source.url, source])).values()].slice(0, 6) }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/api/health') {
    return send(res, 200, { ok: true, configured: Boolean(process.env.OPENAI_API_KEY) })
  }
  if (req.method === 'GET' && req.url === '/api/library') {
    if (!await authenticate(req, res, true)) return
    return send(res, 200, { documents: state.documents, searchReady: Boolean(state.vectorStoreId) })
  }
  const deleteDocument = req.url?.match(/^\/api\/library\/([^/]+)$/)
  if (req.method === 'DELETE' && deleteDocument) {
    try {
      if (!await authenticate(req, res, true)) return
      const fileId = decodeURIComponent(deleteDocument[1])
      const document = state.documents.find(item => item.id === fileId)
      if (state.vectorStoreId) await openai('/vector_stores/' + state.vectorStoreId + '/files/' + fileId, { method: 'DELETE' })
      state.documents = state.documents.filter(item => item.id !== fileId)
      writeFileSync(statePath, JSON.stringify(state, null, 2))
      return send(res, 200, { ok: true, storagePath: document?.storagePath || '' })
    } catch (error) {
      return send(res, 502, { error: error.message })
    }
  }
  if (!process.env.OPENAI_API_KEY && req.url?.startsWith('/api/')) return send(res, 503, { error: '서버에 OPENAI_API_KEY를 설정해 주세요.' })

  if (req.method === 'POST' && req.url === '/api/library/upload') {
    try {
      if (!await authenticate(req, res, true)) return
      const chunks = []
      let size = 0
      for await (const chunk of req) {
        size += chunk.length
        if (size > 20 * 1024 * 1024) return send(res, 413, { error: '파일은 20MB 이하로 등록해 주세요.' })
        chunks.push(chunk)
      }
      const bytes = Buffer.concat(chunks)
      const name = decodeURIComponent(req.headers['x-file-name'] || '수업자료.txt')
      const storagePath = String(req.headers['x-storage-path'] || '')
      if (!storagePath.startsWith('materials/')) return send(res, 400, { error: 'Firebase Storage에 먼저 자료를 업로드해 주세요.' })
      if (!/\.(pdf|docx|txt|md)$/i.test(name)) return send(res, 415, { error: 'PDF, DOCX, TXT, MD 파일만 지원합니다.' })
      const storeId = await ensureVectorStore()
      const form = new FormData()
      form.append('purpose', 'assistants')
      form.append('file', new Blob([bytes]), name)
      const uploaded = await openai('/files', { method: 'POST', body: form })
      const attached = await openai('/vector_stores/' + storeId + '/files', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ file_id: uploaded.id }),
      })
      const doc = { id: uploaded.id, name, storagePath, status: attached.status || 'in_progress', createdAt: Date.now() }
      state.documents = [doc, ...state.documents.filter(item => item.id !== doc.id)]
      writeFileSync(statePath, JSON.stringify(state, null, 2))
      return send(res, 200, { document: doc, searchReady: true })
    } catch (error) {
      console.error('File indexing failed:', error.message)
      return send(res, 502, { error: error.message })
    }
  }

  let bodyText = ''
  if (req.method === 'POST') {
    try {
      for await (const chunk of req) {
        bodyText += chunk
        if (bodyText.length > 40_000) return send(res, 413, { error: '요청 내용이 너무 깁니다.' })
      }
    } catch { return send(res, 400, { error: '요청 본문을 읽지 못했습니다.' }) }
  }

  if (req.method === 'POST' && req.url === '/api/curriculum/coach') {
    try {
      if (!await authenticate(req, res, true)) return
      const { curriculum = {}, mode = 'review' } = JSON.parse(bodyText || '{}')
      const text = await respond(
        '다음 2022 개정 교육과정 및 수업 설계를 검토하세요.\n과목: ' + (curriculum.subject || '미입력') + '\n단원: ' + (curriculum.unit || '미입력') + '\n성취기준: ' + (curriculum.achievement || '미입력') + '\n핵심 개념: ' + (curriculum.concept || '미입력') + '\n핵심 아이디어: ' + (curriculum.idea || '미입력') + '\n핵심 질문: ' + (curriculum.essential || '미입력') + '\n요청 모드: ' + mode,
        '당신은 개념 기반 탐구 학습과 2022 개정 교육과정에 익숙한 교육과정 설계 조력자입니다. 사용자가 제공한 성취기준과 핵심 개념을 근거로 핵심 아이디어를 설계하세요. 핵심 아이디어는 성취기준과 핵심 개념을 종합하여 학습 후에도 여러 사례에 일반화할 수 있는 교과의 중요한 이해를 간결한 진술문으로 표현한 것입니다. 성취기준을 그대로 바꾸어 쓰거나 활동 절차를 나열하지 마세요. 핵심 질문은 학생이 그 핵심 아이디어에 도달하는 데 필요한 가장 중심적인 탐구 질문이며, 핵심 아이디어의 핵심 개념과 관계를 실제로 생각하게 해야 합니다. 기존에 입력한 핵심 아이디어와 질문이 있다면 성취기준·개념과의 정합성, 서로의 논리적 연결, 학생의 탐구 가능성을 평가하고 무엇이 잘 연결되거나 빠졌는지 구체적으로 피드백하세요. ' + (mode === 'generate' ? '핵심 아이디어와 핵심 질문을 각각 새 초안으로 제안하세요.' : '현재 입력을 검토하고 핵심 아이디어와 핵심 질문의 보완 초안을 제안하세요.') + ' 핵심 아이디어와 질문은 criteria.idea 및 criteria.essential 입력란에 바로 넣을 수 있도록 독립된 문장으로 작성하세요. 학생 탐구의 연결 예시도 제안하세요: factual은 단원의 핵심 사실·개념·사례를 확인하고, conceptual은 확인한 사실을 추론하여 개념 간 관계를 연결하고 핵심 아이디어로 일반화하며, debatable은 필요할 때 근거를 비교하고 비판적 대화로 이해를 심화하는 질문입니다. 논쟁적 질문을 모든 단원에 억지로 만들지 말고 적절하지 않으면 빈 문자열로 반환하고 이유를 feedback에 설명하세요. 입력 자료가 부족하면 추측하지 말고 어떤 정보가 부족한지 밝히세요. 자료 검색 결과가 있으면 실제 검색된 자료만 근거로 쓰세요. 한국어 JSON 객체만 반환하세요: {"feedback":"교육과정-핵심 아이디어-핵심 질문의 연결 평가와 보완 이유","idea":"일반화 가능한 핵심 아이디어 초안","essential":"핵심 아이디어에 도달하는 중심 질문 초안","sequence":{"factual":"사실 확인 질문 예시","conceptual":"사실을 연결해 추론하는 질문 예시","debatable":"필요한 경우 비판적 대화를 여는 질문 예시 또는 빈 문자열"}}',
        { searchFiles: true },
      )
      return send(res, 200, JSON.parse(text.trim()))
    } catch (error) {
      console.error('Curriculum coach failed:', error.message)
      return send(res, 502, { error: error.message })
    }
  }

  if (req.method === 'POST' && req.url === '/api/question-examples') {
    try {
      if (!await authenticate(req, res)) return
      const { curriculum = {} } = JSON.parse(bodyText || '{}')
      const text = await respond(
        '과목: ' + (curriculum.subject || '미입력') + '\n단원: ' + (curriculum.unit || '미입력') + '\n배운 내용: ' + (curriculum.achievement || '미입력') + '\n주요 개념: ' + (curriculum.concept || '미입력') + '\n이 단원에서 꼭 이해할 큰 생각: ' + (curriculum.idea || '미입력') + '\n수업에서 풀어갈 중요한 궁금증: ' + (curriculum.essential || '미입력'),
        '중학생이 자기 과목과 단원에 맞는 질문 예시를 이해하도록 돕는 교사입니다. 입력된 수업 내용과 검색된 수업 자료를 바탕으로 학생이 실제로 탐구할 수 있는 짧고 구체적인 질문을 세 개 만드세요. factual은 이 단원에서 배우는 사실·개념·사례를 확인하는 질문, conceptual은 확인한 사실을 추론해 연결하고 다른 상황에도 생각을 넓힐 수 있는 질문, debatable은 답이 하나로 정해지지 않아 근거를 비교하고 대화할 수 있는 질문입니다. 모든 질문은 이 단원의 큰 이해와 중요한 궁금증을 향해야 하며, 중학생이 쓰는 쉬운 말로 작성하세요. 교사용 전문 용어를 질문 문장에 넣지 마세요. 입력에 없는 사실을 단정하지 말고, 질문 형태로 탐구할 내용을 묻도록 하세요. 단원 내용상 논쟁 질문이 억지스럽다면 debatable은 빈 문자열로 반환하세요. 검색된 자료가 있으면 그 자료 범위 안에서 예시를 만드세요. 한국어 JSON 객체만 반환하세요: {"factual":"사실을 확인하는 질문","conceptual":"사실을 연결해 생각하는 질문","debatable":"필요한 경우 열린 토론 질문 또는 빈 문자열"}',
        { searchFiles: true },
      )
      const examples = JSON.parse(text.trim())
      return send(res, 200, { examples: {
        factual: String(examples.factual || ''),
        conceptual: String(examples.conceptual || ''),
        debatable: String(examples.debatable || ''),
      } })
    } catch (error) {
      console.error('Question examples generation failed:', error.message)
      return send(res, 502, { error: '과목별 질문 예시를 만들지 못했습니다. 수업 설정이나 API 연결을 확인해 주세요.' })
    }
  }

  if (req.method === 'POST' && req.url === '/api/library/analyze') {
    try {
      if (!await authenticate(req, res)) return
      const { question } = JSON.parse(bodyText || '{}')
      if (!state.vectorStoreId) return send(res, 409, { error: '먼저 자료 라이브러리에 수업 문서를 등록해 주세요.' })
      const text = await respond(
        question || '등록된 수업 자료의 핵심 개념과 탐구 질문 유형에 대한 내용을 요약하고, 자료에서 찾은 근거를 밝혀 주세요.',
        '당신은 수업 자료 검색 조력자입니다. 등록된 자료에서 질문과 관련된 부분을 검색하고, 검색된 내용만 근거로 요약하세요. 관련 내용을 찾지 못하면 없다고 말하세요. 가능하면 문서 이름이나 절·쪽수를 함께 밝혀 주세요. 한국어로 답하세요.',
        { searchFiles: true },
      )
      return send(res, 200, { answer: text })
    } catch (error) {
      console.error('Library retrieval failed:', error.message)
      return send(res, 502, { error: error.message })
    }
  }

  if (req.method !== 'POST' || req.url !== '/api/analyze') return send(res, 404, { error: '요청 경로를 찾을 수 없습니다.' })
  if (!await authenticate(req, res)) return
  if (!process.env.OPENAI_API_KEY) return send(res, 503, { error: '서버에 OPENAI_API_KEY를 설정해 주세요.' })

  try {
      const { question, curriculum = {} } = JSON.parse(bodyText || '{}')
    if (typeof question !== 'string' || !question.trim()) return send(res, 400, { error: '탐구 질문을 입력해 주세요.' })

      const response = await respond(
      '학생 질문:\n' + question.trim() + '\n\n수업 맥락:\n과목: ' + (curriculum.subject || '미입력') + '\n단원: ' + (curriculum.unit || '미입력') + '\n성취기준: ' + (curriculum.achievement || '미입력') + '\n핵심 개념: ' + (curriculum.concept || '미입력') + '\n핵심 아이디어: ' + (curriculum.idea || '미입력') + '\n핵심 질문: ' + (curriculum.essential || '미입력'),
      '당신은 중학생에게 질문 피드백을 주는 친절한 교사입니다. 분석 시 입력된 수업 목표와 내용, 점수 기준을 따르되 학생용 문장에서는 성취기준·핵심 개념·핵심 아이디어·핵심 질문 같은 교사용 용어를 쉬운 말로 풀어 쓰세요. assessment에는 질문의 좋은 점과 보완할 점을 평가하고, feedback에는 무엇을 더 살펴보고 어떻게 생각을 발전시킬지 구체적으로 안내하세요. background에는 입력된 과목·단원·성취기준·주요 개념·수업 목표와 직접 연결되는 사실과 배경을 작성하세요. 반드시 web_search로 검색한 공신력 있는 출처를 근거로 삼으세요. 검색은 정부·공공기관(go.kr, gov), 대학·연구기관(ac.kr), 국제기구, 박물관·공공 기록관, 공신력 있는 백과사전 등 신뢰도 높은 출처를 우선하고 위키·개인 블로그·커뮤니티 글은 근거로 쓰지 마세요. 사실은 검색된 출처가 뒷받침하는 범위에서만 쓰고 관련 출처 링크는 응답의 sources로 표시됩니다. 교육과정 및 검색자료와 연결되지 않는 일반 설명을 채워 넣지 말고, 근거가 부족하면 확인이 필요하다고 밝히세요. 역사에서는 시대와 사건의 순서, 인물·집단의 역할, 제도 변화와 결과를, 다른 과목에서는 입력된 교과에 맞는 원리·사례·자료를 설명하세요. suggestions는 2~3개를 제안하세요. 질문이 사실 확인에 머물거나 기초적인 개념 질문이면, 먼저 구체적인 사실을 연결해 더 깊이 추론하는 개념적 질문으로 발전시키는 구상을 제안하세요. 주제에 실제로 서로 다른 근거와 관점이 있어 토론할 수 있다면 논쟁적 질문으로 발전하는 구상도 제안하되 억지로 찬반을 만들지 마세요. 이미 충분히 깊은 질문이면 다음 단계로 확장하거나 관점·근거를 비교하게 하세요. 각 구상에는 focus(살펴볼 구체적 사실이나 관점), connection(수업에서 배울 큰 생각과의 연결), question(학생이 스스로 발전시킬 생각거리 질문)을 넣고 완성 답안을 대신 써 주지 마세요. 질문 유형과 점수는 기존 네 기준으로 평가하고, 학생에게 세부 점수·가중치는 보이지 않게 하세요. 출력은 다음 키를 갖는 한국어 JSON 객체만 반환하세요: {"type":"사실적 질문|개념적 질문|논쟁적 질문","coreIdeaAlignment":0,"essentialQuestionAlignment":0,"curriculumAlignment":0,"inquiryProgression":0,"assessment":"쉬운 말로 쓴 질문 평가","feedback":"구체적인 탐구 안내","background":"웹에서 찾은 관련 사실과 배경","suggestions":[{"focus":"살펴볼 구체적 내용","connection":"배울 큰 생각과의 연결","question":"질문 발전을 위한 생각거리"}]}',
        { webSearch: true, returnSources: true, maxOutputTokens: 1800 },
    )
      const result = parseModelJson(response.text)
    if (!['사실적 질문', '개념적 질문', '논쟁적 질문'].includes(result.type)) throw new Error('AI 응답의 질문 유형이 올바르지 않습니다.')
    const rubricKeys = ['coreIdeaAlignment', 'essentialQuestionAlignment', 'curriculumAlignment', 'inquiryProgression']
    const rubric = Object.fromEntries(rubricKeys.map((key) => {
      const value = result[key]
      const numeric = typeof value === 'number' ? value : Number(String(value ?? '').match(/-?\d+(?:\.\d+)?/)?.[0])
      return [key, numeric]
    }))
    if (rubricKeys.some((key) => !Number.isFinite(rubric[key]))) throw new Error('AI 응답에 점수 세부 항목이 없습니다.')
    for (const key of rubricKeys) rubric[key] = Math.max(0, Math.min(100, Math.round(rubric[key])))
    result.score = Math.round(rubric.coreIdeaAlignment * 0.35 + rubric.essentialQuestionAlignment * 0.35 + rubric.curriculumAlignment * 0.2 + rubric.inquiryProgression * 0.1)
    delete result.scoreBreakdown
    for (const key of rubricKeys) delete result[key]
    for (const key of ['assessment', 'feedback', 'background']) result[key] = typeof result[key] === 'string' ? result[key] : ''
    result.suggestions = Array.isArray(result.suggestions)
      ? result.suggestions.slice(0, 3).filter(item => item && typeof item === 'object').map(item => ({
        focus: String(item.focus || ''),
        connection: String(item.connection || ''),
        question: String(item.question || ''),
      }))
      : []
    result.sources = response.sources
    return send(res, 200, result)
  } catch (error) {
    console.error('Question analysis failed:', error.message)
    const message = error.message.includes('점수')
      ? '점수를 계산하지 못했습니다. 다시 분석해 주세요.'
      : '질문 분석을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.'
    return send(res, 502, { error: message })
  }
})

server.listen(port, '127.0.0.1', () => console.log('AI API server listening on http://127.0.0.1:' + port))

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

async function respond(input, instructions, { searchFiles = false } = {}) {
  const body = {
    model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
    input,
    instructions,
    max_output_tokens: 1000,
  }
  if (searchFiles && state.vectorStoreId) {
    body.tools = [{ type: 'file_search', vector_store_ids: [state.vectorStoreId], max_num_results: 5 }]
    body.include = ['file_search_call.results']
  }
  const result = await openai('/responses', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return (result.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('\n')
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

    const text = await respond(
      '학생 질문:\n' + question.trim() + '\n\n수업 맥락:\n과목: ' + (curriculum.subject || '미입력') + '\n단원: ' + (curriculum.unit || '미입력') + '\n성취기준: ' + (curriculum.achievement || '미입력') + '\n핵심 개념: ' + (curriculum.concept || '미입력') + '\n핵심 아이디어: ' + (curriculum.idea || '미입력') + '\n핵심 질문: ' + (curriculum.essential || '미입력'),
      '당신은 중학생의 개념 기반 탐구를 돕는 교사입니다. 핵심 아이디어는 성취기준과 핵심 개념을 종합해 학습 뒤에도 일반화할 수 있도록 진술한 교과의 중요한 이해입니다. 핵심 질문은 학생이 그 핵심 아이디어에 도달하는 데 필요한 가장 중심적인 질문입니다. 학생의 탐구 질문은 핵심 질문에 곧바로 답하기 어려운 학생이 사실을 확인하고, 사실을 바탕으로 추론해 개념을 연결하고, 필요하면 서로 다른 관점의 비판적 대화로 이해를 심화하도록 단계적으로 쌓이는 질문입니다. 이 구조와 입력된 과목, 단원, 성취기준, 핵심 개념, 핵심 아이디어, 핵심 질문을 반드시 함께 분석하세요. 특히 핵심 아이디어 및 핵심 질문과 학생 질문의 연결을 가장 중요하게 보세요. 사실적 질문은 단원의 개념이나 예를 확인하는 출발점일 수 있으므로 그 자체로 낮게 평가하지 말고, 핵심 아이디어를 향한 필요한 단계인지 판단하세요. 개념적 질문은 학습한 사실과 추론으로 개념 간 연결을 만들고 다른 상황에도 전이할 수 있는지 보세요. 논쟁적 질문은 정해진 답이 없는 쟁점에서 근거 비교와 비판적 대화로 이해를 깊게 하는지 보세요. 학생 대신 질문을 완성하지 말고 수업 목표에 맞춰 다음 단계로 발전시키는 구체적인 제안을 하세요. 핵심 아이디어나 핵심 질문이 비어 있으면 이를 추측해 채우지 말고, 그 항목에 대한 연계 판단이 제한됨을 반영하세요. 단원과 성취기준이 비어 있어도 교육과정에 연결된 것처럼 꾸며내지 마세요. 다음 네 항목을 각각 0부터 100까지 정수로 평가하세요: coreIdeaAlignment는 핵심 아이디어와의 연결, essentialQuestionAlignment는 핵심 질문에 대한 기여, curriculumAlignment는 성취기준·핵심 개념·단원과의 정합성, inquiryProgression은 사실 확인·개념적 추론·논쟁적 대화 중 현재 질문의 단계 적절성입니다. 0~39는 연결이 거의 없음, 40~59는 부분적 연결, 60~79는 분명한 연결, 80~100은 직접적이고 강한 연결입니다. 질문의 길이, 어려운 표현, 논쟁성 자체에 가산점을 주지 마세요. 최종 score는 서버가 네 항목의 가중치(coreIdeaAlignment 35%, essentialQuestionAlignment 35%, curriculumAlignment 20%, inquiryProgression 10%)로 계산하므로 score를 반환하지 마세요. 한국어 JSON 객체만 반환하세요: {"type":"사실적 질문|개념적 질문|논쟁적 질문","coreIdeaAlignment":0,"essentialQuestionAlignment":0,"curriculumAlignment":0,"inquiryProgression":0,"feedback":"핵심 아이디어·핵심 질문과의 연결, 현재 탐구 단계, 다음 단계 제안","background":"입력한 교육과정과 검색 자료에 근거한 배경 지식"}',
      { searchFiles: true },
    )
    const result = JSON.parse(text.trim())
    if (!['사실적 질문', '개념적 질문', '논쟁적 질문'].includes(result.type)) throw new Error('AI 응답의 질문 유형이 올바르지 않습니다.')
    const rubricKeys = ['coreIdeaAlignment', 'essentialQuestionAlignment', 'curriculumAlignment', 'inquiryProgression']
    const rubric = Object.fromEntries(rubricKeys.map((key) => [key, Number(result[key])]))
    if (rubricKeys.some((key) => !Number.isFinite(rubric[key]))) throw new Error('AI 응답에 점수 세부 항목이 없습니다.')
    for (const key of rubricKeys) rubric[key] = Math.max(0, Math.min(100, Math.round(rubric[key])))
    result.scoreBreakdown = rubric
    result.score = Math.round(rubric.coreIdeaAlignment * 0.35 + rubric.essentialQuestionAlignment * 0.35 + rubric.curriculumAlignment * 0.2 + rubric.inquiryProgression * 0.1)
    for (const key of rubricKeys) delete result[key]
    return send(res, 200, result)
  } catch (error) {
    console.error('Question analysis failed:', error.message)
    return send(res, 502, { error: 'AI 응답을 분석하지 못했습니다. 잠시 후 다시 시도해 주세요.' })
  }
})

server.listen(port, '127.0.0.1', () => console.log('AI API server listening on http://127.0.0.1:' + port))

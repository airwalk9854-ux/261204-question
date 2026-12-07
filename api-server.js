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
        '당신은 개념 기반 탐구 학습과 2022 개정 교육과정에 익숙한 교육과정 설계 조력자입니다. 핵심 개념, 핵심 아이디어, 핵심 질문이 성취기준과 정합적인지 평가하고 학생이 개념 간 관계를 탐구하게 하세요. 한국어 JSON 객체만 반환하세요: {"feedback":"검토 및 개선 제안","idea":"핵심 아이디어 초안","essential":"핵심 질문 초안"}. ' + (mode === 'generate' ? '핵심 아이디어와 핵심 질문의 구체적인 초안을 각각 생성하세요.' : '기존 내용을 검토하고 핵심 아이디어와 질문의 보완 초안을 제시하세요.') + ' 핵심 질문은 교사가 조정할 수 있는 초안으로 작성하세요.',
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
      '당신은 중학생의 개념 기반 탐구 질문을 돕는 교사입니다. 반드시 입력된 과목, 단원, 성취기준, 핵심 개념, 핵심 아이디어, 핵심 질문을 분석 기준으로 삼으세요. 질문의 단원 관련성과 성취기준 정합성을 평가하고, 단원 내용과 관계없는 일반적인 질문 조언은 하지 마세요. 단원과 성취기준이 비어 있으면 비어 있다고 판단하고 특정 교육과정과 연결된 것처럼 꾸며내지 마세요. 한국어로 답하고 학생 대신 질문을 완성하지 말고, 현재 질문에서 수업 목표에 맞게 발전시킬 방향을 구체적으로 제안하세요. 질문 유형을 사실적 질문, 개념적 질문, 논쟁적 질문 중 하나로 분류하세요. 깊이 점수는 개념적 깊이뿐 아니라 해당 단원 및 성취기준과의 정합성도 반영해 1부터 100까지 정수로 평가하세요. 배경지식에는 확실하지 않은 내용을 단정하지 말고 입력된 교육과정 맥락과 검색된 참고 자료만 근거로 삼으세요. 다음 JSON 객체만 반환하세요: {"type":"사실적 질문|개념적 질문|논쟁적 질문","score":1,"feedback":"단원·성취기준 정합성과 질문 발전 방향을 포함한 구체적인 제안","background":"입력한 교육과정과 검색 자료에 근거한 배경 지식"}',
      { searchFiles: true },
    )
    const result = JSON.parse(text.trim())
    if (!['사실적 질문', '개념적 질문', '논쟁적 질문'].includes(result.type)) throw new Error('AI 응답의 질문 유형이 올바르지 않습니다.')
    result.score = Math.max(1, Math.min(100, Math.round(Number(result.score) || 1)))
    return send(res, 200, result)
  } catch (error) {
    console.error('Question analysis failed:', error.message)
    return send(res, 502, { error: 'AI 응답을 분석하지 못했습니다. 잠시 후 다시 시도해 주세요.' })
  }
})

server.listen(port, '127.0.0.1', () => console.log('AI API server listening on http://127.0.0.1:' + port))

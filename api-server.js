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
const scoringGuidelines = [
  '다음 네 항목을 서로 구분해 각각 0~100의 정수로 평가하세요.',
  '핵심 아이디어와의 연결(35%): 질문이 단원의 여러 사실을 넘어 학습으로 이해할 일반적인 생각·관계·원리를 얼마나 직접 다루는지 평가합니다.',
  '핵심 질문에 대한 기여(35%): 질문이 수업의 가장 중요한 궁금증을 푸는 데 얼마나 도움이 되는지 평가합니다. 사실 확인 질문이라도 핵심 질문에 답하기 위해 필요한 사실을 확인하는 출발점이면 낮게 깎지 마세요.',
  '성취기준·핵심 개념과의 정합성(20%): 입력된 과목, 단원, 성취기준, 핵심 개념과 실제로 맞닿는 정도를 평가합니다. 입력되지 않은 교육과정 내용을 상상해 채점하지 마세요.',
  '탐구 단계의 적절성(10%): 질문이 현재 단계에서 사실 확인, 사실을 연결한 개념적 추론, 근거를 비교하는 논쟁적 탐구 중 어느 단계에 적절한지 평가합니다. 모든 질문이 논쟁적일 필요는 없으며 학습 순서상 필요한 사실 질문과 개념 질문은 적절한 단계로 인정합니다.',
  '점수 구간은 0~20 거의 연결되지 않음, 21~40 연결이 약함, 41~60 일부 연결되나 핵심이 불분명함, 61~80 연결이 분명함, 81~100 핵심을 직접적이고 깊이 있게 탐구함으로 일관되게 적용하세요.',
  '응답에는 네 항목 점수와 가중치를 별도로 설명하지 말고, JSON의 네 점수 필드에 숫자만 넣으세요. assessment와 feedback의 평가 내용은 종합점수와 모순되지 않게 쓰세요.',
].join('\n')
const analysisDepthGuidelines = [
  '웹 검색은 사용하지 않되, 모델이 이미 알고 있는 신뢰도 높은 배경지식을 적극 활용하세요. 교육과정 입력과 등록된 수업 자료는 설명의 초점을 맞추고 내용을 보충하는 데 사용하며, 그것만으로 답변을 제한하지 마세요.',
  '학생 질문에 구체적인 사실이나 사례가 부족하면 먼저 File Search로 검색된 등록 수업 자료에서 관련 사실을 찾아 assessment와 feedback의 근거로 활용하세요. 자료의 구체적인 인물·사건·개념·사례를 언급하고, 그 사실이 질문 및 핵심 개념·핵심 아이디어와 어떻게 연결되는지 설명하세요. 검색 자료에 관련 내용이 없을 때는 모델의 배경지식을 활용하되 자료에 있는 사실인 것처럼 표현하지 마세요.',
  'assessment는 학생 질문에 실제로 담긴 구체적 사실이나 관점을 1~3개 짚으며 시작하세요. 질문에 구체적 사실이 없다면 학생이 이미 알고 있다고 칭찬하지 말고, 자료에서 찾은 관련 사실을 별도로 제시해 질문과 연결할 수 있는 점을 평가하세요. 논리 연결·구체성·탐구 단계 중 보완할 점도 하나 이상 구체적으로 말하세요.',
  'feedback은 assessment를 되풀이하지 말고, 학생이 짚은 사실 또는 등록 자료에서 찾은 사실을 핵심 개념에서 핵심 아이디어로 이어지는 생각의 흐름으로 풀어 주세요. 먼저 시도의 가치를 인정하고, 그 연결이 단원의 큰 이해에 왜 중요한지 쉽게 설명한 뒤, 다음에 살펴볼 세력·사건·원인과 결과·관점·원리 등 구체적 탐구 방향을 제안하세요. 학생이 답을 직접 찾도록 질문이나 비교 관점을 제시하고 완성된 답을 대신 쓰지 마세요.',
  '두 문장 모두 실제 입력된 과목·단원·성취기준·핵심 개념·핵심 아이디어·핵심 질문을 우선 반영하세요. 입력이 있으면 그 핵심 개념의 표현을 정확히 활용하고, 교사용 전문 용어는 중학생이 이해할 쉬운 말로 풀어 주세요. 두루뭉술한 칭찬(예: 잘했어요, 좋은 질문이에요)만 쓰지 마세요.',
  'background에는 단원과 직접 연결되는 구체적인 사실 4~6가지를 충분한 문장으로 설명하세요. 역사라면 주요 인물·집단, 시기·사건, 당시 제도나 상황, 변화의 원인과 결과를 연결하세요. 다른 교과라면 관련 원리·과정·핵심 용어와 구체적인 사례를 연결하세요.',
  'feedback은 학생 질문의 어느 부분이 수업 내용과 연결되는지 짚고, 다음에 확인하거나 비교·추론할 구체적인 내용까지 안내하세요. suggestions의 focus도 막연한 표현 대신 인물·사건·원리·사례 등 실제로 살펴볼 대상을 제시하세요.',
  '일반적인 칭찬이나 단원 소개만 반복하지 말고 질문을 이해하는 데 도움이 되는 사실과 맥락을 설명하세요. 사실을 지어내지 말고 세부 내용이 불확실하면 그 부분만 불확실하다고 밝혀, 나머지 알려진 내용은 충실히 설명하세요.',
].join('\n')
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

async function respond(input, instructions, { searchFiles = false, scoreAnalysis = false, maxOutputTokens = 1000 } = {}) {
  let analysisInstructions = scoreAnalysis
    ? instructions
      .replace(/반드시 web_search[\s\S]*?sources로 표시됩니다\./, '웹 검색을 하지 마세요. 모델이 이미 알고 있는 신뢰도 높은 지식과 입력된 교육과정 정보, 등록된 수업 자료를 활용해 관련 사실과 배경을 충분히 설명하세요. 세부 내용이 불확실할 때만 그 부분을 밝혀 주세요.')
      .replace('웹에서 찾은 관련 사실과 배경', '교육과정 및 등록 수업 자료를 바탕으로 한 관련 사실과 배경')
    : instructions
  if (scoreAnalysis) analysisInstructions += '\n\n구성 제안 문체: suggestions의 question 값은 완성된 질문 문장이 아니라, 질문을 어떤 방향과 내용으로 발전시킬지 설명하는 서술형 제안으로 작성하세요. 의문문이나 물음표를 쓰지 말고, 포함할 구체적 사실·사례·개념의 관계와 학생이 이어서 생각할 탐구 방향을 안내하세요.'
  const body = {
    model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
    input,
    instructions: scoreAnalysis ? analysisInstructions + '\n\n분석 내용 지침:\n' + analysisDepthGuidelines + '\n\n채점 기준:\n' + scoringGuidelines : instructions,
    max_output_tokens: maxOutputTokens,
  }
  const tools = []
  if (searchFiles && state.vectorStoreId) {
    tools.push({ type: 'file_search', vector_store_ids: [state.vectorStoreId], max_num_results: 5 })
    body.include = ['file_search_call.results']
  }
  if (tools.length) body.tools = tools
  const result = await openai('/responses', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  })
  const outputText = (result.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('\n')
  return outputText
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
        if (size > 35 * 1024 * 1024) return send(res, 413, { error: '파일은 35MB 이하로 등록해 주세요.' })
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
      return send(res, 200, {
        examples: {
          factual: String(examples.factual || ''),
          conceptual: String(examples.conceptual || ''),
          debatable: String(examples.debatable || ''),
        }
      })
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
      '당신은 중학생에게 질문 피드백을 주는 친절한 교사입니다. 분석 시 입력된 수업 목표와 내용, 점수 기준을 따르되 학생용 문장에서는 성취기준·핵심 개념·핵심 아이디어·핵심 질문 같은 교사용 용어를 쉬운 말로 풀어 쓰세요. assessment에는 질문의 좋은 점과 보완할 점을 평가하고, feedback에는 무엇을 더 살펴보고 어떻게 생각을 발전시킬지 구체적으로 안내하세요. background에는 입력된 과목·단원·성취기준·주요 개념·수업 목표와 직접 연결되는 사실과 배경을 작성하세요. 반드시 web_search로 검색한 공신력 있는 출처를 근거로 삼으세요. 검색은 정부·공공기관(go.kr, gov), 대학·연구기관(ac.kr), 국제기구, 박물관·공공 기록관, 공신력 있는 백과사전 등 신뢰도 높은 출처를 우선하고 위키·개인 블로그·커뮤니티 글은 근거로 쓰지 마세요. 사실은 검색된 출처가 뒷받침하는 범위에서만 쓰고 관련 출처 링크는 응답의 sources로 표시됩니다. 교육과정 및 검색자료와 연결되지 않는 일반 설명을 채워 넣지 말고, 근거가 부족하면 확인이 필요하다고 밝히세요. 역사에서는 시대와 사건의 순서, 인물·집단의 역할, 제도 변화와 결과를, 다른 과목에서는 입력된 교과에 맞는 원리·사례·자료를 설명하세요. 구성 제안은 정확히 2개만 제시하세요. 첫 번째는 type을 개념적 질문으로 하여 사실적 질문이나 아직 기초적인 개념적 질문을 수업의 구체적인 사실·사례와 핵심 개념의 관계를 연결하는 심화 질문으로 발전시키세요. 두 번째는 type을 논쟁적 질문으로 하여 주제에 실제로 서로 다른 근거와 관점이 있을 때 토론 가능한 질문으로 발전시키세요. 찬반을 억지로 만들지 말고, 토론이 부적절하면 무엇이 더 확인되어야 논쟁적 질문이 될 수 있는지 밝히세요. 질문이 사실 확인에 머물거나 기초적인 개념 질문이면, 먼저 구체적인 사실을 연결해 더 깊이 추론하는 개념적 질문으로 발전시키는 구상을 제안하세요. 주제에 실제로 서로 다른 근거와 관점이 있어 토론할 수 있다면 논쟁적 질문으로 발전하는 구상도 제안하되 억지로 찬반을 만들지 마세요. 이미 충분히 깊은 질문이면 다음 단계로 확장하거나 관점·근거를 비교하게 하세요. 각 구상에는 focus(살펴볼 구체적 사실이나 관점), connection(수업에서 배울 큰 생각과의 연결), question(학생이 스스로 발전시킬 생각거리 질문)을 넣고 완성 답안을 대신 써 주지 마세요. 질문 유형과 점수는 기존 네 기준으로 평가하고, 학생에게 세부 점수·가중치는 보이지 않게 하세요. 출력은 다음 키를 갖는 한국어 JSON 객체만 반환하세요: {"type":"사실적 질문|개념적 질문|논쟁적 질문","coreIdeaAlignment":0,"essentialQuestionAlignment":0,"curriculumAlignment":0,"inquiryProgression":0,"assessment":"쉬운 말로 쓴 질문 평가","feedback":"구체적인 탐구 안내","background":"웹에서 찾은 관련 사실과 배경","suggestions":[{"focus":"살펴볼 구체적 내용","connection":"배울 큰 생각과의 연결","question":"질문 발전을 위한 생각거리"}]}',
      { searchFiles: true, scoreAnalysis: true, maxOutputTokens: 2400 },
    )
    const result = parseModelJson(response)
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
    result.rubric = rubric
    delete result.scoreBreakdown
    for (const key of rubricKeys) delete result[key]
    for (const key of ['assessment', 'feedback', 'background']) result[key] = typeof result[key] === 'string' ? result[key] : ''
    result.suggestions = Array.isArray(result.suggestions)
      ? result.suggestions.slice(0, 2).filter(item => item && typeof item === 'object').map((item, index) => ({
        type: ['개념적 질문', '논쟁적 질문'].includes(item.type) ? item.type : index === 0 ? '개념적 질문' : '논쟁적 질문',
        focus: String(item.focus || ''),
        connection: String(item.connection || ''),
        question: String(item.question || ''),
      }))
      : []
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

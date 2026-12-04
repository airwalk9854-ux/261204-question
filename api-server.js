import http from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
try {
  const env = readFileSync(root + '.env', 'utf8')
  for (const line of env.split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
  }
} catch {}

const port = Number(process.env.API_PORT || 8787)
const send = (res, status, data) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(data))
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url === '/api/health') {
    return send(res, 200, { ok: true, configured: Boolean(process.env.OPENAI_API_KEY) })
  }
  if (req.method !== 'POST' || req.url !== '/api/analyze') return send(res, 404, { error: '요청 경로를 찾을 수 없습니다.' })
  if (!process.env.OPENAI_API_KEY) return send(res, 503, { error: '서버에 OPENAI_API_KEY를 설정해 주세요.' })

  try {
    let body = ''
    for await (const chunk of req) {
      body += chunk
      if (body.length > 40_000) return send(res, 413, { error: '요청 내용이 너무 깁니다.' })
    }
    const { question, curriculum = {}, referenceText = '' } = JSON.parse(body || '{}')
    if (typeof question !== 'string' || !question.trim()) return send(res, 400, { error: '탐구 질문을 입력해 주세요.' })

    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + process.env.OPENAI_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
        instructions: '당신은 중학생의 개념 기반 탐구 질문을 돕는 교사입니다. 한국어로 답하고, 학생 대신 질문을 완성하거나 새 질문을 써주지 말고 발전 방향을 제안하세요. 질문 유형을 사실적 질문, 개념적 질문, 논쟁적 질문 중 하나로 분류하세요. 학술적 깊이 점수는 1부터 100까지 정수로 평가하세요. 배경지식에는 확실하지 않은 내용을 단정하지 말고 입력된 수업 맥락과 참고 자료를 우선 반영하세요. 다음 JSON 객체만 반환하세요: {"type":"사실적 질문|개념적 질문|논쟁적 질문","score":1,"feedback":"질문을 발전시키는 구체적인 제안","background":"관련 사실 및 배경 지식"}',
        input: '학생 질문:\n' + question.trim() + '\n\n수업 맥락:\n성취기준: ' + (curriculum.achievement || '미입력') + '\n핵심 개념: ' + (curriculum.concept || '미입력') + '\n핵심 아이디어: ' + (curriculum.idea || '미입력') + '\n핵심 질문: ' + (curriculum.essential || '미입력') + '\n\n참고 자료 발췌:\n' + (String(referenceText).slice(0, 12000) || '없음'),
        max_output_tokens: 700,
      }),
    })
    const payload = await response.json()
    if (!response.ok) {
      const message = payload.error?.message || 'OpenAI API 요청에 실패했습니다.'
      return send(res, response.status, { error: message })
    }
    const text = (payload.output || []).flatMap(item => item.content || []).filter(item => item.type === 'output_text').map(item => item.text).join('\n')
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

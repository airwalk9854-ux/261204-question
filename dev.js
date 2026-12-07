import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
const apiServer = fileURLToPath(new URL('./api-server.js', import.meta.url))
const viteCli = fileURLToPath(new URL('./node_modules/vite/bin/vite.js', import.meta.url))
const viteArgs = process.argv.slice(2)
const apiAlreadyRunning = await fetch('http://127.0.0.1:8787/api/health', {
  signal: AbortSignal.timeout(1000),
}).then((response) => response.ok).catch(() => false)
const children = []
if (!apiAlreadyRunning) {
  children.push(spawn(process.execPath, [apiServer], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  }))
} else {
  console.log('API 서버가 이미 실행 중입니다. 기존 서버를 사용합니다.')
}
children.push(spawn(process.execPath, [viteCli, ...viteArgs], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
}))

let stopping = false
function stop(code = 0) {
  if (stopping) return
  stopping = true
  for (const child of children) {
    if (child.exitCode === null && !child.killed) child.kill('SIGTERM')
  }
  process.exitCode = code
}

for (const child of children) {
  child.on('error', (error) => {
    console.error('개발 서버를 시작하지 못했습니다:', error.message)
    stop(1)
  })
  child.on('exit', (code, signal) => {
    if (!stopping) {
      if (signal) console.log(`개발 서버가 ${signal} 신호로 종료되었습니다.`)
      stop(code ?? 1)
    }
  })
}

process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))

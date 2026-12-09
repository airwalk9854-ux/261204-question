import { defineConfig } from 'vite'
import { copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
function inlineDemoAssets() {
  return {
    name: 'inline-demo-assets',
    apply: 'build',
    closeBundle() {
      const htmlPath = resolve('dist-demo/index.html')
      let html = readFileSync(htmlPath, 'utf8')
      html = html.replace(/\s*<link rel="icon"[^>]*>/gi, '')
      html = html.replace('<body>', '<body class="standalone-demo">')
      html = html.replace(/<script\b[^>]*src="([^"]+)"[^>]*><\/script>/gi, (_tag, src) => {
        const fileName = resolve('dist-demo', src.replace(/^\.\//, '').replace(/^\//, ''))
        const js = readFileSync(fileName, 'utf8')
        return `<script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script>`
      })
      html = html.replace(/<link\b[^>]*href="([^"]+\.css)"[^>]*>/gi, (_tag, href) => {
        const fileName = resolve('dist-demo', href.replace(/^\.\//, '').replace(/^\//, ''))
        const css = readFileSync(fileName, 'utf8').replace(/@import\s+url\([^;]+;?/gi, '')
        return `<style>${css.replace(/<\/style/gi, '<\\/style')}\n.standalone-demo #googleLogin,.standalone-demo .secure-note{display:none!important}\n</style>`
      })
      writeFileSync(htmlPath, html)
      copyFileSync(htmlPath, resolve('demo.html'))
      rmSync(resolve('dist-demo'), { recursive: true, force: true })
    },
  }
}

export default defineConfig({
  configFile: false,
  // The standalone demo must never embed credentials from the local .env file.
  envDir: false,
  base: './',
  plugins: [inlineDemoAssets()],
  server: { proxy: { '/api': 'http://127.0.0.1:8787' } },
  devtools: false,
  build: {
    outDir: 'dist-demo',
    emptyOutDir: true,
    cssCodeSplit: false,
    rolldownOptions: {
      output: { codeSplitting: false },
    },
  },
})

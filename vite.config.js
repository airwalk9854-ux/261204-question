import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  server: {
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
  // This project doesn't use the Vite DevTools UI; keep its auth prompt out of the app.
  devtools: false,
})

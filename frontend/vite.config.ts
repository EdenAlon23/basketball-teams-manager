import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// base './' so the static build works from any path (Vercel root or a sub-folder).
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  // Local development: the .NET API runs on :5250; in production Vercel rewrites /api to the API host.
  server: { proxy: { '/api': 'http://localhost:5250' } },
  preview: { proxy: { '/api': 'http://localhost:5250' } },
})

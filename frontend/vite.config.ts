import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// base './' so the static build works from any path (Vercel root or a sub-folder).
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
})

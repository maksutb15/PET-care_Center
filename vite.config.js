import { defineConfig } from 'vite'
import tailwindcss from '@tailwindcss/vite'

const apiTarget = process.env.PETCARE_API_TARGET || 'http://127.0.0.1:8000'
export default defineConfig({
  plugins: [tailwindcss()],
  server: {
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/backend/**',
        '**/.venv/**', '**/.npm-cache/**', '**/*.sqlite3*'],
    },
    proxy: { '/api': apiTarget, '/ws': { target: apiTarget, ws: true } },
  },
})

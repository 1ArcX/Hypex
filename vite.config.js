import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'url'
import { dirname, resolve } from 'path'
import fs from 'fs'

const __filename = fileURLToPath(import.meta.url)
const __dir = dirname(__filename)
const buildTime = Date.now()

// Schrijf public/version.json bij elke build zodat de app de deploy-tijd kan ophalen
function versionPlugin() {
  return {
    name: 'version-json',
    buildStart() {
      const out = resolve(__dir, 'public/version.json')
      fs.writeFileSync(out, JSON.stringify({ t: buildTime }))
    }
  }
}

// Alleen lokaal (npm run dev): feedback van de trading-coach op de grafiek → scratch/coach-feedback.jsonl
function coachFeedbackPlugin() {
  const file = resolve(__dir, 'scratch/coach-feedback.jsonl')
  const readAll = () => { try { return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) } catch { return [] } }
  return {
    name: 'coach-feedback',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__coach/feedback', (req, res) => {
        res.setHeader('Content-Type', 'application/json')
        if (req.method === 'GET') { res.end(JSON.stringify(readAll())); return }
        if (req.method !== 'POST') { res.statusCode = 405; res.end('{}'); return }
        let body = ''
        req.on('data', c => { body += c; if (body.length > 200000) req.destroy() })
        req.on('end', () => {
          try {
            const item = JSON.parse(body)
            const row = { id: Date.now().toString(36), at: new Date().toISOString(), status: 'nieuw', ...item }
            fs.mkdirSync(dirname(file), { recursive: true })
            fs.appendFileSync(file, JSON.stringify(row) + '\n')
            res.end(JSON.stringify(row))
          } catch (e) { res.statusCode = 400; res.end(JSON.stringify({ error: e.message })) }
        })
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), versionPlugin(), coachFeedbackPlugin()],
  define: {
    __BUILD_TIME__: buildTime,
  },
  server: {
    port: parseInt(process.env.PORT) || 3000,
  },
})

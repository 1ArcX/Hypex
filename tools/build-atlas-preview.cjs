// Build an isolated Netlify draft with just the OAuth UI and the Atlas endpoint.
const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const scratch = path.join(root, 'scratch')
fs.mkdirSync(scratch, { recursive: true })
const out = fs.mkdtempSync(path.join(scratch, 'atlas-full-'))
function write(file, content) {
  const dest = path.join(out, file)
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.writeFileSync(dest, content)
}
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
for (const file of ['package.json', 'tailwind.config.js', 'postcss.config.js', 'vite.config.js',
  'src/index.css', 'src/publicConfig.js', 'src/supabaseClient.js', 'src/components/AtlasConnect.jsx',
  'src/components/AuthPage.jsx', 'public/icon.png', 'public/logo.png', 'public/hypex.svg']) {
  write(file, fs.readFileSync(path.join(root, file)))
}
for (const folder of ['atlas-dot', 'geld-mcp', 'bank']) {
  const dir = 'netlify/functions/' + folder
  for (const file of fs.readdirSync(path.join(root, dir)).filter(f => f.endsWith('.js'))) {
    write('lib/' + folder + '/' + file, read(dir + '/' + file))
  }
}
write('functions/atlas-dot.js', "exports.handler = require('../lib/atlas-dot/server').handler\n")
const toml = read('netlify.toml')
const start = toml.indexOf('[[headers]]', toml.indexOf('from = "/api/tv-pair"'))
const stop = toml.indexOf('# Hypex-connector')
if (start < 0 || stop < start || !toml.slice(start, stop).includes('/mcp/atlas')) throw new Error('Controleer de Netlify-routes.')
// 26 s: een avondbriefing synchroniseert eerst de bank (max. 6 s); de standaard van 10 s is dan te krap
write('netlify.toml', '[build]\n  publish = "dist"\n[functions]\n  directory = "functions"\n  node_bundler = "esbuild"\n[functions."atlas-dot"]\n  timeout = 26\n' +
  toml.slice(start, stop) + toml.slice(toml.lastIndexOf('[[redirects]]')))
write('index.html', '<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Atlas · Hypex</title></head><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>')
write('src/main.jsx', `import React, { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import AuthPage from './components/AuthPage'
import AtlasConnect from './components/AtlasConnect'
import { supabase } from './supabaseClient'
import './index.css'
function Preview() {
  const [session, setSession] = useState()
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  if (session === undefined) return null
  return session ? <AtlasConnect session={session}/> : <AuthPage/>
}
createRoot(document.getElementById('root')).render(<Preview/>)`)
execFileSync(process.execPath, [path.join(root, 'node_modules/vite/bin/vite.js'), 'build'], { cwd: out, stdio: 'inherit' })
console.log(path.relative(root, out))

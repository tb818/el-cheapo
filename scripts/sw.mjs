// After the build, tell the service worker which files to keep for offline use.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'

const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name !== 'sw.js' && !f.name.endsWith('.woff'))
  .map((f) => `${f.parentPath}/${f.name}`.replaceAll('\\', '/'))
const hash = createHash('sha256')
for (const f of files.sort()) hash.update(f).update(readFileSync(f))
const urls = files.map((f) => f.replace(/^dist/, '')).filter((f) => f !== '/index.html')
const sw = readFileSync('dist/sw.js', 'utf8')
  .replace('__VERSION__', hash.digest('hex').slice(0, 12))
  .replace('["__FILES__"]', JSON.stringify(['/', ...urls]))
writeFileSync('dist/sw.js', sw)
console.log(`Service worker keeps ${urls.length + 1} files`)

// Runs the built app and its API on this machine, with trips stored as files in .data.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'

process.env.DATA_DIR ??= '.data'
const api: Record<string, Record<string, (r: Request) => Response | Promise<Response>>> = {
  '/api/trip': await import('../api/trip.js') as any,
  '/api/rates': await import('../api/rates.js') as any,
  '/api/manifest': await import('../api/manifest.js') as any,
}
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
}
const headers = Object.fromEntries(JSON.parse(await readFile('vercel.json', 'utf8')).headers[0].headers.map((h: any) => [h.key, h.value]))
const port = Number(process.env.PORT ?? 3000)
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`)
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v as string)
  const handler = api[url.pathname]?.[req.method ?? 'GET']
  if (handler) {
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c)
    const reply = await handler(new Request(url, { method: req.method, body: chunks.length ? Buffer.concat(chunks) : undefined }))
    res.writeHead(reply.status, Object.fromEntries(reply.headers))
    return res.end(Buffer.from(await reply.arrayBuffer()))
  }
  const path = join('dist', normalize(url.pathname))
  const body = await readFile(path).catch(() => null)
  if (body) return res.writeHead(200, { 'Content-Type': types[extname(path)] ?? 'application/octet-stream' }).end(body)
  res.writeHead(200, { 'Content-Type': types['.html'] }).end(await readFile('dist/index.html'))
}).listen(port, () => console.log(`El Cheapo is on http://localhost:${port}`))

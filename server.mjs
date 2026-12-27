// One room, one authoritative simulation. Nothing is persisted past the match.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { attachRooms } from './rooms.mjs'
export async function createArena() {
  const html = await readFile(new URL('./dist/index.html', import.meta.url))
  const server = createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (req.url === '/arena-status') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end('{"skybreak":1}')
      return
    }
    if (!['/', '/index.html'].includes(req.url?.split('?')[0])) {
      res.writeHead(404)
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' })
    res.end(html)
  })
  return attachRooms(server)
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await createArena(),
    port = Number(process.env.PORT) || 8080
  server.listen(port, '0.0.0.0', () => console.log('Skybreak ready at http://localhost:' + port))
}

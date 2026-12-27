import { createServer } from 'node:http'
import { attachRooms } from '../rooms.mjs'

const server = createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify({ game: 'Skybreak', protocol: 'websocket', capacity: 4 }))
})
export default attachRooms(server, { hosted: true })

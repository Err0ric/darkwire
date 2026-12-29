import http from "node:http"
const kept = new Map()
http.createServer(async (req, res) => {
  const now = Date.now()
  let hit = kept.get(req.url)
  if (!hit || now - hit.at > 45_000) {
    hit = { at: now, answer: fetch("https://api.darkwire.tech" + req.url).then(async (r) => ({ status: r.status, body: await r.text() })) }
    kept.set(req.url, hit)
  }
  const { status, body } = await hit.answer.catch((e) => ({ status: 502, body: String(e) }))
  if (status !== 200) { kept.delete(req.url); console.log(status, req.url) }
  res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" }).end(body)
}).listen(8000)

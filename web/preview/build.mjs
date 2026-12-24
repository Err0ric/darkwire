// Turns the saved copy (snap.mjs) into one HTML file.
import { readFileSync, writeFileSync } from "node:fs"
import { stripTypeScriptTypes } from "node:module"

// The vendors' marks go in the file.
const icon = (path) => `data:image/svg+xml;base64,${readFileSync(`public${path}`).toString("base64")}`
const snap = JSON.parse(readFileSync("snap.json", "utf8"), (_, v) => (typeof v === "string" ? v.replace(/\/vendors\/[\w-]+\.svg/g, icon) : v))
const rows = {}
const states = {}
for (const [key, s] of Object.entries(snap.states)) {
  states[key] = { ...s, feed: s.feed.replace(/<article id="(row-\d+)"[\s\S]*?<\/article>/g, (html, id) => ((rows[id] ??= html), `<!--${id}-->`)) }
}
const css = snap.css
// The CSS module's names in this build ("_2GOJba_line").
const hash = /class="([\w-]+_)svg pointer-events-none/.exec(snap.html.body)[1]
const classes = Object.fromEntries(["svg", "base", "line", "hot", "lead"].map((n) => [n, hash + n]))
console.log("classes", JSON.stringify(classes), "rows", Object.keys(rows).length)
const { now, open, items, vendors, byCve } = snap
const data = JSON.stringify({ now, rows, states, open, items, vendors, byCve, classes }).replace(/</g, "\\u003c")
const board = stripTypeScriptTypes(readFileSync("lib/board.ts", "utf8")).replace(/^export /gm, "")
const attrs = snap.html.attrs.filter(([k]) => !/^data-(wire|idle|unseen)/.test(k)).map(([k, v]) => ` ${k}="${v.replace(/"/g, "&quot;")}"`).join("")
const body = snap.html.body.replace(/<\/body>$/, "")
writeFileSync("preview.html", `<!DOCTYPE html>
<html${attrs}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Darkwire feed</title>
<style>
${css}
</style>
</head>
${body}
<script type="application/json" id="data">${data}</script>
<script type="module">
${board}
${readFileSync("preview/page.js", "utf8")}
</script>
</body>
</html>
`)

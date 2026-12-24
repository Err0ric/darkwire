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
const at = new Date(now).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
const body = snap.html.body.replace(/<\/body>$/, "")
writeFileSync("preview.html", `<!DOCTYPE html>
<html${attrs}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Darkwire feed preview</title>
<meta name="claude:search" content="A saved copy of the Darkwire security news feed with a slimmer strip on top. Switch the line under the 24-hour pulse on or off, filter by vendor or severity, and open stories. Dark, dense news board.">
<style>
${css}
html[data-no-line] #base { display: none; }
#bar { position: fixed; z-index: 60; left: 50%; bottom: 16px; translate: -50% 0; display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 6px 14px; width: max-content; max-width: calc(100vw - 24px); padding: 8px 14px; border: 1px solid #555; border-radius: 10px; background: #fff; color: #111; font: 500 13px/1.4 system-ui, sans-serif; box-shadow: 0 8px 30px #000a; }
#bar[hidden] { display: none; }
#bar button { min-height: 34px; padding: 0 12px; border-radius: 7px; border: 1px solid #bbb; background: #fff; color: #111; cursor: pointer; font: inherit; }
#bar button[aria-pressed="true"] { background: #111; border-color: #111; color: #fff; }
#bar button:focus-visible { outline: 2px solid #06f; outline-offset: 2px; }
#bar .set { display: flex; gap: 6px; }
#note { color: #555; }
@media (hover: none) { .key { display: none; } }
</style>
</head>
${body}
<div id="bar" role="region" aria-label="Preview controls">
<span>Line under the pulse</span>
<span class="set"><button type="button" id="line-on" data-line="on" aria-pressed="true">Faint line</button><button type="button" id="line-off" data-line="off" aria-pressed="false">No line</button></span>
<span id="note">Saved copy from ${at}. <span class="key">Press H to hide this bar.</span></span>
</div>
<script type="application/json" id="data">${data}</script>
<script type="module">
${board}
${readFileSync("preview/page.js", "utf8")}
</script>
</body>
</html>
`)

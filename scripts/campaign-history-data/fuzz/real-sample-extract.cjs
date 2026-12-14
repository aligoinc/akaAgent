// node extract.cjs <mcp-result-file> <out.json>: pulls the JSON object out of an MCP execute_sql result
const fs = require('fs')
let t = fs.readFileSync(process.argv[2], 'utf8')
try { const o = JSON.parse(t); if (o && typeof o.result === 'string') t = o.result } catch {}
const a = t.indexOf('[{'), b = t.lastIndexOf('}]')
let arr = JSON.parse(t.slice(a, b + 2))
let o = arr[0]; const k = Object.keys(o)[0]; if (k === 'json_build_object' || k === 'json_agg') o = o[k]
fs.writeFileSync(process.argv[3], JSON.stringify(o))
console.log(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.length : typeof v])))

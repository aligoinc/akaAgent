// Thay startCluster của pg-fixture bằng PGlite (Postgres 17 chạy trong Node bằng WASM): dùng khi máy không có Postgres
// hoặc sandbox chặn initdb / mở cổng. Nạp trước bài kiểm bằng `node -r ./scripts/fixtures/pglite/cluster.cjs <bài kiểm>`.
// Đặt CHAT_REPO trỏ tới checkout akaAgentChatApi có node_modules (pg + @electric-sql/pglite).
// Kết nối giả lập đủ phần pg.Client mà các bài kiểm dùng: query(text) nhiều câu, query(text, params), end().
// int8 / numeric trả về chuỗi như pg; mỗi kết nối là một cụm riêng (không chia sẻ dữ liệu giữa hai lần connect).
'use strict'
const path = require('node:path')
const fixture = require('../campaign-outcome-engine/pg-fixture.cjs')

const chatRepo = process.env.CHAT_REPO || path.resolve(fixture.ROOT, '../akaAgentChatApi')
const { PGlite } = require(require.resolve('@electric-sql/pglite', { paths: [chatRepo] }))

const asText = value => value
async function open() {
  const pg = new PGlite({ parsers: { 20: asText, 1700: asText } })
  await pg.waitReady
  const query = async (text, params) => {
    if (params && params.length) {
      const result = await pg.query(text, params)
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length, fields: result.fields }
    }
    const results = await pg.exec(text)
    const last = results[results.length - 1] || { rows: [], fields: [] }
    return { rows: last.rows, rowCount: last.affectedRows ?? last.rows.length, fields: last.fields }
  }
  return { query, end: () => pg.close(), pglite: pg }
}

fixture.startCluster = function startCluster({ timeoutMs = 600000 } = {}) {
  const watchdog = setTimeout(() => { console.error(`TIMEOUT: bài kiểm treo quá ${timeoutMs / 1000} giây`); process.exit(2) }, timeoutMs)
  watchdog.unref()
  return { temp: null, connect: open, stop: () => {} }
}
module.exports = { open }

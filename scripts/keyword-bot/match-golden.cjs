#!/usr/bin/env node
// 200 ca so khớp chuẩn của bot từ khoá Chat Web chạy trên src/shared/keywordBotMatch.ts.
// Chạy: node scripts/keyword-bot/match-golden.cjs
'use strict'
const path = require('node:path')
const assert = require('node:assert/strict')
const ROOT = path.resolve(__dirname, '../..')
const esbuild = require('esbuild')
const load = file => {
  const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, file)], bundle: true, format: 'cjs', platform: 'node', write: false, target: 'es2020' })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports, require)
  return m.exports
}
const { evaluateKeywordRule, firstMatchingKeywordRule, parseStoredKeywordConditions, cleanKeywordReply } = load('src/shared/keywordBotMatch.ts')
const cases = JSON.parse(require('node:fs').readFileSync(path.join(__dirname, 'chatbotKeyword.golden.json'), 'utf8'))
const list = Array.isArray(cases) ? cases : cases.cases
let bad = 0
list.forEach((c, i) => {
  const r = evaluateKeywordRule(c.rule, c.text)
  try { assert.equal(r.matched, c.matched); assert.deepEqual(r.matchedKeywords, c.matchedKeywords) } catch (e) { bad += 1; console.log('FAIL ca', i, JSON.stringify(c.text), e.message.split('\n')[0]) }
})
const C = extra => ({ field: 'message', operator: 'contains', quantifier: 'any', keywords: ['a'], join: 'and', ...extra })
assert.equal(parseStoredKeywordConditions(null), null)
assert.equal(parseStoredKeywordConditions([C({ operator: 'regex' })]), null)
assert.equal(parseStoredKeywordConditions([C({ field: 'image' })]), null)
assert.equal(parseStoredKeywordConditions([C(), C({ join: 'xor' })]), null)
assert.equal(parseStoredKeywordConditions([C({ keywords: [1] })]), null)
assert.equal(parseStoredKeywordConditions([C({ join: 'or' })])[0].join, 'and')
const rules = [{ ...list[0].rule, isEnabled: false, conditions: [C({ keywords: ['giá'] })] }, { conditions: [C({ keywords: ['gia'] })], matchWholeWord: true, matchIgnoreAccents: true, isEnabled: true, id: 2 }]
assert.equal(firstMatchingKeywordRule(rules, 'Giá bao nhiêu').rule.id, 2)
assert.equal(cleanKeywordReply(' a\r\nb\u0000 '), 'a\nb')
console.log(`${list.length - bad}/${list.length} ca chuẩn đạt`)
process.exit(bad ? 1 : 0)

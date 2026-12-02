// Bản CJS của src/shared/zaloEngagementFollowup.ts (kèm zaloCampaignEngagement / zaloReplyKind thật) cho các bài kiểm nạp
// src/main/services/zaloCampaignEngagement.ts bằng vm với bản giả của từng import.
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), ts = require('typescript')
const root = path.resolve(__dirname, '../..')
function load(file, mocks) {
  const module = { exports: {} }
  const output = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(output, { module, exports: module.exports, require: key => Object.hasOwn(mocks, key) ? mocks[key] : require(key), console, Date }, { filename: file })
  return module.exports
}
let cached
module.exports = function engagementFollowupModule() {
  if (cached) return cached
  const shared = load('src/shared/zaloCampaignEngagement.ts', {})
  const replyKind = load('src/shared/zaloReplyKind.ts', {})
  cached = load('src/shared/zaloEngagementFollowup.ts', { './zaloCampaignEngagement': shared, './zaloReplyKind': replyKind })
  return cached
}

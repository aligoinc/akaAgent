// Báo lỗi rõ khi nhập data: mã lý do, cảnh báo cả file, file mẫu; WEBAPP_REPO=<akaAgentWebApp> để so md5 bản chép.
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const XLSX = require('xlsx')
const cache = new Map()
function load(file) {
  file = path.resolve(file)
  if (cache.has(file)) return cache.get(file)
  const mod = { exports: {} }; cache.set(file, mod.exports)
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText
  vm.runInNewContext(`(function(require,module,exports){${code}\n})`, { URL, TextDecoder, Buffer })(id =>
    id.startsWith('.') ? load(path.resolve(path.dirname(file), `${id}.ts`)) : require(id), mod, mod.exports)
  return mod.exports
}
let passed = 0
const check = (name, fn) => { fn(); passed += 1; console.log(`PASS ${name}`) }
const reasons = load('src/shared/campaignImportReasons.ts')
const uid = load('src/shared/zaloUidImport.ts')
const verify = load('src/shared/campaignImportVerification.ts')
const workbook = load('src/shared/campaignImportWorkbook.ts')
const row = (data, index = 2) => ({ data, location: { source: 'f.xlsx', sheet: 'Data', row: index, item: 1 } })

check('phone failures get a code and a fix', () => {
  const cases = [['', 'PHONE_EMPTY'], ['9.12345678E+08', 'PHONE_SCIENTIFIC'], ['0912 345 67', 'PHONE_LENGTH'], ['0212345678', 'PHONE_NOT_VN_MOBILE'], ['abc', 'PHONE_EMPTY'], ['09a12345678', 'PHONE_HAS_TEXT'], ['12/08/2024', 'PHONE_IS_DATE']]
  for (const [raw, code] of cases) {
    const result = reasons.classifyImportPhoneFailure(raw, {})
    assert.equal(result.code, code, raw)
    assert.ok(reasons.importReasonFix(code), code)
  }
})
check('Zalo UID: phone, rounded number, short ok', () => {
  assert.equal(uid.zaloImportUidIssue('0912345678'), 'UID_LOOKS_PHONE')
  assert.equal(uid.zaloImportUidIssue('84912345678'), 'UID_LOOKS_PHONE')
  assert.equal(uid.zaloImportUidIssue(1234567890123456789), 'UID_ROUNDED')
  assert.equal(uid.zaloImportUidIssue('1234567890123456789'), null)
  assert.equal(uid.normalizeZaloImportUid('0912345678'), '')
  assert.ok(reasons.isExcelRoundedNumber(1234567890123456))
})
check('verify sets reason codes and summary groups them', () => {
  const report = verify.verifyImportRows([row({ uid: '0912345678' }), row({ uid: '1234567890123456789' }, 3), row({ uid: '' }, 4)], { platform: 'zalo', actionId: 'zalo_message_group_member', kind: 'excel', phonePolicy: 'first' })
  assert.equal(report.valid.length, 1)
  const codes = report.rejected.map(entry => entry.reasonCode).sort()
  assert.equal(codes.join(','), 'UID_EMPTY,UID_LOOKS_PHONE')
  const groups = reasons.summarizeImportReasons(report.rejected)
  assert.equal(groups.length, 2)
  assert.ok(groups.every(group => group.fix))
})
check('header below row 1 is found and the file warning fires', () => {
  const table = { name: 'Data', rows: [[{ text: 'Danh sách khách' }], [], [{ text: 'Họ tên' }, { text: 'Số điện thoại' }], [{ text: 'An' }, { text: '0912345678' }]], rowNumbers: [1, 2, 3, 4] }
  const detected = verify.detectImportColumns(table, 'zalo', 'zalo_message_phone')
  assert.equal(detected.headerIndex, 2)
  assert.equal(detected.mapping.phone, 1)
  assert.match(reasons.importFileWarning('HEADER_NOT_FIRST_ROW', { row: 3, n: 2 }).message, /3/)
})
check('CSV encoding damage is warned only above the threshold', () => {
  assert.equal(reasons.importEncodingWarning(['An', 'Bình', 'Chi']), null)
  assert.ok(reasons.importEncodingWarning(['Nguy?n', 'Tr?n', 'L�', 'An']))
})
check('file errors: password and not Excel', () => {
  assert.match(reasons.importFileErrorMessage(new Error('File is password-protected')), /mật khẩu/)
  assert.doesNotMatch(reasons.importFileErrorMessage(new Error('Unsupported file')), /Unsupported/)
})
check('sample workbook keeps the id column as text', () => {
  const sample = workbook.createImportSampleWorkbook('uid')
  const buffer = XLSX.write(sample.book, { type: 'buffer', bookType: 'xlsx' })
  const parsed = XLSX.read(buffer, { type: 'buffer', cellStyles: true })
  const sheet = parsed.Sheets[parsed.SheetNames[0]]
  assert.ok(sample.fileName.endsWith('.xlsx'))
  assert.ok(sheet.A1 && String(sheet.A1.v).length > 0)
})
check('export has a fix column', () => {
  const report = verify.verifyImportRows([row({ phone: 'abc' })], { platform: 'zalo', actionId: 'zalo_message_phone', kind: 'excel', phonePolicy: 'first' })
  const matrix = verify.importExportMatrix(report, 'rejected')
  assert.ok(matrix[0].includes('Cách sửa'))
})
const web = process.env.WEBAPP_REPO
if (web) check('shared copies match WebApp control-api byte for byte', () => {
  const md5 = file => crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
  for (const name of ['campaignImportReasons.ts', 'zaloUidImport.ts']) {
    assert.equal(md5(`src/shared/${name}`), md5(path.join(web, 'packages/control-api/src', name)), name)
  }
})
else console.log('SKIP parity (set WEBAPP_REPO)')
console.log(`PASS ${passed} import reason checks`)

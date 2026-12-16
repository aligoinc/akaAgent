// Chỉ Desktop import file này, và phải là import ĐẦU TIÊN của src/main/index.ts: đọc lựa chọn máy chủ
// trước khi supabaseClient.ts tạo địa chỉ kết nối. App Server không import nên luôn theo SUPABASE_URL / cloud.
import { app } from 'electron'
import { readFileSync } from 'fs'
import { join } from 'path'
import { parseStoredServerTarget, SERVER_TARGET_FILE, selectDesktopServerTarget } from './serverTarget'

try {
  const stored = parseStoredServerTarget(readFileSync(join(app.getPath('userData'), SERVER_TARGET_FILE), 'utf8'))
  if (stored) selectDesktopServerTarget(stored.target)
} catch {
  // Chưa có file (mọi máy trước đêm chuyển) hoặc không đọc được: dùng cloud.
}

'use strict'
// Loads an anonymized production sample (see README.md in this folder) into the harness dataset shape.
const fs = require('fs')
const path = require('path')

function loadReal(dir) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8'))
  const errors = JSON.parse(fs.readFileSync(path.join(dir, 'errors.json'), 'utf8')).errors
  const ds = { staff: [], accounts: [], campaigns: [], data: [], details: [], engagement: [], zalo_users: [], errors: [], separateOrgs: [], products: [], desktopUsers: [] }
  ds.errors = errors.map(([error_code, error_name, error_class, public_code, customer_title]) => ({ error_code, error_name, error_class, public_code, customer_title }))
  for (const m of meta) {
    ds.staff.push({ id: m.staff.id, organization_id: m.staff.org })
    if (m.separate) { ds.separateOrgs.push(m.staff.org); ds.products.push({ organization_id: m.staff.org, product_id: 5 }) }
    for (const [id, staff_id, organization_id, flatform_type, name, is_delete, is_aka_agent_enabled] of m.accounts || [])
      ds.accounts.push({ id, staff_id, organization_id, flatform_type, name, is_delete, is_aka_agent_enabled })
    for (const [id, staff_id, organization_id, account_id, action_id, created_at, name, is_delete] of m.campaigns || [])
      ds.campaigns.push({ id, staff_id, organization_id, account_id, action_id, created_at, name, is_delete, status: 'hoàn thành' })
  }
  const zu = new Map()
  for (const f of fs.readdirSync(dir).filter((f) => /^data-\d+\.json$/.test(f)).sort()) {
    const o = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
    for (const [id, campaign_id, name, phone, uid, status, date_action, is_delete] of o.data || [])
      ds.data.push({ id, campaign_id, name, phone, uid, status, date_action, is_delete })
    for (const [id, campaign_id, account_id, input_data_id, action_code, created_at, status, report_group, error_code, is_delete, tu, tp, tn, hasTarget] of o.details || []) {
      const target = hasTarget ? {} : undefined
      if (target) { if (tu !== null) target.uid = tu; if (tp !== null) target.phone = tp; if (tn !== null) target.displayName = tn }
      ds.details.push({ id, campaign_id, account_id, input_data_id, action_code, created_at, status, report_group, error_code, is_delete, target, dataShape: 'obj' })
    }
    for (const [campaign_detail_id, seen_at, responded_at, friended_at, rejected_at] of o.engagement || [])
      ds.engagement.push({ campaign_detail_id, seen_at, responded_at, friended_at, rejected_at })
    for (const [account_id, zalo_uid, is_fr] of o.zalo_users || []) zu.set(`${account_id}|${zalo_uid}`, { account_id, zalo_uid, is_fr })
  }
  ds.zalo_users = [...zu.values()]
  const seenD = new Set(); ds.details = ds.details.filter((x) => !seenD.has(x.id) && seenD.add(x.id))
  const seenG = new Set(); ds.engagement = ds.engagement.filter((x) => !seenG.has(x.campaign_detail_id) && seenG.add(x.campaign_detail_id))
  ds.desktopUsers = [['00000000-0000-0000-0000-000000000001', ds.staff[0].id]]
  return ds
}

module.exports = { loadReal }

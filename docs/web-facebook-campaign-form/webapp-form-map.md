# Map of the web campaign forms, and what blocks Facebook create/edit today

Repo: `/home/user/akaagentwebapp`, branch `dev_1`, HEAD `b69e1fe` (read 30/11/2026). All paths are relative to that
repo unless they start with `akaAgent/` (sibling repo `/home/user/akaAgent`, where the canonical SQL lives).
Read-only research; nothing was built or run. Line numbers are from the files as read; `~` marks an approximate line.

Abbreviations used below:

- `API/` = `apps/api/src/modules/aka-agent-control/`
- `WEB/` = `apps/web/src/`
- `CORE/` = `packages/campaign-core/src/`
- `CAPI/` = `packages/control-api/src/`
- `CLIENT` = `packages/control-client/src/index.ts`

---

## 1. Existing web campaign forms

### 1.1 Routes and components

| Route | Component | Source |
| --- | --- | --- |
| `/campaigns/new` | `CampaignFormPage mode="create"` | `WEB/App.tsx:62-66` |
| `/campaigns/new/agent` | `CampaignAgentPage` (wraps the same form) | `WEB/App.tsx:62-66`, `WEB/features/agent/CampaignAgentPage.tsx` (54 lines) |
| `/campaigns/:id/edit` | `CampaignFormPage mode="edit"` | `WEB/App.tsx:62-66` |
| `/campaigns/:id/clone` | `CampaignFormPage mode="clone"` | `WEB/App.tsx:62-66` |
| `/campaigns/drafts/:draftId` | `CampaignDraftFormPage` (then `CampaignFormPage` or `CampaignAgentPage`) | `WEB/App.tsx:62-66`, `WEB/features/CampaignDraftFormPage.tsx` |

`CampaignFormPage`, `CampaignAgentPage`, `CampaignsPage` are static imports of the app shell (`WEB/App.tsx:12-14`).

**Form 1 and Form 2 are one component.** `WEB/features/CampaignFormPage.tsx` is 3,619 lines; the single component
`CampaignFormPage` starts at line 393. Form 2 is the `renderFormV2` branch (defined at line 2900, taken at line 3324
`if (isV2) return renderFormV2()`); Form 1 is the `StepperSection` list at lines 3359-3462. Both branches reuse the same
prop bundles: `runtimeOptionsFormProps` (2718), `contentFormProps` (2720), `limitsFormProps` (2738), `exclusionsElement`
(2768), `formModals` (2818). `docs/CAMPAIGN_FORM_V2.md:64-83` documents this sharing; lines 85-108 describe Form 2's
five-part layout.

Props (`CampaignFormPage.tsx:189`): `mode`, `savedDraft`, `campaignId`, `initialSection`, `onClose`, `onSaved`,
`journeyStep`, `agent`, `scheduleSuggestion`. Step ids (line 208): `general | actionOptions | schedule | limits |
deliveryCooldown | content | dataSource | details | resultGroups`; the step list is built at lines 1277-1298.

### 1.2 Sections already split into components

| Component | Lines | Notes |
| --- | --- | --- |
| `WEB/features/CampaignRuntimeOptions.tsx` | 613 | `CampaignDeliveryCooldownForm` :125, `CampaignRuntimeOptionsForm` :191 (`part` audience/send/extras :68), `CampaignLimitsForm` :454, `campaignShowsActionOptions` :113 |
| `WEB/features/CampaignScheduleForm.tsx` | 122 | re-exports `campaign-core/schedule` :7, component :17 |
| `WEB/features/CampaignContentForm.tsx` | 1,640 | component :56 |
| `WEB/features/CampaignSaveControls.tsx` | 72 | |
| `WEB/features/CampaignAccountPicker.tsx` | 97 | |
| `WEB/features/CampaignDataUploadModal.tsx` | 1,260 | |
| `WEB/features/CampaignDataGroupPicker.tsx` | 47 | |
| `WEB/features/MediaLibraryPickerModal.tsx` | 300 | |
| `WEB/features/CampaignSendExclusionsCard.tsx` / `CampaignSendExclusions.tsx` | 607 / 379 | |
| `WEB/features/campaignResultGroups/CampaignResultGroups.tsx` + `useCampaignResultGroups.ts` | 305 + 192 | |
| `WEB/features/CampaignFormAiPopover.tsx` | 206 | |
| `WEB/features/campaignForm2/*` | `CampaignFormV2Layout.tsx` 234, `CampaignReviewDialog.tsx` 45, `CampaignTypePicker.tsx` 39, `CampaignWhenSection.tsx` 218, `campaignForm2Model.ts` 35 | Form 2 only |
| `WEB/features/agent/*` | `CampaignAgentChat.tsx` 178, `useCampaignAgent.ts` 414, `campaignAgentBridge.ts` 79 | Agent |
| `WEB/features/CampaignQuickEditModals.tsx`, `CampaignAddDataModal.tsx` | 523, 449 | outside the form (quick edit, add data) |

Still inline in `CampaignFormPage.tsx`: general section (name, type, accounts), the data grid (`CampaignDataGrid` :3551),
`StepperSection` :3544, the whole `submit` (line 1967), autosave, and all state.

### 1.3 Shared modules in `packages/campaign-core`

Exports are `"./*": "./src/*.ts"`. Relevant modules (line counts):

- `CORE/submission.ts` (244): `buildCampaignSubmission(SubmissionValues)` :67. Output fields at 190-241: `name,
  actionCode, accountIds, schedule, scheduleType, scheduleEndDate, scheduleDays, scheduleWeekDays, dailyStopTime,
  timeSleepBetween2, continueNextDay, refreshData, content, inputs, advancedContentItems, extraSettings,
  extraSettingsByAccount, images, status, splitDataAcrossAccounts, parallelRunEnabled?`. Typed on `CampaignActionCode`
  (Zalo/SMS only) and full of Zalo logic (per-account settings 147-172, send exclusions 173-184).
- `CORE/campaignCreateBody.ts` (87): `campaignCreateBody(input, accountId, inputs)` :52-87 builds the POST body for one
  account; `actionId: CampaignActionCode` :24; drops `images` for SMS or advanced content :82.
- `CORE/campaignFormLogic.ts` (998): `actionSupportsDataGroup` :30 (comment 18-19 says Facebook/Email actions are
  filtered out as out of web scope), `campaignAccountActionCodes` :398 (already delegates Facebook codes to
  `facebookAccountActionCodes` at :403), `actionLimitCodes` :424, `clampCampaignRuntimeDailyLimits` :462-480 (client-only
  clamp), `defaultCampaignRuntimeOptions` :482, `campaignRuntimeOptionsFromSettings` :543, `campaignRequiresContent` :680,
  `campaignRequiresManualInputs` :687, `campaignSupportsDataImport` :706, `buildCampaignRuntimeSettings` :711,
  `campaignTopLevelDefaults` :993, `ACTION_LIMIT_LABELS` :295.
- `CORE/schedule.ts` (310): `CampaignScheduleState` :9, `defaultScheduleState` :71, `scheduleEndValidationError` :111,
  `parseDailyTimeSlots` :218, `getCampaignScheduleValidationError` :241. Platform-neutral.
- `CORE/validation.ts` (368): `validateCampaignForm` :123, `campaignOptionsComplete` :89.
- `CORE/draftSnapshot.ts` (369): `restoreWebCampaignDraft` :66, `snapshotWebCampaignDraft` :191, `draftPreviousSettings`
  :334, `campaignContentChannel` :22 (only `sms` / `zalo_message`).
- `CORE/campaignInputRequirement.ts` (83): table at 17-29 is Zalo/SMS only; header comment 4-8 says Facebook/email/voice
  rows of Desktop's `CAMPAIGN_INPUT_DATA_REQUIREMENTS` were dropped on purpose.
- `CORE/campaignImportVerification.ts` (433): `CampaignImportPlatform = 'zalo' | 'sms' | 'facebook' | 'email'` :4;
  already handles `facebook_find_data_search` (:134, :183, :244, :313, :322, :325), `facebook_join_group` (:136, :241,
  :275, :321, :323), `facebook_comment_seeding_post` (:276, :322); `IMPORT_MAX_ROWS = 10_000` :11;
  `normalizeImportGroupLink` :96 is Zalo links only.
- `CORE/contentSyntax.ts` (1,442): channel `'facebook'` exists :12; `contentSyntaxChannelForAction` maps `facebook_*`
  to it :1123-1131.
- `CORE/campaignTypes.ts` (115): `CAMPAIGN_TYPE_META` keyed by `CampaignActionCode` :22; `groupCampaignTypes` :94.
- `CORE/campaignAccountPicker.ts` (52): `canSelectCampaignAccount` :8-19 (platform must equal `action.platform`, plus
  Zalo rules).
- `CORE/campaignAgentForm.ts` (405): `CampaignFormValues` :54, `initialCampaignForm` :91 (the iOS form model).
- `CORE/facebookCampaignInfo.ts` (663): read-only view model, see section 7.

`WEB/features/campaignFormLogic.ts` re-exports campaign-core and overrides `campaignSupportsDataImport`.
`WEB/features/campaignDraftSnapshot.ts` re-exports `draftSnapshot` and adds `useCampaignDraftField`.

### 1.4 Drafts, autosave, clone, edit

- **Draft storage:** table `auto_campaign_drafts` through RPC `aka_agent_campaign_drafts` (`p_operation`
  get/save/delete/complete) (`API/aka-agent-control.drafts.ts:21-36`). Payload shape
  `CampaignDraftPayload {version, scheduleTimeZone?, values, baseCampaign?, cloneSourceCampaignId?}`
  (`CAPI/campaignDrafts.ts:55-61`), `CAMPAIGN_DRAFT_VERSION = 1` (:53). Desktop's payload is the wire format, shared
  Desktop/Web: comment at `CORE/draftSnapshot.ts:66`. PUT body limit 16 MB (`API/aka-agent-control.routes.ts:1032-1069`).
- **Autosave:** `AUTOSAVE_CHECK_MS = 4_000`, `AUTOSAVE_MIN_GAP_MS = 20_000`, `AUTOSAVE_MAX_ROWS = 1_000`
  (`CampaignFormPage.tsx:217-219`); `persistDraft` 1856-1865; autosave loop 1867-1911, only for create/clone/draft (not
  edit, not journey step).
- **Clone:** form mode `clone` loads the source config then creates new campaigns paused; server-side
  `POST /campaigns/:id/clone` (`routes.ts:1376`) → `cloneCampaign` (`API/aka-agent-control.service.ts:1566-1585`).
- **Edit ("pause to edit"):** `WEB/lib/campaignEdit.ts:7` builds a `CampaignEditFlow` (read config, pause via
  `updateCampaignStatus([id],'tạm dừng')`); `prepare` at `WEB/lib/campaignEditFlow.ts:28`, pause at :81,
  `chooseSaveStatus` :89. Save calls `controlApi.updateCampaign(sourceId, payload, updatedAt, configVersion, undefined,
  true)` (`CampaignFormPage.tsx:2221`; last arg = `requireEditReady`).
- **Create:** `createPayload = {...payload, inputs: hasDirectDataGroups ? [] : payload.inputs, status: 'tạm dừng',
  webCampaignForm}` then `controlApi.createCampaign(createPayload, idempotencyBatch.current, onProgress)`
  (`CampaignFormPage.tsx:2243`); draft completed at 2087 / 2318; activation
  `controlApi.updateCampaignStatus(activationIds, 'chờ xử lý')` at 2342.

### 1.5 Form version selection

- Staff column `org_staff.web_campaign_form_version` (text `'1' | '2' | '1,2' | '2,1'`) is returned in `/me` as
  `campaignFormVersions` (`CAPI/contracts.ts:72-76`).
- System default: `auto_system_settings` key `web.campaign_form` (`CAPI/campaignFormVersion.ts:13`), fields
  `defaultVersion` and `followCampaignForm`; delivered by `/settings/web-polling` as `campaignFormDefaultVersions`,
  `campaignFormFollowCampaign` (`CAPI/webPollingSettings.ts:21-24`, `API/webPollingSettings.ts:28-29`).
- Order staff → `web.campaign_form` → 1 (`docs/CAMPAIGN_FORM_V2.md:16-26`).
- Web hooks: `WEB/lib/campaignFormVersion.ts:10` (`useCampaignFormVersions`), :35 (`useFollowCampaignForm`), :47
  (`useCampaignFormChoice`); used in `CampaignFormPage.tsx:441-456`.
- Which form created a campaign is stored in `auto_campaigns.web_campaign_form` (`form_1 | form_2 | agent_1 | agent_2`,
  `CAPI/campaignFormVersion.ts:67`; route enum in `campaignBodySchema`, `routes.ts:3323-3347`).

---

## 2. Action catalog

- `CampaignActionCode = ZaloActionCode | 'sms_send' | 'voice_call'` (`CAPI/contracts.ts:163`).
- `CAMPAIGN_ACTIONS` (`CAPI/contracts.ts:181-196`): 11 Zalo actions + `sms_send` + `voice_call`. Type
  `CampaignAction { code: CampaignActionCode; platform: 'zalo' | 'sms'; … }` (:170-178).
- `FacebookActionCode` union of 13 codes (`CAPI/facebookCampaigns.ts:24-37`); `FACEBOOK_CAMPAIGN_ACTIONS` (:49-63) with
  the comment "Không bao giờ vào danh mục tạo chiến dịch" (:45-48). `isFacebookActionCode` :67.
- `ManagedCampaignActionCode = CampaignActionCode | FacebookActionCode` (`contracts.ts:168`): used for display types
  (`CampaignSummary.actionCode` :216, `.platform: CampaignPlatform` :218). `ControlPlatform = 'zalo' | 'sms'` (:5),
  `CampaignPlatform = ControlPlatform | 'facebook'` (:10).

Where TypeScript blocks Facebook:

- `EditableCampaign<T>` (`facebookCampaigns.ts:73`) and guard `isEditableCampaign` (:76-77). Every edit surface takes
  `EditableCampaign<CampaignConfig>`: `initialCampaignForm(…, source?: EditableCampaign<CampaignConfig>)`
  (`CORE/campaignAgentForm.ts:91-93`), `CampaignQuickEditModals.tsx:35`.
- `CampaignInput.actionCode: CampaignActionCode` (`contracts.ts` ~442-470), `CampaignCreateBody.actionId:
  CampaignActionCode` (`CORE/campaignCreateBody.ts:24`), `CAMPAIGN_TYPE_META` keyed by `CampaignActionCode`
  (`CORE/campaignTypes.ts:22`).

Where runtime blocks Facebook (client side):

- `CLIENT:1331-1351` `campaignActions()` maps server rows through `CAMPAIGN_ACTIONS.find(code === row.id)` and drops
  unknown codes, so a Facebook action can never reach a form.
- `CLIENT:1759-1772` `accounts()` filters `item.platform !== 'facebook'` (:1767-1768).
- `CampaignFormPage.tsx:432`: `if (config && !isEditableCampaign(config)) throw new Error(FACEBOOK_READ_ONLY_NOTE)`.
- `CampaignDraftFormPage.tsx`: rejects drafts whose `actionId` is not in `CAMPAIGN_ACTIONS` ("Hành động của nháp … chưa
  được hỗ trợ trên WebApp. Vui lòng mở nháp trên Desktop.").
- `CampaignsPage.tsx` guards with `isEditableCampaign` at 843, 853, 2020, 2292, 2320, 2325, 2402, 2410, 2423, 2588.
- Other guard sites: `CampaignInputDataView.tsx:270, :446`; `CampaignInfoView.tsx:192`;
  `campaignReport/CampaignReportView.tsx:347`; `CampaignAddDataModal.tsx:96`; `FacebookCampaignInfoView.tsx:48`;
  `CampaignLogPanel.tsx:71`; `HelpPage.tsx:22`.
- `CampaignFormPage.tsx:505` `platformFilter` state is `'zalo' | 'sms' | ''`; `CAMPAIGN_ACTION_PLATFORM_ORDER
  {zalo:1, sms:3}` (~250); `dailyLimitCap` 740-744 reads only `user.packages.sms` / `user.packages.zalo`.

Server blocks are in section 3.

---

## 3. API create/edit pipeline

### 3.1 Create

1. Route `POST /campaigns` (`API/aka-agent-control.routes.ts:1138-1147`): requires `Idempotency-Key`; body schema
   `campaignBodySchema(true)` (`routes.ts:3323-3347`; `actionId` is a free string, `webCampaignForm` enum of 4 values);
   input rows `inputRowSchema` (:3349-3358).
2. Client: `CLIENT:1353-1451` `createCampaign`: one `POST /campaigns` per account with `campaignPayload({...input,
   status:'tạm dừng'}, accountId, [])`, key `${batch}:${accountId}`; then inputs in chunks of 500
   (`CAMPAIGN_INPUT_WRITE_CHUNK_SIZE`, :768) via `POST /campaigns/:id/inputs`; on failure
   `POST /campaigns/:id/inputs/provisioning/rollback`; data split by `inputIndex % accountIds.length`.
3. Service `createCampaign` (`API/aka-agent-control.service.ts:1194-1198`) → `createCampaignWithStatus` (:1200-1254):
   - `normalizeCampaignCreate` (:2441-2477): name ≤ 500, actionId, accountId, schedule ISO, scheduleType,
     scheduleEndDate, dailyStopTime, scheduleDays, scheduleWeekDays, continueNextDay, refreshData, `timeSleepBetween2`
     clamped 0..86400 (default 30, merged into `extraSettings.actionLimits.sleepBetweenActions`), content ≤ 1,000,000,
     `extraSettings` through `normalizeControlExtraSettings` (:2444), `images` through `normalizeControlMediaList`
     (:2464, max 100), `webCampaignForm`, `parallelRunEnabled`, inputs ≤ 5,000.
   - account read, then **`if (account.platform === "facebook") throw facebookReadOnly();`** (:1214).
   - action lookup `repository.listActions([account.platform])` (:1215-1219) → `invalid_campaign_action`.
   - parallel run (:1220); SMS normalize / `validateCampaignDailyBoundary` (:1223-1224);
     `validateRecurringScheduleEnd` (:1226); Zalo-only `applyZaloShareRepeat` / `applyCampaignRepeat` (:1227-1230);
     `validateStopMessagesSettings` (:1231); content syntax `rejectCampaignContentSyntax` (:1233-1234);
     `validateContentGroupSelection` (:1235); UID-account guard, Zalo only (:1237-1241).
   - `repository.createCampaignAtomic` (:1242); `registerCampaignRepeat` (:1249).
4. Repository `createCampaignAtomic` (`API/aka-agent-control.repository.ts:1609-1634`) → RPC
   **`create_control_campaign_v2`** (:1618) with `{p_staff_id, p_organization_id, p_idempotency_key, p_campaign,
   p_inputs, p_initial_status}`.
5. SQL (sibling repo): `create_control_campaign_v2` wraps `create_control_campaign`
   (`akaAgent/migrations/migration_v282_queue_control_campaign_while_account_running.sql:43-225`, wrapper at :227+).
   Account must be `flatform_type = 'sms'` or a Zalo account (:128-146, else `control_account_not_found`); action must
   have `flatform_type IN ('zalo','sms')` and match the account platform (:148-156, else `control_action_not_allowed`).
   Inserts `auto_campaigns` (:158-189) and `auto_campaign_input_data` (:191-215), ≤ 5,000 inputs (:69). V461 widened
   the account rule to every valid Zalo type only (`akaAgent/migrations/migration_v461_web_desktop_accounts.sql:520-565`).
   V476 states the write RPCs still reject Facebook accounts
   (`akaAgent/migrations/migration_v476_web_facebook_campaigns.sql:1-4`). Later migrations touching these RPCs: V482
   (wrapper writes `web_campaign_form`), V670 p3 (parallel run).

### 3.2 Edit

1. Route `PATCH /campaigns/:campaignId` (`routes.ts:1351`). Client `CLIENT:1452-1487` (body adds `requireEditReady`,
   `updatedAt`, `configVersion`); quick edit `patchCampaign` `CLIENT:1488`.
2. Service `updateCampaign` (`service.ts:1290-1544`): **`requireEditableCampaign(current)`** (:1297); status must be
   `'chờ xử lý'` / `'tạm dừng'` (:1298-1310); `body.status` rejected with `campaign_status_update_requires_command`
   (:1312); inputs ≤ 5,000 (:1328); when the account changes, **`if (account.platform === "facebook") throw
   facebookReadOnly();`** (:1349), platform mismatch (:1351-1353), action validation (:1355-1364).
   `normalizeCampaignUpdate` :2613-2634.
3. Repository `updateCampaign` (`repository.ts:1636-1765`) → RPC **`update_control_campaign_atomic`** or
   **`update_control_campaign_by_config_version_atomic`** (:1703-1704) with `{p_staff_id, p_organization_id,
   p_campaign_id, p_expected_updated_at, p_campaign_patch, p_sms_inputs, p_update_sms_schedule,
   p_append_idempotency_key, p_expected_input_count, p_append_inputs}`. Patch mapping `campaignUpdatePayload`
   (:4157-4173): name, action_id, account_id, schedule, original_schedule, content, schedule_type, schedule_end_date,
   daily_stop_time, schedule_days, schedule_week_days, continue_next_day, refresh_data, extra_settings, images,
   parallel_run_enabled. A non-atomic path exists only for SMS metadata edits (:1747-1764).

### 3.3 Other write RPCs

| Operation | Service | RPC (repository line) |
| --- | --- | --- |
| Add data | `appendCampaignInputs` `service.ts:1769` | `add_control_campaign_input_rows` (`repository.ts:1915`), args `{p_staff_id, p_organization_id, p_campaign_id, p_idempotency_key, p_expected_input_count, p_inputs, p_campaign_schedule, p_campaign_status}` |
| Row status | `updateCampaignInputStatuses` `service.ts:1746` | `update_control_campaign_input_statuses_atomic` (:1843) |
| Delete | `deleteCampaign` `service.ts:1546-1564` | `delete_control_campaign_atomic` (:1768) |
| Pause / resume (Desktop-run, incl. Facebook) | `updateCampaignStatuses` `service.ts:1587-1699` (Desktop branch :1606, :1677) | `aka_agent_control_set_desktop_campaign_status` (:1568) |
| Pause / resume (Zalo Server) | same | `aka_agent_set_zalo_server_campaign_status` (:1790) |
| Drafts | `API/aka-agent-control.drafts.ts` | `aka_agent_campaign_drafts` (:21-36) |

### 3.4 Every place that returns `facebook_campaign_read_only` or otherwise blocks Facebook

`facebookReadOnly()` is defined at `service.ts:2895-2897` (HTTP 403); the code string is
`FACEBOOK_CAMPAIGN_READ_ONLY_ERROR = "facebook_campaign_read_only"` (`API/facebookCampaigns.ts:26`);
`requireEditableCampaign` at `service.ts:2889-2893` (check at :2892).

| # | Location | What it blocks |
| --- | --- | --- |
| 1 | `service.ts:1214` (`createCampaignWithStatus`) | create with a Facebook account |
| 2 | `service.ts:1297` (`updateCampaign`) | edit of a Facebook campaign |
| 3 | `service.ts:1349` (`updateCampaign`) | switching a campaign to a Facebook account |
| 4 | `service.ts:1568` (`cloneCampaign`) | clone |
| 5 | `service.ts:1752` (`updateCampaignInputStatuses`) | per-row status change |
| 6 | `service.ts:1776` (`appendCampaignInputs`) | add data |
| 7 | `service.ts:1853` (`rollbackCampaignInputProvisioning`) | rollback of provisioning |
| 8 | `service.ts:1918` (`previewCampaignInputAppend`) | add-data preview |
| 9 | `service.ts:1159` (`getEditableCampaignConfig`, used by `routes.ts:2215` group snapshot) | config for edit / group snapshot |
| 10 | `service.ts:1169` (`requireEditableCampaignById` → `repository.isFacebookCampaign`, `repository.ts:3312`), used at `routes.ts:2250, 2264, 2276, 2292` | live data-source routes |

Blocks that do not use that error code but stop Facebook anyway:

- **Account scope before the 403:** `getAccount` uses `desktopScope` (`service.ts:820-822`; `scopeTokens` never contains
  `facebook`, `API/desktopAccounts.ts:50-60`). With the real repository a Facebook account id therefore resolves to
  "not found" before line 1214 is reached; the unit test that proves the 403 mocks the repository
  (`API/aka-agent-control.service.test.ts:3411`, test at :3464-3495). Only `getCampaignAccount` (`service.ts:829-831`,
  `campaignScope`) can read a Facebook account.
- **Action catalog:** `listActions` (`service.ts:799-801`) passes `managePlatforms` (zalo/sms only,
  `API/desktopAccounts.ts:39-44`) to `repository.listActions` (`repository.ts:726-748`, `.in("flatform_type",
  platforms)`), so a Facebook `actionId` fails with `invalid_campaign_action` (`service.ts:1215-1219`).
- **Add data:** `normalizeAppendCampaignInputs` needs `appendInputRequirement(actionId)`, otherwise
  `campaign_append_unsupported` (`service.ts:1769` onward).
- **Drafts:** `API/aka-agent-control.drafts.ts:118-131` returns 403 `draft_action_unavailable` for actions outside
  `campaignDraftPlatform` (which looks up `CAMPAIGN_ACTIONS`, `CAPI/campaignDrafts.ts:20-27`); the list filters by the
  same codes (:91-108); draft account checks use `desktopScope` (:38-58).
- **Utilities:** `POST /utilities/import-sheet` (`routes.ts:2806`) and `/utilities/extract-image` (:2821) accept
  `platform` enum `["zalo","sms"]`; `requirePlatform` in `API/aka-agent-control.utilities.ts:255, :300, :911`.
- **General-form AI catalog:** `API/campaignGeneralAiCatalog.ts:9` requires `capabilities.sms` or
  `capabilities.zaloServer`; :17 sets `allowPageIdentity: false`.
- **Content templates:** channel schema allows only `sms` and `zalo_message` (`routes.ts:3377-3382`, comment "email +
  facebook đã loại").
- **Database:** `control_account_not_found` / `control_action_not_allowed` in `create_control_campaign` (see 3.1 step 5).

### 3.5 `API/facebookCampaigns.ts` (79 lines)

- Header `x-aka-facebook-campaigns: 1` (`CAPI/facebookCampaigns.ts:15`), read at `routes.ts:3171`.
- Policy: `auto_system_settings` key `web.facebook_campaigns` via RPC
  `aka_agent_control_web_facebook_campaigns_policy` (`repository.ts:461`); normalised by
  `normalizeFacebookCampaignsPolicy` (`API/facebookCampaigns.ts:29-33`) to `{enabled, facebookOnlyLogin}`. Seed value
  `{"enabled":false,"organizationIds":null,"facebookOnlyLogin":false}`
  (`akaAgent/migrations/migration_v476_web_facebook_campaigns.sql:29-38`).
- `hasFacebookCampaignsAccess` (:36-40) = header requested && policy enabled && Facebook capability (package 3/10).
- `scopeTokens` / `desktopScope` (`API/desktopAccounts.ts:50-60, :66-68`): never Facebook; used by the Accounts page,
  `getAccount`, drafts, `listAllInputs`.
- `campaignScopeTokens(context, platform?)` (`API/facebookCampaigns.ts:46-53`) and `campaignScope` (:59-61): add
  `facebook`; used by campaign list/detail, `getCampaignAccount`, the account snapshot in `campaigns` view
  (`API/aka-agent-control.accountSnapshot.ts:15`), campaign type visibility
  (`API/aka-agent-control.campaignTypeVisibility.ts:54`), account actions (`API/campaignAccountActions.ts:48`).
- `facebookCampaignsMe` (:67-75) → `/me.facebookCampaigns = {enabled, facebookOnly: enabled && !hasOtherAccess}`
  (`CAPI/facebookCampaigns.ts:17-22`, `CAPI/contracts.ts:86`).
- `runtimeTargetOf` returns `desktop` for Facebook (`API/desktopAccounts.ts:87-91`).

### 3.6 Things the API does not validate (relevant to a Facebook form)

- `normalizeControlExtraSettings` (`service.ts:2704-2731`) only validates `advancedContentItems` (≤ 100) and their
  media; every other key passes through untouched, including any Facebook key and `commentImages`.
- `normalizeControlMediaList` (`service.ts:2744-2762`) is applied to `images` and advanced-content `mediaItems` only:
  requires HTTPS `cloudUrl`, sets `localPath: null`, clamps `sizeBytes` ≤ 25 MB, default provider `r2`.
- No server-side clamp of action limits against package ceilings on create/update; the clamp is client-only
  (`CORE/campaignFormLogic.ts:462-480`). `/me.packages` has `maxSendsPerDay` only for Zalo and SMS packages
  (`CAPI/contracts.ts:52`; form reads them at `CampaignFormPage.tsx:740-744`).
- Content syntax guard already knows Facebook content keys: `EXTRA_CONTENT_KEYS` includes `commentContent`,
  `postBumpContent`, `newsfeedCommentContent` (`API/contentSyntaxGuard.ts:40-43`).

---

## 4. Accounts

How Facebook accounts are kept out of the form:

- `GET /accounts` (`routes.ts:508`, platform enum zalo/sms) → `listAccounts` (`service.ts:807-818`, `scopeTokens`).
- Client `accounts()` filters Facebook again (`CLIENT:1767-1768`).
- The form loads `controlApi.accounts()` and `controlApi.campaignActions()` (`CampaignFormPage.tsx:465-468`) and filters
  with `canSelectCampaignAccount` (:792; rule in `CORE/campaignAccountPicker.ts:8-19`).
- The picker's status/limit badges come from one `POST /accounts/campaign-action-snapshot` per form open
  (`routes.ts:530`; `API/campaignAccountActionSnapshot.ts:43` uses `scopeTokens`, so no Facebook);
  `docs/CAMPAIGN_ACCOUNT_PICKER_STATUS.md` states the picker is Zalo Server and SMS only.

Endpoints that can already return Facebook accounts (when the session has Facebook access):

- `GET /accounts/catalog` (`routes.ts:516-519`): `readAccountSnapshot(context, {view:'campaigns', accountIds: []})`,
  which uses `campaignScopeTokens` (`API/aka-agent-control.accountSnapshot.ts:15`). Client `accountCatalog`
  `CLIENT:1753`; used by `CampaignsPage.tsx:678`.
- `GET /accounts/:accountId` (`routes.ts:546-549`) → `getCampaignAccount` (`service.ts:829-831`). Client `account`
  `CLIENT:1758`.
- `POST /accounts/snapshot` (`routes.ts:521`) with `view: 'campaigns'`.
- Account action overview is read-only for Facebook (`API/campaignAccountActions.ts:98`,
  `API/campaignLimitProgress.ts:247, :256`).
- The Accounts page hides Facebook by decision Q5 (section 11); nav item `/accounts` is hidden for Facebook-only users
  (`WEB/components/AppShell.tsx:113`, filter :190).

Contact data (friends / groups / pages):

- `GET /data/contacts` (`routes.ts:1698-1706`, "List staff-owned Zalo contacts") → `listContacts`
  (`service.ts:1951-1967`, requires Zalo) → `repository.listContacts` (`repository.ts:2111-2133`), which throws
  "Không tìm thấy tài khoản Zalo." unless `account.platform === "zalo"`. It reads `auto_account_contacts` with columns
  `id, account_id, contact_type, name, uid, url, extra_data, akabiz_tag_ids, is_friend, is_joined,
  requires_post_approval, …`, so the table columns a Facebook picker would need already exist.
- `GET /data/zalo-group-members` (`routes.ts:1708`): Zalo only.
- The "Thông tin bạn bè, group" dialog (`WEB/features/accounts/AccountContactsModal.tsx`) is for Zalo accounts
  (AGENTS.md line 105).
- **Gap:** no endpoint lists a Facebook account's friends, joined groups or managed pages. Desktop's contact types are
  `person | group | page | page_inbox_customer | zalo_tag | phone | email | campaign_input`
  (`akaAgent/src/shared/types.ts:1547-1555`). Page inbox customers (`page_inbox_customer`) live in a local SQLite file on
  the Desktop machine, not in Supabase (akaAgent `CLAUDE.md`, "Local SQLite" paragraph), so the web cannot read them at
  all. Run-as-Page settings (`runAsPage`, `runAsPageUid`, `runAsPageName`, `pageInboxPageUid`, `pageInboxPageName`) need
  a page list that only exists as `contact_type = 'page'` rows.

---

## 5. Data input on the web

- **Upload modal** `WEB/features/CampaignDataUploadModal.tsx` (1,260 lines). Tabs (line 954): "Dán danh sách", "Ảnh",
  "Link Google Sheet", "File Excel theo mẫu akaBiz", "File Excel/CSV của bạn". `fieldsFor(platform: ControlPlatform,
  actionId: CampaignActionCode, …)` :270. Calls `controlApi.importSheetSource(sheetLink, platform, actionId)` (:703) and
  `controlApi.extractImageSource(imageDataUrl, platform, actionId)` (:743); both API routes accept only `zalo` / `sms`
  (`routes.ts:2806, 2821`). `extractImage` picks `aiPlatform = … ? "zalo" : "facebook"` internally
  (`API/aka-agent-control.utilities.ts:310`), so the AI code path has a Facebook branch but the route cannot reach it.
- **Verification** `CORE/campaignImportVerification.ts`: partly Facebook-aware (section 1.3); input-row fields the API
  accepts are `name, phone, phoneCarrier, uid, email, info1-5, note, content, schedule` (`service.ts:2653-2662`).
  Facebook targets go in `uid` (link group / post / profile, UID, PSID, keyword):
  `docs/FACEBOOK_CAMPAIGNS_PLAN.md:81-118`, labels in `CAPI/facebookCampaigns.ts:93-117`. `facebook_timeline_post` and
  `facebook_newsfeed_interaction` have no input data (`facebookUsesInputData`, `CAPI/facebookCampaigns.ts:86-87`).
- **Input requirement table** `CORE/campaignInputRequirement.ts:17-29`: no Facebook rows (gap; Desktop has them in
  `CAMPAIGN_INPUT_DATA_REQUIREMENTS`, `akaAgent/src/shared/types.ts`).
- **Quét data** `WEB/features/DataPage.tsx` (2,635 lines): `DataScanAction = 'zalo_friends' | 'zalo_groups' |
  'zalo_group_members' | 'zalo_remarketing_customers'` (:50). API scan routes are
  `/accounts/zalo/:accountId/data-scan` only (`routes.ts:781-893`). Route `/data` is gated by `zaloServer` capability
  (`WEB/App.tsx:69`). No Facebook scan exists on the web; Desktop scans run inside its embedded browser.
- **Nhóm data live sources:** `DATA_GROUP_PLATFORM_TYPES = ["zalo"]` (`API/aka-agent-control.dataGroups.ts:50`),
  `DATA_GROUP_DATA_TYPE_CODES = ["phone","zalo_person","zalo_group"]` (:51); `listDataTypes` filters to those (:962-983);
  member platform check "Nền tảng … không được hỗ trợ trên web." (:1414-1415). Contract
  `DataGroupDataTypeCode = 'phone' | 'zalo_person' | 'zalo_group'` (`CAPI/contracts.ts:686`).
  `actionSupportsDataGroup` filters out Facebook actions (`CORE/campaignFormLogic.ts:18-30`). Data-source routes at
  `routes.ts:2219-2292` all call `requireEditableCampaignById`. Nav `/data-groups` hidden for Facebook-only
  (`AppShell.tsx:118`). The result-groups feature already defines Facebook group types (`facebook_person`,
  `facebook_group`, `facebook_page`, `facebook_post_url`, `facebook_page_inbox_customer`,
  `CAPI/campaignResultGroups.ts:146-155`) and 8 Facebook actions (:50-51), but
  `docs/CAMPAIGN_RESULT_GROUPS.md:185-195` says the Facebook frame is used on Desktop only.
- **Duplicates** `CAPI/campaignInputDuplicates.ts`: setting `web.campaign_input_duplicates` (:10), `inputDuplicatesVisible`
  (:60-62), `supportsInputDuplicateCheck` (:65), phase 1 covers `zalo_message_phone` only. Route
  `POST /campaigns/input-duplicates` (`routes.ts:1485`).
- **Google Sheet sync:** `CAMPAIGN_SHEET_SYNC_ACTIONS` (`CAPI/campaignSheetSync.ts:15-21`) already lists
  `facebook_group_post, facebook_join_group, facebook_message_uid, facebook_comment_seeding,
  facebook_comment_seeding_post, facebook_find_data_group, facebook_find_data_search, facebook_group_invite`;
  `CampaignSheetSyncPlatform = 'zalo' | 'facebook' | 'email'` (:24). The modal enables it via
  `supportsCampaignSheetSync(actionId)` (`CampaignDataUploadModal.tsx:308`).
- **Row limits:** `GET /settings/campaign-input-limit` (`routes.ts:2396`); create/append ≤ 5,000 rows per call
  (`service.ts:2441-2477`, `:1769`).

---

## 6. Media

- Routes `routes.ts:2722-2804`; upload ticket `sizeBytes` max 26,214,400.
- Service `API/aka-agent-control.media.ts`: `IMAGE_MAX_SIZE_BYTES = 5 MB` (:21), `FILE_MAX_SIZE_BYTES = 25 MB` (:22),
  quota setting `media.so_luong_file_toi_da`, default 1,000 files per staff (:24-25); table `auto_media_files`
  (:125-126); `createUploadTicket` (:141; presigned R2 PUT, quota error `media_quota_exceeded`); object key built from
  key prefix + staff id (:160, :880); `assertMediaSize` (:911-917); `normalizeMimeType` (:919). The media service has no
  platform or capability check of its own.
- Web: `WEB/features/MediaLibraryPickerModal.tsx` (300 lines); the `/media` page is gated by `zaloServer` capability
  (`WEB/App.tsx:73`).
- Attachment shape `CampaignMedia {name, cloudUrl, mimeType, sizeBytes, provider?}` (`CAPI/contracts.ts:281-287`);
  `CampaignAdvancedContentItem` (:289); library types `MediaItem` (:1188), `MediaGroup` (:1199).
- Limits on a campaign: `images` ≤ 100, advanced items ≤ 100 with ≤ 100 media each (`service.ts:2704-2762`).
- Local-path stripping:
  - Write side: `normalizeControlMediaList` (`service.ts:2744-2762`) for `images` and advanced `mediaItems`.
    `extraSettings.commentImages` is **not** normalised on write (see 3.6).
  - Read side: `sanitizeControlExtraSettings` (`repository.ts:4175-4190`) strips local paths in `commentImages` (:4177)
    and `advancedContentItems[].mediaItems`; `sanitizeControlMediaList` (:4192-4208) keeps HTTPS only and sets
    `localPath: null`. `docs/FACEBOOK_CAMPAIGNS.md:66` records the `commentImages` case.
  - Consequence for editing: a Facebook campaign created on Desktop with local-only media reads back on the web with
    that media removed; saving the form would write the stripped list.

---

## 7. Display-side Facebook knowledge reusable by a form

### 7.1 `CORE/facebookCampaignInfo.ts` (663 lines)

Read-only port of Desktop's `CampaignInfoView` (header comment 10-14; unknown keys are ignored). Sections are returned at
645-652: Tổng quan, Lịch chạy, Nội dung & nguồn, Cài đặt hành động, Tìm kiếm, Giới hạn. Action groupings at 100-110:
`POST_ACTIONS_WITH_SOURCE`, `COMMENT_ACTIONS`, `COMMENT_SEEDING_ACTIONS`, `ACTIONS_WITHOUT_MAIN_CONTENT`,
`MESSAGE_ACTIONS`, `RECENT_DELIVERY_COOLDOWN_ACTIONS`.

`extraSettings` keys it knows, by section (line of first use):

- **Tổng quan** (308-340): `runAsPage`, `runAsPageName`, `runAsPageUid` (314-318). Also campaign columns
  `secondaryAccountId`, `dataTargetSourceMode` (226-229).
- **Lịch chạy** (345-366): `multiDailyTimeSlotsEnabled`, `multiDailyTimeSlots` (353-358), `findDataRerunEnabled`,
  `findDataRerunAfterHours` (359-363). Reruns apply to `facebook_find_data_group`, `facebook_find_data_search`,
  `facebook_comment_seeding` (297); multi time slots to `facebook_timeline_post`, `facebook_page_post` (298).
- **Nội dung & nguồn** (368-417): `formattedContentEnabled` (233), `advancedContentEnabled`, `advancedContentItems`
  (`content`, `mediaOption`, `mediaItems`, `randomMediaCount`, `sourceTemplateName`, `sourceVariantIndex`) (234-277),
  `advancedContentSource`, `advancedContentGroupSnapshot` (`groupName`, `groupId`, `templateCount`, `itemCount`,
  `capturedAt`) (247, 388-400), `imageOption`, `randomImageCount` (169-174), `rewriteContentEachRun` (415),
  `copyContentFromSource`, `includeSourceImages`, `sourceLinks`, `sourceLinkIndex`, `sharePost`, `postWithBackground`,
  `postAsReels`, `pagePostMode` (`ui` | Graph API), `rewriteSourceContentWithAI`, `sourceContentAiPrompt` (369-383).
- **Cài đặt hành động, newsfeed** (419-439): `newsfeedTimeMinutes`, `enablePostLike`, `newsfeedLikeKind`,
  `newsfeedLikeLimit`, `enableComment`, `newsfeedCommentKind`, `newsfeedCommentLimit`, `newsfeedCommentUseAI`,
  `newsfeedCommentContent`, `newsfeedCheckMessageRequests`, `newsfeedReplyMessageRequests`,
  `newsfeedMessageRequestRules[] {keyword, replyContent}`. Line 438 notes the message-request feature is saved but not
  active.
- **Cài đặt hành động, comment** (441-480): `enableComment`, `commentGroupMode` (`pending_only` | `published_only` |
  all), `commentType` (`others` | `all` | own), `commentCount`, `postsPerTarget`, `enablePostLike`, `commentPostSort`,
  `commentOnlyLatestPost`, `isFindPostByKeywords`, `postKeywords`, `isFindPostByContentAI`, `postContentAI`,
  `commentContent`, `commentImageOption` (`random` | `all`), `commentImages`, `rewriteCommentContentEachRun`.
- **Cài đặt hành động, group post** (482-488): `enableGroupPostShareToJoinedGroups`, `leaveGroupOnPendingApproval`,
  `autoJoinGroupAfterPost`, `shuffleGroupList`, `skipPostIfGroupRequiresApproval`.
- **Cài đặt hành động, up tin** (490-514): `enablePostBump`, `postBumpCount`, `postBumpInitialDelayMinutes`,
  `postBumpIntervalMinutes`, `postBumpMode` (`select` | create), `postBumpTargetCampaignIds`, `postBumpAccountIds`,
  `postBumpCreatedCampaignIdsByAccount` (301), `postBumpContent`, `postBumpRotationIndex`.
- **Cài đặt hành động, message / invite / page inbox** (516-538): `enableMessage`, `enableAddFriend`,
  `useSuggestedFriends`, `suggestedFriendsCount`, `facebookGroupInviteTargetGroupName`,
  `facebookGroupInviteTargetGroupUrl`, `facebookGroupInviteTargetGroupUid`, `pageInboxPageName`, `pageInboxPageUid`.
- **Tìm kiếm** (540-623): sources `isFindInPost`, `isFindInComment`, `isFindNewInteractors`, `isFindInGroupMembers`,
  `isFindFacebookGroup` (198-204); result types `isFindUid`, `isFindPhone`, `isFindLinkGroupZalo`, `isFindPostLink`,
  `isFindFacebookGroup` (190-196); `findDataGoalModeEnabled`, `findDataGoalPriority`, `findDataGoalDailyLimit`;
  `sortTypePost`, `countPostFindData`, `sortTypeComment`, `countCommentFindData`, `countGroupMemberFindData`;
  search-post: `countSearchPostFindData`, `searchPostRecentOnly`, `searchPostSeenOnly`, `searchPostDateFilter`,
  `searchPostAuthorFilter`, `searchPostTaggedLocation`; search-group: `countSearchGroupFindData`, `searchGroupCity`,
  `searchGroupNearMe`, `searchGroupPublicOnly`, `searchGroupMineOnly`, `minSearchGroupMembers`,
  `minSearchGroupPostsPerDay`; filters `isFindPostByKeywords`, `postKeywords`, `isFindPostByContentAI`, `postContentAI`,
  `isFindCommentByKeywords`, `commentKeywords`, `isFindCommentByContentAI`, `commentContentAI`; push targets
  `findUidTargetCampaignIds`, `findPostLinkTargetCampaignIds`, `findPhoneZaloMessagePhoneTargetCampaignIds`,
  `findZaloGroupLinkJoinTargetCampaignIds`, `findFacebookGroupPostTargetCampaignIds`,
  `findFacebookGroupCommentTargetCampaignIds`, `findFacebookGroupJoinTargetCampaignIds` (594-604),
  `findPhoneSmsTargetCampaignIds`, `findPhoneZaloWebTargetCampaignIds`, `findZaloGroupLinkWebTargetCampaignIds`,
  `findPhoneAkaBizDesktopTargetCampaignIds`, `findZaloGroupLinkAkaBizDesktopTargetCampaignIds` (605-613);
  `findDataTargetDataGroups` keyed `phone | zalo_group_link | facebook_uid | post_link | facebook_group` with
  `groupName` (305-306, 614-622).
- **Giới hạn** (625-643): `actionLimits.enabledActionCodes`, `actionLimits.rateLimitMinutes` (default 65, line 99),
  `actionLimits.byActionCode[code] {dailyLimit, rateLimitCount, rateLimitMinutes}`,
  `actionLimits.continueWhenActionLimitReached`, `actionLimits.sleepBetweenActions`, `recentDeliveryCooldownEnabled`,
  `recentDeliveryCooldownDays`.

Keys the Desktop form has that this view model does not know (from akaAgent `CLAUDE.md`, not present in this file):
`groupPostAnonymous` (V616), `isFindFacebookGroupAdmins` (V577), admin-group data-group targets
`facebook_group_admin_uid` / `facebook_group_admin_phone`, the repeat-after-completion keys
(`repeatAfterCompletionEnabled/Every/Unit/MaxRuns`), `groupPostShareFromPost` (used only in
`CAPI/facebookCampaigns.ts:297-355`).

### 7.2 `CAPI/facebookCampaigns.ts` (355 lines)

`facebookUsesInputData` :86-87; `facebookTargetLabel` :93-117 and `facebookTargetNameLabel` :120-134 (per-action labels
for the `uid` and `name` columns); `FACEBOOK_RESULT_STATUSES` :137; `safeExternalUrl` :140; `cleanCampaignLogText` :163;
`facebookFoundSummary` :201; `facebookResultPresentation` :237; `facebookInputTarget` :266;
`FACEBOOK_ACCOUNT_ACTION_NAMES` :272-284 (11 account action codes); `facebookAccountActionCodes(actionCode,
extraSettings)` :297-355 (which limit codes a campaign uses, driven by `enableComment`, `enablePostLike`,
`enableMessage`, `enableAddFriend`, `groupPostShareFromPost`, `newsfeedLikeKind/Limit`, `newsfeedCommentKind/Limit`).

### 7.3 Other reusable pieces

- Found-data tab: `CAPI/campaignFoundData.ts` (471), `CAPI/facebookSearchGroupCard.ts` (232, verbatim copy of
  Desktop's file), `WEB/features/CampaignFoundDataView.tsx` (265); API `GET /campaigns/:id/found-group-cards`
  (`routes.ts:1244`). `docs/FACEBOOK_FOUND_DATA.md:13-14` (two find-data types only), :33-50 (data and load rules).
- Web view `WEB/features/FacebookCampaignInfoView.tsx` (61 lines).
- Campaign type visibility: `CAPI/campaignTypeVisibility.ts` (104), `isCampaignTypeVisible` :56-58. The create form
  already filters its type list with it (`CampaignFormPage.tsx:735`). `docs/CAMPAIGN_TYPE_VISIBILITY.md:15`: the Web
  catalog is Zalo/SMS and "Hiện tất cả không sửa Facebook/Email"; the API read uses `campaignScopeTokens` for the page
  and zalo/sms for the editable catalog (`API/aka-agent-control.campaignTypeVisibility.ts:54, :69`).
- Product visibility: `CAPI/campaignProductVisibility.ts:8` keys `zalo_server, zalo_qr, zalo_browser, sms, facebook`;
  label "akaAgent Facebook" (:20); `campaignProductKeyOf` returns `facebook` for Facebook accounts (:66). Display only
  (:1-7).
- Server-side precedent that already builds Facebook `extraSettings`:
  `apps/api/src/modules/akabiz-auto-sync/facebook.prepare.ts` (493 lines; action map at :14-30, settings at :490) and
  RPC `akabiz_import_auto_desktop_v1` (`apps/api/src/modules/akabiz-auto-sync/repository.ts:132`), a service-role
  import path that creates Facebook campaigns outside `create_control_campaign`.

---

## 8. Feature-flag patterns

- **One read for web flags:** `GET /settings/web-polling` (`routes.ts:2404`) → `getWebPollingSettings`
  (`API/webPollingSettings.ts:12-49`), one `auto_system_settings` query for the key list at :19, no cache (:8-9),
  safe defaults on error (:42). Contract `WebPollingSettings` (`CAPI/webPollingSettings.ts:6-82`).
- **Audience pattern** `off | admin_akabiz | all`: `web.campaign_agent` (`CAPI/webPollingSettings.ts:85-97`; missing or
  malformed row = `admin_akabiz`), visibility helper `campaignAgentVisible(audience, isAdminAkabiz)` (:110-112). Same
  pattern: `web.campaign_input_duplicates` (`CAPI/campaignInputDuplicates.ts:47, :60-62`),
  `campaign.repeat_after_completion` (`campaignRepeatAudience`, :51-54), `campaign.send_exclusion_multi_zalo_v2`
  (:56-60), `web.data_group_agent` (:62-70).
- **Boolean pattern:** `web.zalo_share_repeat.enabled` (:41-44), `web.campaign_result_groups` `{"enabled":false}` to
  switch off (:71-76).
- **Server re-check on write:** e.g. `readZaloShareRepeatEnabled` (`API/webPollingSettings.ts:55-65`) and
  `readSendExclusionMultiAudience` (:71-81) are read again at save time and throw on read errors instead of treating
  them as off.
- **Web consumption:** `WEB/lib/useWebPollingSettings.ts:52-98` (one fetch per session scope), surfaced by
  `WEB/auth/AuthContext.tsx:25-51, :78, :235-246`.
- **Per-session access pattern (used by Facebook today):** header + policy RPC + package → `/me.facebookCampaigns`
  (section 3.5). The web adapter turns the header on with `facebookCampaigns: true` (`CLIENT:234`; iOS
  `apps/mobile/src/api/client.ts:147`); the client keeps Facebook rows only after `/me` confirms (`CLIENT:332,
  :476-478, :721-724`).

How the create menu is built:

- `WEB/features/CampaignCreateMenu.tsx` (277 lines): `CampaignCreateChoiceKind = 'form' | 'form2' | 'agent' | 'add'`
  (:17); `CampaignCreateChoice {key, to?, onSelect?, title, description, kind, group: 'form' | 'agent'}` (:19-29); pure
  function `campaignCreateChoices(formVersions, agentVisible)` (:35-63); group labels "Tự điền form" / "Nhờ Agent dựng"
  (~:85). `docs/CAMPAIGN_CREATE_MENU.md:14-20` lists the button variants; :44-51 the files; :60-62 the e2e selectors;
  :66-78 the reuse in the Data Groups page via `onSelect`.
- `CampaignsPage.tsx:2662-2665`: Facebook-only users get `<span className="campaign-header-note"
  role="note">{FACEBOOK_READ_ONLY_NOTE}</span>` instead of the menu; everyone else gets `<CampaignCreateMenu
  choices={campaignCreateChoices(formChoices, campaignAgentVisible(campaignAgentAudience, user?.isAdminAkabiz))} …/>`.
  `formChoices` / `onlyCampaignForm2` at 386-389; `hasFacebook` / `facebookOnly` at 394-395.

What a Facebook-only user sees today:

- No create button; the read-only note (`CampaignsPage.tsx:2662-2665`); empty state text at :2771; the account panel's
  "create campaign" action is disabled (`:2617`).
- Hidden nav items: `/accounts`, `/data-groups`, `/automation`, `/automation/event-bot`, `/reports`
  (`AppShell.tsx:113-129`, filter :190; `facebookOnly` at :182). `isFacebookOnlyUser` in
  `CORE/desktopAccounts.ts:32`.
- `/data` and `/media` are gated by `zaloServer` capability (`App.tsx:69, :73`), so a Facebook-only user cannot open
  the media library page today.

---

## 9. AI helpers tied to the forms

- Section ids in `ai_form_configs.web_section_id` that the web form understands (`CAPI/campaignFormAiConfig.ts:2-8`):
  `campaign.facebook.general`, `campaign.send_exclusions`, `campaign.content`, `campaign.schedule`,
  `campaign.action_limits`. `formAiAvailability(rows, 'web')` drops any other section id (:23-31).
- Availability: `GET /utilities/ai-campaign-form-configs` (`routes.ts:2851`) → `listFormAiAvailability`
  (`API/aka-agent-control.formAiConfig.ts:8-14`); config per call `loadFormAiConfig` (:16-32), which checks
  `campaign_scope` / `campaign_action_ids` with `formAiApplies` (`CAPI/campaignFormAiConfig.ts:16-19`). Calls go through
  `/utilities/ai-campaign-${kind}` (`routes.ts:2857`).
- AI codes per section (`CAPI/campaignFormRules.ts:27-41`, `API/aka-agent-control.utilities.ts:118-211`): general
  `app_facebook_form_general`, content `app_campaign_content`, schedule `app_campaign_schedule`, limits
  `app_campaign_action_limits`, exclusions `app_campaign_send_exclusions`.
- **The web "Cài đặt chung" AI reuses Desktop's Facebook config 14** (`docs/GENERAL_FORM_AI_WEB.md:7`): code
  `app_facebook_form_general`, slot `campaign.facebook.general`. On the web it is restricted to Zalo Server / SMS /
  voice: the catalog requires those capabilities (`API/campaignGeneralAiCatalog.ts:9`), never queries pages, and always
  locks `runAsPage` / `runAsPageUid` (`docs/GENERAL_FORM_AI_WEB.md:10-12`; schema fields in
  `CAPI/campaignGeneralAi.ts:4-9`). The doc states "Không mở thêm chiến dịch Facebook/Email" (:3).
- **Desktop Facebook AI boxes 15-19 have no web section.** Desktop section ids
  (`akaAgent/docs/FACEBOOK_FORM_AI_V425.md:11-16`): `campaign.facebook.general` (14), `campaign.facebook.search` (15),
  `campaign.facebook.keywords` (16), `campaign.facebook.post_search` (17), `campaign.facebook.newsfeed` (18),
  `campaign.facebook.group_comment` (19). Only the first is in the web's `FORM_AI_SECTIONS`; the output schemas and
  parsers for 15-19 exist only in the Desktop repo (`akaAgent/src/shared/campaignFacebookAi.ts`).
- Campaign Agent (web): section `campaign.agent` / `campaign.agent.claude`, code `app_campaign_agent_web`
  (`CORE/campaignAgent.ts:31-35`); config loader `API/aka-agent-control.formAiConfig.ts:43-60`; its section list is the
  five above plus `agent_extra` (`API/campaignAgent.ts:227-231`, `CAPI/campaignFormRules.ts:41`). The agent's type list
  comes from `CAMPAIGN_ACTIONS`, so it has no Facebook types (`docs/FACEBOOK_CAMPAIGNS.md:65`).
- Other form-adjacent agents: recipient agent and sent-customer agent (`API/aka-agent-control.formAiConfig.ts:95-121`,
  Zalo data), content agent (`WEB/features/contentAgent/*`), content AI `/utilities/ai-content` (`routes.ts:2837`).
- Shared model constants: `CAMPAIGN_FORM_AI_MODEL = 'gpt-6.1-sol'`, timeout 120 s, prompt ≤ 2,000 chars
  (`CAPI/campaignFormAiConfig.ts:33-35`).

---

## 10. iOS app (`apps/mobile`)

- Creation lives in one screen: `apps/mobile/app/campaigns/new.tsx` (2,383 lines), a native form, not a web view
  (`docs/CAMPAIGN_FORM_V2.md:47`: "iOS không đổi (form native riêng)"). Section components are in
  `apps/mobile/src/features/campaign/` (`Options.tsx`, `Content.tsx`, `SendExclusions.tsx`, `ResultGroups.tsx`,
  `CampaignTypeList.tsx`, `SaveControls.tsx`, `DataRowsEditor.tsx`, …).
- Entry points: `apps/mobile/app/(tabs)/campaigns.tsx:230` ("Tạo mới" button, opens `useCreateCampaign` from
  `src/features/campaign/agent/CreateCampaign`, line 1; choice between Agent and form, comment at :64), drafts at :304.
- Shared logic with the web (imports in `new.tsx`): `campaignFormLogic` (:30), `buildCampaignSubmission` (:31, called
  at :872), `sendExclusions` (:32), `schedule` (:35), `validation` (:36), `campaignAgent*` (:37-39), `draftSnapshot`
  (:40), `formattedContent` (:41), `groupSnapshots` (:42), `campaignAccountPicker` (:44), `campaignTypes` (:45),
  `desktopAccounts` (:46), `campaignInputRequirement` (:55). The form model is campaign-core's
  (`apps/mobile/src/features/campaign/model.ts:1-3` re-exports `initialCampaignForm`, `CampaignFormValues`).
  API calls: `api.campaignActions()` (:153), `api.updateCampaign` (:956), `api.createCampaign` (:972),
  `api.updateCampaignStatus` (:1024, :1196). Same control-client as the web.
- Facebook today: `new.tsx:159` throws `FACEBOOK_READ_ONLY_NOTE` for a non-editable source; Facebook-only users get no
  create button and the note (`(tabs)/campaigns.tsx:68, :230-232, :331-332`); read-only info via
  `src/features/campaign/FacebookInfo.tsx`. The iOS client sends the Facebook header
  (`apps/mobile/src/api/client.ts:147`).
- Implications (description only):
  - Any change to shared types (`CampaignActionCode`, `CAMPAIGN_ACTIONS`, `EditableCampaign`, `CampaignInput`) is
    compiled into iOS too; iOS reads `@aka-agent/control-api` types from `dist` (`docs/FACEBOOK_FOUND_DATA.md:72`).
  - If `CAMPAIGN_ACTIONS` gained Facebook codes, `api.campaignActions()` would start returning them to the iOS type
    list, which has no Facebook form. A separate Facebook catalog avoids that.
  - If Facebook campaigns become editable on the web, `isEditableCampaign` (shared) would also open iOS edit/clone
    paths unless the guard stays platform-specific; released iOS builds keep whatever guard they shipped with, so the
    server must keep rejecting writes from clients that do not declare support.
  - Drafts are shared across Desktop, web and iOS in one table; a Facebook draft saved from the web must stay invisible
    or unopenable on iOS (today both API and clients filter by `CAMPAIGN_ACTIONS`).

---

## 11. Recorded decisions

### 11.1 Q1–Q7 (`docs/FACEBOOK_CAMPAIGNS_PLAN.md:438-446`)

| | Question | Decision |
| --- | --- | --- |
| Q1 | Cho Dừng/Tiếp tục chiến dịch Facebook từ Web/iOS? | "Có." |
| Q2 | Cho Xoá chiến dịch Facebook? | "Có", chặn khi app còn giữ lượt |
| Q3 | Cho đổi trạng thái từng dòng data? | "Chưa." Rủi ro đăng trùng; vẫn làm được trên Desktop |
| Q4 | Mở đăng nhập cho tổ chức chỉ có Facebook (198)? | "Có", sau canary, bằng cờ `facebookOnlyLogin` riêng và menu rút gọn |
| Q5 | Hiện tài khoản Facebook ở trang Tài khoản? | "Chưa." Chỉ hiện trong ngữ cảnh chiến dịch |
| Q6 | Trợ lý AI cho chiến dịch Facebook? | "Không làm" |
| Q7 | "Hành động của tài khoản" với tài khoản Facebook? | "Chỉ xem"; ẩn Chạy lại ngay / Mở khoá |

### 11.2 Other recorded decisions that conflict with web create/edit of Facebook

- The original requirement: "Mọi mục quản lý giống chiến dịch Zalo, **trừ tạo và sửa chiến dịch**"
  (`docs/FACEBOOK_CAMPAIGNS_PLAN.md:17`); "Không tạo/sửa: ẩn ở UI và chặn ở API" (:21); "App Desktop vẫn là nơi chạy
  duy nhất" (:20). Running stays on Desktop either way; only the create/edit part would be reversed.
- `docs/FACEBOOK_CAMPAIGNS.md:26` lists as decided-not-to-do: tạo, sửa, nhân bản, nháp, sửa nhanh giới hạn/nội dung,
  Thêm data, tạo chiến dịch từ data, đổi trạng thái từng dòng data (Q3), tài khoản Facebook ở trang Tài khoản (Q5),
  trợ lý và Chẩn đoán (Q6). The read-only table is at :48-60.
- `CAPI/facebookCampaigns.ts:45-48`: "Không bao giờ vào danh mục tạo chiến dịch" for `FACEBOOK_CAMPAIGN_ACTIONS`.
- `akaAgent/migrations/migration_v476_web_facebook_campaigns.sql:1-4`: the write RPCs keep rejecting Facebook.
- `docs/CAMPAIGN_CREATE_MENU.md:14-20`: Facebook-only users have no create button and keep the Desktop note.
- `docs/GENERAL_FORM_AI_WEB.md:3`: "Không mở thêm chiến dịch Facebook/Email".
- `docs/CAMPAIGN_ACCOUNT_PICKER_STATUS.md`: the picker supports Zalo Server and SMS only, "không thêm Facebook".
- `docs/CAMPAIGN_RESULT_GROUPS.md:185-195`: "Web không tạo/sửa chiến dịch Facebook nên khung Facebook chỉ dùng ở
  Desktop".
- `docs/CAMPAIGN_TYPE_VISIBILITY.md:15`: the visibility catalog on the web is Zalo/SMS; Facebook/Email entries are not
  edited from the web.
- `CORE/campaignInputRequirement.ts:4-8` and `CORE/campaignFormLogic.ts:18-19`: Facebook rows dropped because "web chỉ
  phục vụ Zalo và SMS".
- Content templates: Facebook channel removed on the web (`routes.ts:3377-3382`).
- Q3 (row status) and Q5 (Accounts page) are directly touched by a Facebook form: editing implies data rows become
  editable, and choosing an account implies Facebook accounts are listed with login state outside the campaign list.
- Whether `web.facebook_campaigns` is enabled in production cannot be read from the repo; the docs still describe it as
  default off (`docs/FACEBOOK_CAMPAIGNS.md:3`).

---

## 12. Tests, e2e and bundle size

- **Unit/component (vitest 2.x):** web tests in `apps/web/src/test/` (171 files; e.g. `CampaignFormPage.test.tsx`,
  `CampaignCreateMenu.test.tsx`, `FacebookCampaignViews.test.tsx`, `campaignFormVersion.test.tsx`,
  `campaignDraftSnapshot.test.ts`); packages colocate `*.test.ts` (119 files under `packages/`); API colocates tests
  (182 files under `apps/api/src`, e.g. `aka-agent-control.service.test.ts`, `facebookCampaigns.test.ts`,
  `aka-agent-control.drafts.test.ts`); mobile 170 test files. Scripts: root `npm test` runs every workspace
  (`package.json:17`); `typecheck` (:16); `build` builds control-api first (:15).
- **Playwright:** `apps/web/e2e/` has 98 files; config `apps/web/playwright.config.ts` (three projects: Desktop
  Chromium 1440×1000, Android Pixel 7, iPhone 15 WebKit; dev server on `127.0.0.1:4173`; locale `vi-VN`). Specs use a
  fake API through route interception, no real backend: see `apps/web/e2e/facebook-campaigns.spec.ts:1-12` (prefix
  `/api/aka-agent/control/v1`, `serviceWorkers: 'block'`) with Facebook account fixtures at :15-19. Shared fixtures:
  `apps/web/src/testing/` (`accountSnapshotFixture.ts`, `campaignListFixture.ts`, …) and
  `apps/web/e2e/web-entry-fixture.ts`. Related specs: `campaign-form-v2.spec.ts`, `campaign-form-ai.spec.ts`,
  `campaign-account-picker.spec.ts`, `campaign-edit-flow.spec.ts`, `campaign-import-verification.spec.ts`. Root script
  `npm run test:e2e` (`package.json:19`).
- **Mobile fixtures:** `npm run mobile:fixtures` (`package.json:30`) → `EXPO_PUBLIC_ENABLE_FIXTURES=true expo start
  --web --port 8082` (`apps/mobile/package.json:10`); fixtures in `apps/mobile/src/testing/fixtures.ts` (Facebook
  access at :318). Bundle check `check:mobile-bundle` (`package.json:32`).
- **Bundle-size constraint:** Workbox precache limit is 2 MiB per file and the build fails above it
  (`apps/web/vite.config.ts:7`). The app shell has hit it twice: 2,103,383 bytes on 17/11/2026 and 2,130,460 bytes on
  26/11/2026 (:13-16); the fix each time was moving workspace packages and large campaign-core deep imports into the
  `shared` manual chunk (:17-27; `facebookCampaignInfo` is already listed at :22). `docs/FACEBOOK_CAMPAIGNS.md:91`
  records the same limit for the Facebook read-only work.
- **Lazy chunks are the established answer for new pages:** `App.tsx:29-46` declares the `lazy(() => import(…))`
  pages (Staff Management, Help, Reports 2, Admin, Journeys, Assistant, Event Bot, Proxies, …) and `App.tsx:82-91`
  renders them inside `Suspense`, with the comment "lazy: the app shell is close to the precache limit" (:80-81). The existing campaign form is not lazy (`App.tsx:12-14`). A separate Facebook form page
  would need to be a lazy route, and any new campaign-core module it deep-imports lands in the app shell unless it is
  added to `shared` or only imported from the lazy chunk (`vite.config.ts:10-12`).

---

## Appendix: gaps to close for a Facebook form (derived from sections 3-5)

1. Database: `create_control_campaign(_v2)`, `update_control_campaign_atomic`,
   `update_control_campaign_by_config_version_atomic`, `add_control_campaign_input_rows`,
   `update_control_campaign_input_statuses_atomic` all reject Facebook accounts/actions (3.1 step 5).
2. API service: ten `facebook_campaign_read_only` sites (3.4), plus `getAccount` scope, `listActions` scope, draft
   scope, utilities platform enum.
3. No Facebook action catalog endpoint for forms; client drops Facebook codes (section 2).
4. No Facebook account list with picker status; only `/accounts/catalog` and `/accounts/:id` return them (section 4).
5. No endpoint for Facebook friends / groups / pages; page inbox customers are not in Supabase (section 4).
6. No Quét data, no Nhóm data types, no content-template channel, no input-requirement rows for Facebook (section 5).
7. `commentImages` and other Facebook media keys are not normalised on write; local-only Desktop media is stripped on
   read (sections 3.6, 6).
8. No Facebook package cap in `/me.packages`; limit clamp is client-only (3.6).
9. AI: only the general section has a web slot; Desktop boxes 15-19 have none (section 9).
10. Shared types reach iOS; drafts are shared across three clients (section 10).

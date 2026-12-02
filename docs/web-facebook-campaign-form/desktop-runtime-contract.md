# Desktop Facebook runtime contract for campaign records created outside the desktop form

Date: 2026-11-30. Read-only research. Repo `/home/user/akaAgent` (working tree, not a git repo in this session).
Sources: repo code (file:line below), `docs/WEB_FACEBOOK_CAMPAIGNS_V476.md`, `docs/WEB_DESKTOP_ACCOUNTS_V461.md`,
`docs/FIND_DATA_PUSH_LINKS_V608.md`, and read-only catalog queries on production Supabase `cgjbsmqtfhqvttudyjzq`
(pg_trigger, information_schema, pg_proc source, `auto_campaign_actions`, a few `auto_system_settings` rows). Items I could
not confirm are marked **CHƯA XÁC MINH**. Block code lives in `auto_blocks` (DB) and was not read; anything about what a
block does with a variable is from repo code / CLAUDE.md only.

Abbreviations: `CS` = `src/main/services/campaignScheduler.ts`, `CR` = `src/main/data/repositories/campaignRepository.ts`,
`extra` = `auto_campaigns.extra_settings` (jsonb), "row" = a row of `auto_campaign_input_data`.

---

## 0. Facts that frame everything

- 13 Facebook action ids exist and are active (live `auto_campaign_actions`): `facebook_group_post`, `facebook_timeline_post`,
  `facebook_page_post`, `facebook_message_friend`, `facebook_message_uid`, `facebook_page_to_message`,
  `facebook_comment_seeding`, `facebook_comment_seeding_post`, `facebook_find_data_group`, `facebook_find_data_search`,
  `facebook_join_group`, `facebook_group_invite`, `facebook_newsfeed_interaction`.
- `auto_campaigns` has **no** `flatform_type` / `runtime_target` / `platform` column (live information_schema). Platform is derived
  from the account (`auto_accounts.flatform_type`) and the action (`auto_campaign_actions.flatform_type`). "runtime_target" for
  Facebook exists only as a computed column of the web read RPC (`'desktop'`, V476 doc).
- Both runners read the same record through `mapCampaignFromDB` (`src/main/data/mappers.ts:209-250`) and the same
  `buildVariablesV2` (`CS:12689`). The engine-v2 Facebook path (`engine.facebook` = `{"mode":"all"}` live) calls it at `CS:6766`;
  the legacy path at `CS:5262`. So the config contract is the same for both; what differs is who decides outcomes.
- Engine path snapshots the campaign object once per "unit" (lượt): `runFacebookEngineTarget` uses `unit.campaign`
  (`CS:6680-6681`); it does not re-read config per target. Status changes are seen by the DB claim per target.

---

## 1. What the runtime reads from the record

### 1.1 `auto_campaigns` columns (mapper `mappers.ts:209-250`; missing value → default shown)

| Column | Used as | Default when NULL/missing | Runtime use |
|---|---|---|---|
| `id`, `name` | id, display/log | – | name is also used to recognise post-bump children (see §6) |
| `action_id` | `actionId` | – | selects workflow (`auto_campaign_actions.workflow_id` / engine catalog) and every branch below |
| `account_id` | `accountId` | – | scheduler lists campaigns per account; engine refuses `campaign.accountId !== account.id` (`desktopFacebookRunner.ts:68`) |
| `secondary_account_id` | fallback account | null | only for actions with `allow_secondary_account` (live: `facebook_group_post`, `facebook_message_uid`); forbidden with `runAsPage` |
| `staff_id`, `organization_id` | owner | – | **must equal the staff logged into the desktop**: `getPendingCampaigns` filters `staff_id = current staff` (`CR:3589-3613`); engine claim rejects `c.staff_id <> session staff` and `a.staff_id <> session staff` (live `aka_agent_engine_claim_target_v1`) |
| `status` | `'chờ xử lý'` to be picked | DB default `'chờ xử lý'` | only `'chờ xử lý'` is listed by the scheduler (`CR:3601`) |
| `provisioning_state` | must be `'ready'` | DB default `'ready'` | `CR:3603`; claim returns `campaign_not_ready` otherwise |
| `schedule` | due time | null ⇒ never listed (`.lte('schedule', now)`, `CR:3605`) | must be set |
| `original_schedule` | first schedule | desktop writes `originalSchedule ?? schedule` (`CR:2201`) | used by daily maintenance / multi-slot |
| `schedule_type` | `daily`/`weekly`/`monthly` | `'daily'` | maintenance (`maintainCampaignSchedules`, `CR:3722`) |
| `schedule_end_date`, `schedule_days`, `schedule_week_days`, `continue_next_day`, `refresh_data`, `daily_stop_time` | schedule | null/false | `daily_stop_time` filters the due list (`CR:3606`); weekly/monthly must have an end date in the desktop form (CLAUDE.md, PR #825) |
| `content` | main content, `|`-separated variants | `''` | `getRawCampaignContentForIndex` (`CS:20097`) |
| `images` | main media list (`CampaignMediaInput[]`) | `[]` | `resolveCampaignMediaForIndex` (`CS:20169-20196`) |
| `extra_settings` | everything else | `{}` | below |
| `data_target_source_mode`, `data_group_id` | `'direct'` or `'data_group'` | `'direct'` | data_group campaigns must be bound through RPC (see §4) |
| `note` | pending/pause reason shown to user | null | runtime writes it |
| `parallel_run_enabled` | Zalo only | false | not used for Facebook |
| `content_rotation_indexes` (jsonb, NOT NULL default `{}`) | DB-side content cursor for workflows with `campaignContentPreparationVersion = 1` | `{}` | written only by RPC `aka_agent_take_campaign_content_index` / engine equivalent |
| `repeat_runs_done`, `repeat_log` | "repeat after completion" counters | 0 / null | written only by DB functions (CLAUDE.md V561) |
| `updated_at` | CAS / edit version | DB default `now()` on insert only | **no trigger maintains it** (live trigger list); desktop sets it on every update (`CR:2488`) |

Not read by the runtime: `log` (legacy), `control_idempotency_key`, `web_campaign_form`, `creation_bundle_*` (only save flow), `time_sleep_between_2` (dead column, CLAUDE.md).

### 1.2 `extra_settings` keys read for every Facebook action

| Key | Type | Default if missing | Where |
|---|---|---|---|
| `actionLimits` | `{ sleepBetweenActions, enabledActionCodes[], dailyLimit, rateLimitCount, rateLimitMinutes, continueWhenActionLimitReached, byActionCode{code:{dailyLimit,rateLimitCount,rateLimitMinutes}} }` (`src/shared/types.ts:525-537`) | missing ⇒ account-group settings, else DB/desktop defaults (30/day, 9 per 65 min per CLAUDE.md) and sleep 0 (`CS:11474-11481`) | engine claim plan reads `enabledActionCodes`, `continueWhenActionLimitReached` (`packages/campaign-engine/src/facebook/registry.ts:164-196`); limits themselves are computed in the DB claim from this object |
| `advancedContentEnabled` + `advancedContentItems[]` (`{id, content, mediaOption, mediaItems[], randomMediaCount}`) | bool / array | false / `[]` | `CS:19865-19878`, `20178-20186`; when enabled and empty ⇒ config error CFG16 (`CS:6363-6364`, `19939-19973`) |
| `advancedContentSource` | `'manual'｜'group_snapshot'` | – | only email subject logic |
| `formattedContentEnabled` | bool | false | honoured only where `supportsFormattedContent(actionId)` (`CS:7896-7898`); for FB that is group post (types.ts:580) |
| `rewriteContentEachRun`, `rewriteCommentContentEachRun` | bool | false | `CS:12888`, `12895`, `20083-20092` (AI call per run) |
| `imageOption` | `'none'｜'all'｜'random'` | **`'all'`** | `CS:20192` |
| `randomImageCount` | int | 3 | `CS:20193` |
| `runAsPage`, `runAsPageUid`, `runAsPageName` | bool, string, string | false | §3 |
| `facebookRestBrowse` | `{enabled, browseSeconds, restSeconds, browseTarget, browseHome}` | `{false,180,60,true,true}` (`src/shared/facebookRestBrowse.ts:11-13`) | only `facebook_group_post`, `facebook_comment_seeding`, `facebook_message_uid`; invalid values ⇒ CFG02 at unit open (`CS:6375-6377`) |
| `recentDeliveryCooldownEnabled`, `recentDeliveryCooldownDays` | bool, 1–3650 | false | `src/shared/campaignDeliveryCooldown.ts:27-47`; RPC `aka_agent_apply_campaign_delivery_cooldown` |
| `repeatAfterCompletionEnabled/Every/Unit/MaxRuns` | bool, int, `minute｜hour｜day`, 2–100 | off | `CS:3310-3355`; needs registration RPC after save (§4) |
| `multiDailyTimeSlotsEnabled`, `multiDailyTimeSlots` | bool, **string** `"08:00,09:30"` | off | only `facebook_timeline_post`, `facebook_page_post` among FB (`CS:890-895`, `3063-3072`); legacy parser does `String(value)` so an array also works; engine DB function accepts array since V585 |
| `findDataRerunEnabled`, `findDataRerunAfterHours` | bool, hours | off | find-data group/search, comment seeding feed, newsfeed (`CS:3357-3370`) |

### 1.3 Per-action keys (all read in `buildVariablesV2` `CS:12703-13053` unless noted)

**`facebook_group_post`** (rows: `uid` = group id/link, `name` = group name)
- Post: `postWithBackground` (false), `sharePost` (false), `copyContentFromSource` (false), `includeSourceImages`, `rewriteSourceContentWithAI`, `sourceContentAiPrompt`, `sourceLinks` (string, comma/newline separated), `sourceLinkIndex` (runtime cursor, written back `CS:6721-6723`).
- Native share of a post: `groupPostShareFromPost` (bool), `groupPostShareCaption`; requires every `sourceLinks` entry to be a concrete post URL, else CFG02 (`src/shared/facebookGroupPostShare.ts:5-35`, `CS:6365-6370`).
- Anonymous: `groupPostAnonymous` (disables comment, post-bump, share-to-joined; `facebookGroupPostShare.ts:13-15`).
- Group behaviour: `leaveGroupOnPendingApproval`, `autoJoinGroupAfterPost`, `shuffleGroupList`, `skipPostIfGroupRequiresApproval` (looks up `auto_account_contacts` for the group via `getGroupContactByTarget(accountId, row.uid)`, `CS:9851-9872`).
- Share to other joined groups in the same campaign: `enableGroupPostShareToJoinedGroups`; targets are other pending rows chosen **by `name`** (rows without a name or with duplicate names are skipped; max 10 candidates, `CS:9881-9940`).
- Comment after post: `enableComment` (false), `commentType` (`'own'`), `commentGroupMode` (`'all'`), `commentCount` (3, clamped to `facebook.max_comments` = 20 live), `commentContent` (`|` variants), `commentImageOption` (`'none'`; any value other than `none`/`random` is treated as `all`), `commentImages[]`, `enablePostLike` (false) (`CS:12727-12865`).
- Post bump: `enablePostBump`, `postBumpCount` (3, max 10), `postBumpInitialDelayMinutes` (30), `postBumpIntervalMinutes` (10), `postBumpMode` (`'select'｜'create'`), `postBumpTargetCampaignIds[]`, `postBumpAccountIds[]`, `postBumpContent`, `postBumpCreatedCampaignIdsByAccount{}` and `postBumpRotationIndex` (both written by runtime) (`CS:16696-16907`).

**`facebook_timeline_post`** (no rows; one run per schedule slot, `registry.ts:81-83`)
- `postWithBackground`, `sharePost`, `copyContentFromSource`, `includeSourceImages`, `rewriteSourceContentWithAI`, `sourceContentAiPrompt`, `sourceLinks`, `sourceLinkIndex`, `postAsReels` (needs exactly one video per run, else error `CS:12783-12785`), `contentRotationIndex` (runtime cursor, `CS:20115-20167`), `enableComment`/`enablePostLike` (action codes, `registry.ts:100-101`), multi time slots.

**`facebook_page_post`** (rows: `uid` = page uid → `pageUid`, `name` → `pageName`, `CS:12953-12954`)
- `pagePostMode` (`'api'` default; `'ui'`), `postWithBackground` (ui only), `copyContentFromSource`, `sourceLinks`, `contentRotationIndex`, multi time slots. API mode accepts images only (`CS:12786-12788`). Token for API mode is taken live from `business.facebook.com/content_management` in the browser (`businessUrl`, `CS:12955`; CLAUDE.md "fb_page_post_api").

**`facebook_message_friend`** (rows: friend `uid`, `name`) – no toggles; `enableMessage` forced true, `enableAddFriend` forced false (`CS:12958-12971`). Media = `images`.

**`facebook_message_uid`** (rows: `uid` UID or profile link, `name`)
- `enableMessage` (engine treats missing as **enabled**: `extra.enableMessage !== false`, `registry.ts:106`; `buildVariablesV2` treats missing as **false**: `extra.enableMessage ?? false`, `CS:12964`; main content/media only used when `enableMessage === true`, `CS:19927-19935`) ⇒ always write the boolean explicitly.
- `enableAddFriend` (false), `useSuggestedFriends` (bool) + `suggestedFriendsCount` (10, min 1): when the campaign has **no rows**, the runtime scrapes suggestions and inserts rows itself (`CS:6425-6431`, `9186-9188`, `9983-9987`).

**`facebook_page_to_message`** (rows: `uid` = customer PSID, `name`, `phone`)
- `pageInboxPageUid` (required by the form, `CampaignFormModal.tsx:7816`), `pageInboxPageName` (`CS:12972-12973`). Media = `images`.

**`facebook_comment_seeding`** (rows: `uid` = group/page/profile link or id)
- `enableComment` (form always writes true), `commentContent`, `commentCount`/`postsPerTarget` (clamped to 20), `commentImageOption`, `commentImages`, `enablePostLike`, `commentPostSort` (`'recent_activity'`), `isFindPostByKeywords`, `postKeywords`, `isFindPostByContentAI`, `postContentAI` (`CS:12911-12917`); advanced content mode supplies comment text+media per slot (`CS:12806-12823`).

**`facebook_comment_seeding_post`** (rows: `uid` = post URL; optional per-row `schedule` and `content_rotation_indexes`)
- `enableComment`, `commentContent`, `commentCount` (1 for bump), `postsPerTarget`, `commentImageOption`, `commentImages`, `enablePostLike`, advanced content.

**`facebook_find_data_group`** (rows: `uid` = group) / **`facebook_find_data_search`** (rows: `uid` = keyword, `name` empty; `CampaignFormModal.tsx:1498-1506`)
- What to find: `isFindPhone`, `isFindLinkGroupZalo`, `isFindUid`, `isFindPostLink`, `isFindFacebookGroup` (search only), `isFindFacebookGroupAdmins` (search + group only).
- Where: `isFindInPost`, `sortTypePost` (`'most_relevant'`), `countPostFindData` (10), `isFindInComment`, `sortTypeComment` (`'most_relevant'`), `countCommentFindData` (30), `isFindNewInteractors`, `isFindInGroupMembers`, `countGroupMemberFindData` (100).
- Filters: `isFindPostByKeywords`, `postKeywords`, `isFindPostByContentAI`, `postContentAI`, `isFindCommentByKeywords`, `commentKeywords`, `isFindCommentByContentAI`, `commentContentAI`.
- Search-only: `countSearchPostFindData` (falls back to `countPostFindData`, then 10), `countSearchGroupFindData` (20), `searchPostRecentOnly`, `searchPostSeenOnly`, `searchPostDateFilter` (`'all'`), `searchPostAuthorFilter` (`'all'`), `searchPostTaggedLocation` (`'all'`), `searchGroupCity`, `searchGroupNearMe`, `searchGroupPublicOnly`, `searchGroupMineOnly`, `minSearchGroupMembers` (0), `minSearchGroupPostsPerDay` (0) (`CS:12975-13008`).
- Push targets (§6): `findUidTargetCampaignIds`, `findPostLinkTargetCampaignIds`, `findFacebookGroupPostTargetCampaignIds`, `findFacebookGroupCommentTargetCampaignIds`, `findFacebookGroupJoinTargetCampaignIds`, `findPhoneZaloMessagePhoneTargetCampaignIds`, `findZaloGroupLinkJoinTargetCampaignIds`, legacy external ones (`findPhoneSms…`, `findPhoneZaloWeb…`, `findZaloGroupLinkWeb…`, `find…AkaBizDesktop…`), and `findDataTargetDataGroups` = `{ phone|zalo_group_link|facebook_uid|post_link|facebook_group|facebook_group_admin_uid|facebook_group_admin_phone : { groupId, groupName } }` (`CS:14040-14075`, `15203-15222`).

**`facebook_join_group`** (rows: `uid` = group) – no content/media (`CS:19917`).

**`facebook_group_invite`** (rows: `uid` = person)
- `facebookGroupInviteTargetGroupUrl` or `…Uid` (one required, else CFG02 `CS:6371-6374`), `facebookGroupInviteTargetGroupName` (`CS:6080-6092`).

**`facebook_newsfeed_interaction`** (no rows)
- `newsfeedTimeMinutes` (20), `newsfeedLikeKind` (''), `newsfeedLikeLimit` (10), `newsfeedCommentKind` (''), `newsfeedCommentLimit` (10), `newsfeedCommentContent`, `newsfeedCommentUseAI` (`CS:12919-12925`).
- Like/comment only count as configured when `enablePostLike === true` + kind non-empty + limit > 0, resp. `enableComment === true` + kind + limit (`registry.ts:85-92`).

### 1.4 Row fields passed to workflows
`uid`, `name`, `phone`, `email`, `info1..info5` (as `targetUid`, `targetName`, `inputData{…}`, `inputDataUid`…, `CS:13012-13052`); `schedule` (row not run before this time); `status` (`'chờ xử lý'` to run); `content_rotation_indexes` (pre-assigned content index per action code, used by post bump). `content` on rows is only for SMS/voice.

### 1.5 Keys the runtime writes back into `extra_settings`
`sourceLinkIndex` (`CS:6721`), `contentRotationIndex` (`CS:20159-20165`, re-reads latest first), `postBumpRotationIndex` (`CS:16739-16745`), `postBumpCreatedCampaignIdsByAccount` (`CS:16845-16851`). Except `contentRotationIndex`, these writes send the whole in-memory `extra_settings` of the unit ⇒ a config edit made by another client during a run can be overwritten (see §8).

---

## 2. MEDIA

### 2.1 Shape of a media item
`CampaignMediaInput = string | CampaignMediaSnapshot` (`src/shared/types.ts:159-168`):

```ts
{ name: string, localPath?: string|null, cloudUrl?: string|null, mimeType?: string|null, sizeBytes?: number|null, provider?: string|null }
```
A bare string may be a local path, an `http(s)` URL or a `data:` URI. There is **no media-file id** in the campaign record; items are snapshots.

Where items live:
- main post/message media: column `auto_campaigns.images` (+ `extra.imageOption`, `extra.randomImageCount`);
- comment media: `extra.commentImages` (+ `extra.commentImageOption`);
- advanced content: `extra.advancedContentItems[i].mediaItems` (+ `mediaOption`, `randomMediaCount`).

How the desktop form fills them: local picker ⇒ `{name, localPath, cloudUrl:'', mimeType, sizeBytes, provider:'local'}` (`src/renderer/src/components/CampaignPanels/localCampaignMedia.ts:200-207`); media library ⇒ `{name: originalName, localPath: file.localPath||'', cloudUrl, mimeType, sizeBytes, provider: 'r2'}` (`src/renderer/src/components/Media/MediaLibraryModal.tsx:127-134`).

### 2.2 Resolution (`src/main/services/campaignMediaSource.ts:93-127`)
1. Item is skipped entirely unless it has a non-empty `localPath` or `cloudUrl` (`hasDeclaredMediaSource`, `:41-50`).
2. If `localPath` is set and is a `data:` URI or exists on this machine ⇒ use it.
3. Else if `cloudUrl` is set ⇒ `fetch` GET, follow redirects, **60 s timeout for the whole download, body buffered in memory**, written to `os.tmpdir()/campaign-media-<ts>-<rand><ext>` (`:72-91`). No persistent cache: downloaded again for every target; temp files are deleted after the target (`cleanupCampaignMediaTempFiles`).
4. Extension of the temp file: URL pathname extension, else extension of `name`, else from response `Content-Type`, else `.bin` (`:60-70`).
5. Failures (`CampaignMediaResolveError.failure`): `local_missing` (localPath given, file gone, no cloudUrl) ⇒ `err_media_local_file_missing` = **CFG20**; `download_failed` / `no_source` ⇒ `err_media_file_missing` = **CFG01** (`:17-39`). Engine reports it before any send (`CS:6767-6772`); both codes pause the campaign immediately and keep the data (CLAUDE.md V575). From V687 (applied 30/11) transient download errors (`fetch failed`, >60 s, 429/5xx) are reclassified in the DB as `err_engine_media_unreachable` (NET01-like: requeue, 4 in a row pauses); HTTP 403/404 stay CFG01 (`docs/ENGINE_V2_MEDIA_NETWORK_V687.md`). Legacy runner: pauses the campaign with the raw message (`CS:20521-20529`).

After resolution the workflow only ever receives **local file paths (or data: URIs)** in `vars.images`, `vars.commentImages`, `vars.commentImageBatches`, `vars.commentIterations[].images`, `vars.videoPath` (`CS:12891`, `12906-12907`, `12950`). The blocks cannot tell whether the file came from disk or from the cloud.

### 2.3 Does a cloud-only item (no `localPath`) run correctly?
The resolver and the variables are shared by all four cases, so the answer is the same code path for each:

- (a) group / timeline / page post attachments, images + video: **yes** – `resolveCampaignMediaForIndex` → `resolveMediaSelection` → resolver (`CS:20169-20196`, `20467-20489`). Type check runs on the resolved path only (`isImageOrVideoMediaSource('', path)`, `CS:12789`), so the **temp-file extension must be an image/video extension** (list in `src/shared/mediaTypes.ts:1-31`). R2 library URLs keep the original file name's extension (`mediaStorageService.ts:131-144`), so they pass. A URL without extension works only if `name` has an extension or the server returns a mapped `Content-Type` (`mediaTypes.ts:86-105`).
- (b) comment images (`extra.commentImages`): **yes** – same resolver (`CS:12843-12858`); pre-check `isCampaignMediaImageOrVideo(item)` needs `mimeType` starting `image/`/`video/` **or** an image/video extension in `localPath`/`cloudUrl`/`name` (`CS:20495-20498`), otherwise it throws "Media comment Facebook chỉ hỗ trợ ảnh hoặc video". Only one media per comment is used.
- (c) message attachments (`facebook_message_friend`, `facebook_message_uid`): **yes**, they are just `auto_campaigns.images` (`campaignUsesMessageMedia`, `CS:19893-19906`); for message_uid only when `enableMessage === true`.
- (d) page inbox messages (`facebook_page_to_message`): **yes**, same `images` path.

Evidence it is already used in production: CLAUDE.md records desktop campaigns whose media has `cloudUrl` (R2 `pub-…r2.dev`) and the V687 analysis of cloud download failures; the web app already has a media library API on the same table/bucket (`akaagentwebapp/apps/api/src/modules/aka-agent-control/aka-agent-control.media.ts`, routes `GET/POST …/media*`).

Limits specific to cloud-only items:
- 60 s total per file and whole-file buffering ⇒ large videos can fail on slow links; a locally-picked post video has no size cap on desktop (`localCampaignMedia.ts:182-189`) while the library caps uploads at 5 MB per image / 25 MB per other file (`types.ts:184-185`).
- Each target re-downloads every selected file (no cache).
- Page post in API mode: images only (`CS:12786-12788`). How the block uploads the local temp file to Graph: **CHƯA XÁC MINH** (block code in DB).
- Whether any block depends on the original file name (temp name is `campaign-media-…`): **CHƯA XÁC MINH**.

### 2.4 Media library storage
- Table `auto_media_files` (`provider, original_name, local_path, cloud_url, object_key, mime_type, size_bytes, staff_id, organization_id, is_delete`), plus `auto_media_groups`, `auto_media_group_items` (`src/main/data/repositories/mediaFileRepository.ts:278-312`, `484-505`). Listed per `staff_id`.
- Desktop uploads **directly to R2 (S3 API)** using `auto_system_settings` keys `media.storage.provider|endpoint_url|access_key_id|secret_access_key|bucket|public_base_url|key_prefix` (`mediaFileRepository.ts:38-46`), then inserts the row. Live: provider `r2`, public base `https://pub-bec1ba706d184317ac3746d87363c0a6.r2.dev`, prefix `aka-agent`, max 1,000 files per staff.
- `cloud_url = public_base_url + '/' + object_key`, `object_key = <prefix>/<ts>-<rand>-<sanitised original name>` (`mediaStorageService.ts:131-150`). The bucket URL is public (no signing), so any client can fetch by URL.
- Files are addressable from another client by row id (through the web API, which filters by `staff_id`) and by `cloud_url`. The campaign record stores the URL snapshot, not the id; deleting the library file later breaks campaigns that reference it (CFG01 on next run) – **CHƯA XÁC MINH** whether delete removes the R2 object or only soft-deletes the row.
- `local_path` is the path on the uploading machine (null for clipboard uploads, `mediaFileRepository.ts:265`, `792`). A desktop on another machine falls through to `cloudUrl` because `existsSync(localPath)` is false.

---

## 3. Page identity, pages / groups / friends / page-inbox customers

### 3.1 Run as Page (`runAsPage`)
- Supported actions only: `facebook_join_group`, `facebook_comment_seeding`, `facebook_comment_seeding_post`, `facebook_group_post`, `facebook_find_data_group`, `facebook_find_data_search` (`src/shared/facebookPageIdentity.ts:3-10`).
- Rules (`facebookPageIdentity.ts:20-31`): `runAsPage === true` requires non-empty `runAsPageUid` **and** `runAsPageName`, and `secondary_account_id` must be null.
- Creation: the form picks from the account's page list and stores uid + name. Validation `validateCampaignPageIdentity` (`src/main/data/repositories/facebookPageIdentityRepository.ts:5-16`) requires a non-deleted row in **Supabase `auto_account_contacts`** with `contact_type='page'`, same `account_id`, `uid === runAsPageUid` **and** `name === runAsPageName` (exact string match).
- The **runtime re-runs the same validation at unit open** (engine `CS:6379-6386` ⇒ CFG02 issue; legacy `CS:4615-4625` ⇒ campaign paused). So a web-created campaign fails if the page row is missing, soft-deleted, or the name differs by one character from the stored contact.
- At run time the workflow switches identity **by name** (`node switch … identityNameFromVars === 'runAsPageName'`, `facebookCampaignPageIdentity.ts:39`); variables passed: `runAsPage, runAsPageUid, runAsPageName, originalIdentityName, originalIdentityIsPage, pageIdentityReady, …` (`:147-159`). The workflow must contain the `page_identity_*` wrapper nodes (`:7-52`). The marker used to restore the original identity after a crash is a file on the running machine (`src/main/engineAdapters/facebook/identityMarker.ts`, read at `CS:6389`).

### 3.2 Where the lists are stored
| List | Storage | How it gets there |
|---|---|---|
| Pages the account manages | Supabase `auto_account_contacts`, `contact_type='page'` | desktop scan only: workflow "[Built-in] Facebook - Quét page quản lý" on `business.facebook.com/content_management` (`src/main/services/contactLoader.ts:69-73`, `101-105`), saved with `upsertContacts` (`:1997`). Needs the live browser session; can fail with the Business 2FA re-auth page (CLAUDE.md) |
| Joined groups | Supabase `auto_account_contacts`, `contact_type='group'` (`is_joined`, `requires_post_approval`) | desktop scan "[Built-in] Facebook - Quét group đã tham gia" (`contactLoader.ts:71`) |
| Friends | Supabase `auto_account_contacts`, `contact_type='person'` (`is_friend`) | desktop scan "[Built-in] Facebook - Quét danh sách bạn bè" (`contactLoader.ts:70`) |
| Page inbox customers | **local SQLite only**: `userData/local-data/aka_agent_local.db`, table `auto_account_contacts`, `contact_type='page_inbox_customer'` (`src/main/data/repositories/localAccountContactRepository.ts:17-19`, `30-34`, `54-71`); IPC routes this type to the local repo (`src/main/ipc/handlers/accountContactHandlers.ts:201-202`, `237-238`) | desktop Graph scan `loadPageInboxCustomers` (`contactLoader.ts:638`), contact = `{name, uid: customer PSID, extraData:{pageUid, pageName, conversationId, phone, lastMessageAt, messageHistory, messages…}}` (`contactLoader.ts:2401-2418`) |

So pages / groups / friends are readable by a web client from Supabase **after** the desktop has scanned them (the web cannot refresh them; `listContacts` at `src/main/data/repositories/accountContactRepository.ts:610`). Page-inbox customers are not in Supabase at all.

### 3.3 Rows of a page-inbox campaign
Built in the form from selected local contacts (`CampaignFormModal.tsx:9125-9163`): row = `{ name, uid: customer PSID, phone: extraData.phone, status:'chờ xử lý' }`; all rows must belong to one page; `extra.pageInboxPageUid/Name` come from the contacts' `extraData`. The runtime needs only those (`pageInboxPageUid`, `pageInboxPageName`, `targetUid`, `targetName`); it does not read the local SQLite during the run. A web-created page-inbox campaign is therefore runnable if the creator already knows PSIDs + page uid (e.g. from an export), but the web has no source for them today.

---

## 4. Create / update path of the desktop form

### 4.1 Sequence (form → IPC → repository)
1. `DB_CREATE_CAMPAIGN` (`src/main/ipc/handlers/campaignHandlers.ts:153-162`): `assertCampaignContentSyntax` (desktop-side guard, not in DB) → `createCampaign` → `registerCampaignRepeat` (RPC `aka_agent_campaign_repeat_sync_v1`, `src/main/data/repositories/campaignRepeatRepository.ts:61`).
2. `createCampaign` (`CR:2145-2233`) checks, all **in app code**: action allowed by package (`ensureCurrentUserCanUseCampaignAction`), account exists and is usable, secondary account rules (`CR:2083-2143`), clamps `actionLimits.dailyLimit` and `byActionCode[*].dailyLimit` to the package ceiling (`CR:549-578`), `validateCampaignPageIdentity`, advanced-content contract, content-group selection, data-group mode rules. Then a plain PostgREST `INSERT` into `auto_campaigns` with: `name, action_id, account_id, secondary_account_id, status, schedule, original_schedule, schedule_type, schedule_end_date, daily_stop_time, schedule_days, schedule_week_days, continue_next_day, refresh_data, [parallel_run_enabled], content, extra_settings, images, log:'', note, data_target_source_mode, data_group_id, provisioning_state ('ready' for direct, 'staged' for data_group), creation_bundle_id, creation_bundle_child_index, staff_id, organization_id` (`CR:2194-2223`).
3. The form creates the campaign as `'tạm dừng'` first, writes rows, then sets the final status (`CampaignFormModal.tsx:8195-8211`). One campaign **per selected account** (rows split or shared per `accountChunks`, `CampaignFormModal.tsx:6979`).
4. Rows: direct PostgREST insert into `auto_campaign_input_data` with `campaign_id, input_id, name, phone, phone_carrier, uid, email, info1..5, content, status, note, schedule, [content_rotation_indexes]` (`CR:5381-5399`, `5545-5568`). No RPC. "Thêm data" later (`addCampaignInputDataRows`, `CR:5929`) refuses while the campaign is `'đang chạy'`, dedups in app code, and can reopen a `'hoàn thành'` campaign (`CR:2751-2774`).
5. Data-group source: RPCs `aka_agent_create_campaign_creation_bundle`, `aka_agent_bind_campaign_data_group_source`, `aka_agent_snapshot_data_group_to_direct_campaign` (`src/main/data/repositories/dataGroupRepository.ts:684`, `718`, `1026`). Only campaigns that belong to the bundle pass the bundle id (`CampaignFormModal.tsx:8196-8201`); otherwise DB error `campaign_creation_bundle_child_invalid`.
6. Update (`CR:2408-2566`): requires status `'tạm dừng'` + matching `updated_at` when called from the edit form (`CR:2531-2532`), plus an `editVersion` hash over config columns (`src/main/data/campaignEditVersion.ts:5-11`); sets `updated_at` from the client clock (`CR:2488`).

### 4.2 Live DB triggers (production, read 30/11)
`auto_campaigns`:
- `aaa_desktop_parent_ownership` (BEFORE INSERT/UPDATE/DELETE → `private.aka_agent_guard_parent_ownership`): when the request carries a desktop staff scope, enforces `staff_id` = caller, `organization_id` = caller's org, account ownership. **When there is no staff scope (service_role) it returns immediately** – a service-role writer gets no ownership validation.
- `app_access_guard_campaign_claim` (BEFORE INSERT/UPDATE of status/account/tokens): for organisations with separated app access, raises `app_access_denied` unless staff and account are allowed for `akaAgent`.
- `auto_validate_campaign_send_exclusion` (BEFORE INSERT/UPDATE OF extra_settings, account_id, staff_id, organization_id): validates `extra.zaloSendExclusionsByAccountId` (Zalo). Effect on a Facebook record without that key: **CHƯA XÁC MINH** (expected none).
- `aka_agent_clear_campaign_runtime_claim_metadata`, `trg_aka_agent_set_campaign_completed_at` (BEFORE UPDATE OF status), `trg_aka_agent_guard_campaign_data_group_identity` (BEFORE UPDATE OF data_target_source_mode, data_group_id), `trg_aka_agent_close_terminal_campaign_data_group_source`, `facebook_random_finalize_on_release`, `app_access_finish_stops`, `trg_aka_agent_notify_campaign_status`, `trg_aka_agent_uid_account_release` (account change), `trg_auto_table_log` (config change log), Zalo tag-sync triggers (only `zalo_message_friend`). `trg_aka_agent_enqueue_campaign_completed_email` is disabled.
- No trigger sets `updated_at`, `original_schedule`, `provisioning_state` or validates `action_id` vs account platform.

`auto_campaign_input_data`:
- `trg_aka_agent_stamp_campaign_input_semantic_type` (BEFORE INSERT): fills `data_type_category_item_id` when NULL **only if the action has exactly one active mapping** in `auto_campaign_action_data_types`. Live mappings: single type for every FB action except `facebook_comment_seeding` (3 types: group/page/person ⇒ stays NULL, same as desktop today) and `facebook_timeline_post` / `facebook_newsfeed_interaction` (no rows). A supplied id must be a valid data-type item (`invalid_data_type_category_item`) and is immutable afterwards.
- `trg_aka_agent_guard_canonical_campaign_input_payload` (BEFORE UPDATE), `trg_aka_agent_reserve_automation_data_group_input` (AFTER INSERT when `auto_automation_detail_id` set).
- Unique indexes: `(campaign_id, canonical_target_key)` where key not null; `(campaign_id, control_append_idempotency_key, control_append_row_index)`.
- `status` CHECK: `'chờ xử lý' | 'tạm dừng' | 'đang chạy' | 'hoàn thành'`.

### 4.3 Things the desktop does that a third-party writer can forget
- `staff_id` + `organization_id` on the campaign equal to the **account's** staff/org and to the staff who will run the desktop (scheduler and claim both filter on it).
- `status`: create paused, insert rows, then flip to `'chờ xử lý'` (otherwise the scheduler may claim a campaign with a partial row set within its 30 s tick).
- `schedule` (non-null, otherwise never due) and `original_schedule` (= schedule).
- `provisioning_state='ready'`, `data_target_source_mode='direct'` (DB defaults are fine).
- `extra_settings.actionLimits` in the desktop shape, with daily limits clamped to the package ceiling (the runtime also caps: `getActionLimitConfig` `CS:11462-11472`; engine DB-side cap **CHƯA XÁC MINH**).
- `images` / `commentImages` as snapshots with usable `cloudUrl` + `name`/`mimeType`.
- `runAsPageName` copied verbatim from the contact row.
- Repeat registration RPC `aka_agent_campaign_repeat_sync_v1` after create/update when `repeatAfterCompletionEnabled` (the DB sweeper only considers registered campaigns; `docs/CAMPAIGN_REPEAT_V561.md:61`).
- Content syntax guard (`src/shared/contentSyntax.ts`) – desktop/API-side only.
- `updated_at = now()` on every edit.
- Row columns `canonical_target_key`, `control_append_idempotency_key`, `control_append_row_index`: **not set by the desktop's direct inserts** (not in the insert payload type, `CR:5381-5399`); they are written by RPC paths (web `add_control_campaign_input_rows`, data-group reserve). A writer that sets `canonical_target_key` gets DB-level dedup per campaign; one that does not must dedup itself. `input_type`: no such column exists (live schema). `flatform_type`: not a campaign column.
- No in-DB dedup of direct rows: the desktop dedups in app code (`src/shared/campaignAppendData.ts`).

---

## 5. How the desktop notices records written by another client

### 5.1 Runtime
- Scheduler tick every 30 s (`CS:2025`): `getEligibleAccounts` (accounts of the logged-in staff, `src/main/data/repositories/accountRepository.ts:1035-1054`) then one query for due campaigns (`getPendingCampaignsForAccounts`, `CR:3625-3662`; per-account fallback `CR:3589-3614`): `staff_id = me`, `status='chờ xử lý'`, `is_delete=false`, `provisioning_state='ready'`, `schedule <= now`, `daily_stop_time` null or later than now, not during 23:59. No realtime subscription; a new record is picked up at the next tick after it becomes due.
- Renderer list: polling by `useDesktopUiPolling` (`src/renderer/src/hooks/useDesktopUiPolling.ts`), plus one re-read of accounts on window focus (V461 doc "Desktop"). The running of campaigns does not depend on the renderer list.

### 5.2 Local caches keyed by campaign / catalog
- Engine catalog (`auto_engine_workflows`, steps): 5 min TTL (`src/main/data/repositories/facebookEngineRepository.ts:11`, `48-49`); Facebook runtime settings (`facebook.max_comments`, error signs…) cached ~10 min and frozen per unit (CLAUDE.md).
- `engine.facebook` flag: read once at login (`src/main/data/repositories/authRepository.ts:187`).
- Per-campaign in-RAM state: failed-run latch for an account (`failedCampaignRuns`), pre-claim limit skips, engine observations, content media paths, page identity object (`facebookPageIdentities`), content-preparation set (`CS:6398`). None of these is keyed on record content; a newly created campaign has no cached state.
- Workflow and blocks are loaded at unit open (CLAUDE.md V616 note), so the whole unit runs with the workflow version loaded then.

### 5.3 Editing while a run is in progress
Desktop behaviour today:
- Engine path: config (`extra_settings`, `content`, `images`) is fixed for the unit; an edit applies from the next unit. Pause is observed by the next DB claim (`campaign_paused`, live claim source) i.e. after the current target.
- The runtime writes `extra_settings` back from its in-memory copy for `sourceLinkIndex`, `postBumpRotationIndex`, `postBumpCreatedCampaignIdsByAccount` (§1.5) – can clobber a concurrent edit.
- The desktop editor itself only edits a paused campaign with optimistic checks (§4.1 step 6).

Guard rules the web already applies to Zalo Desktop campaigns (V461, `docs/WEB_DESKTOP_ACCOUNTS_V461.md:92-110`; live function sources):
- `aka_agent_control_set_desktop_campaign_status`: pause writes `'tạm dừng'` immediately and never touches the lease; `pause_pending=true` when the run is alive (desktop stops after the current target). Resume only from `'tạm dừng'` and only when there is no claim/unit lease (`runtime_busy` otherwise). `invalid_transition` for pause from `'hoàn thành'`/`'lỗi'`. Each change appends one history line.
- `update_control_campaign_atomic`: optimistic lock `p_expected_updated_at` vs `updated_at`; rejects when status is `'đang chạy'`; may not move the campaign between runtime classes when changing account; sets `updated_at = now()`.
- `add_control_campaign_input_rows`: idempotency key + row index; rejects while `'đang chạy'`; status only `'chờ xử lý'`/`'tạm dừng'`.
- `delete_control_campaign_atomic`: refuses with `campaign_running` while running or while `runtime_claim_token`/`runtime_unit_token` exists (an orphan lease of a deleted campaign closes the daily-maintenance gate for the whole staff).
- Whether the update RPC also checks engine leases (`auto_engine_leases`) besides status: **CHƯA XÁC MINH** (not seen in the grep of its source).

### 5.4 V476: which RPCs accept the `facebook` token (`docs/WEB_FACEBOOK_CAMPAIGNS_V476.md:13-27`)
Accept Facebook: `aka_agent_control_campaign_page` (read), `aka_agent_control_account_snapshot` (read, + `desktopPresence`), `aka_agent_control_desktop_activity` (progress), `aka_agent_control_set_desktop_campaign_status` (pause/resume), `delete_control_campaign_atomic`, `aka_agent_authenticate_control_session` (`capabilities.facebook` = product 3 or 10 not expired; policy `web.facebook_campaigns`). Unchanged readers that already work: `aka_agent_control_campaign_logs`, `aka_agent_list_campaign_details_page_v2`, `aka_agent_list_campaign_input_data_page_v2`/`_by_ids`, `aka_agent_control_campaign_progress`.

Still reject Facebook (doc line 5 and live sources): `create_control_campaign` / `create_control_campaign_v2` (account platform must be `sms` or `zalo`; `action.flatform_type IN ('zalo','sms')` ⇒ `control_account_not_found` / `control_action_not_allowed`), `update_control_campaign_atomic` (accounts limited to `sms`/`zalo`), `add_control_campaign_input_rows` (same), `update_control_campaign_input_statuses_atomic` (`invalid_owner`).

Live policy: `web.facebook_campaigns` = `{"enabled":true,"organizationIds":[1],"facebookOnlyLogin":false}` (only organisation 1).

---

## 6. Child campaigns

| Mechanism | Who creates the child | What the creator of the parent must write |
|---|---|---|
| Find-data → target campaigns | the form (or the user picks existing ones); **links are not written by the form**: rows in `auto_campaign_data_links` are created/updated by `aka_agent_find_data_push_v1` at push time from the parent's `extra_settings` (migration V608 back-filled existing ones) (`docs/FIND_DATA_PUSH_LINKS_V608.md:29-48`) | `isFind*` flag true **and** the matching id array (`findUidTargetCampaignIds` → `facebook_message_uid`; `findPostLinkTargetCampaignIds` → `facebook_comment_seeding_post`; `findFacebookGroupPost/Comment/JoinTargetCampaignIds`; `findPhoneZaloMessagePhoneTargetCampaignIds`; `findZaloGroupLinkJoinTargetCampaignIds`). Target must exist, same staff/org, not deleted, right action for the rule (`auto_campaign_data_link_rules`), accept the data type, and **not** run from a data group; otherwise the link becomes `blocked` and the user sees a ⚠️ line (`CS:14823-14912`). The push RPC is desktop-session only |
| Find-data → data groups | nobody (existing groups) | `extra.findDataTargetDataGroups[kind] = {groupId, groupName}`; admin kinds only with `isFindFacebookGroupAdmins` (`CS:15203-15222`). Uses `aka_agent_ingest_data_group` kind `scan` |
| Post bump ("Up tin cho chiến dịch …") | **the runtime**, on the first successful non-pending group post, when `postBumpMode='create'` (`createPostBumpTargetCampaign`, `CS:16857-16907`): one `facebook_comment_seeding_post` campaign per account in `postBumpAccountIds`, name `Up tin cho chiến dịch <parent name> - <account name>`, daily, `continueNextDay`, comment content = `postBumpContent`, limits 1000/day, sleep 30 s. Id map stored back in `postBumpCreatedCampaignIdsByAccount` | `enablePostBump`, `postBumpMode`, and either `postBumpAccountIds` + `postBumpContent` (create) or `postBumpTargetCampaignIds` (select: existing `facebook_comment_seeding_post` campaigns, `CS:16762-16779`), plus count/delays. Rows added to the child: `uid = post URL`, `schedule`, `content_rotation_indexes` (`CS:16725-16732`). Children are recognised by action + **name prefix** `Up tin cho chiến dịch ` (`src/shared/postBumpContent.ts:21`, `36-39`) |
| Group-post share to joined groups | no child campaign; consumes other pending rows of the same campaign | rows need unique non-empty `name` (`CS:9917-9940`) |
| Native share of a post into groups | no child | `groupPostShareFromPost`, `sourceLinks` (post URLs) |
| Suggested friends (message UID) | runtime inserts rows into the same campaign | `useSuggestedFriends`, `suggestedFriendsCount`, zero rows |

---

## 7. Account-side requirements

- Account row: `staff_id` = logged-in staff, `is_active`, not deleted, allowed by package/capabilities (`accountRepository.ts:1035-1054`).
- `auto_accounts.status` must be `'chờ xử lý'` (`CS:2122-2125`); `'tạm dừng'` ⇒ wait note "Tài khoản đang tạm dừng".
- `login_status` must be `'đã đăng nhập'`; `'checkpoint'` ⇒ "Tài khoản đang bị Facebook yêu cầu xác minh (checkpoint)", anything else ⇒ "Tài khoản chưa đăng nhập" (`CS:2125-2133`). The engine claim checks it again (`account_logged_out`).
- **Browser tab must be open on the desktop**: all Facebook campaigns are browser campaigns (`isBrowserlessCampaign` covers only Zalo API actions and email, `CS:9798-9812`); if `WebviewRegistry.isRegistered(account.id)` is false the tick logs `⚠️ Tài khoản "<name>" chưa mở tab trình duyệt. Bỏ qua.` and, once the campaign is overdue by `campaign.wait_note_minutes` (10 live), writes campaign note `Tài khoản chưa mở tab trình duyệt` (`CS:2146-2154`, `6580-6595`). "Lý do đang chờ" answers `Tài khoản chưa mở tab trình duyệt. Vui lòng mở trình duyệt của tài khoản.` (`CS:1352`). On the web: account snapshot `reason: 'browser_tab_closed'` and `desktopPresence` (app on/off, `blocked_daily_maintenance`) from the 30 s heartbeat (`docs/WEB_FACEBOOK_CAMPAIGNS_V476.md:92-97`); the campaign simply stays `'chờ xử lý'`. If the desktop app is closed nothing runs and nothing is written.
- Automation itself runs in a hidden background window sharing the account's session partition (`getAutomationPage`, `CS:17127-17134`), not in the visible tab.
- Engine flag: `auto_system_settings.engine.facebook` (live `{"mode":"all"}`), read at login; claim re-checks per org (`aka_agent_engine_facebook_org_enabled`). Desktop < 9.9.0 or flag off ⇒ legacy runner.
- "Chạy ngẫu nhiên" accounts (`auto_accounts.facebook_random_run_enabled`): engine refuses (`random_run`, `registry.ts:217`); the legacy random queue picks among **all** pending Facebook campaigns of the account (`getPendingCampaignsForRandomAi`, `CR:3664-3698`) and decides order/quantity itself, so a web-created campaign on such an account does not run on its schedule in the usual way.
- Packages: Facebook actions need product 3 or 10 (either enables both features, `src/main/data/repositories/entitlementRepository.ts:154-183`); claim checks `product_id IN (3,10)` (live). Daily ceilings per action come from the package and cap campaign/group limits. Concurrent Facebook browser accounts are limited (`getBrowserRunLimits`, `campaignPendingReasonService.ts:179-186`).
- `org_staff.use_test_workflow`: legacy runner and suggested-friends step use `auto_campaign_actions.test_workflow_id` (`CS:11074-11084`). The engine path takes the workflow from the engine catalog (`CS:6356-6357`); whether it honours the test flag: **CHƯA XÁC MINH** (no reference found in `openFacebookEngineUnit`).
- Daily maintenance gate, sleep guard, device binding apply to the whole staff (CLAUDE.md), independent of who created the campaign.

---

## 8. Risks: how a web-created Facebook campaign can differ or break

1. **No supported write path.** All web create/update/add-row RPCs reject Facebook (§5.4). A direct service-role insert bypasses `aaa_desktop_parent_ownership` (no staff scope) and every app-side check in `createCampaign` (§4.1): package gating, secondary-account rules, page identity, daily-limit clamp, advanced-content contract, content syntax.
2. **Owner mismatch ⇒ never runs, silently.** Scheduler and claim filter on `staff_id` of the logged-in desktop staff and on the account's staff; a campaign whose `staff_id`/`organization_id` differs from the account's is never listed.
3. **Partial record visible to the scheduler.** Inserting with `'chờ xử lý'` + due `schedule` before rows exist lets the 30 s tick claim it; with zero rows most actions complete immediately (`'hoàn thành'`), and `facebook_message_uid` with `useSuggestedFriends` would start scraping suggestions.
4. **`enableMessage` ambiguity** for `facebook_message_uid`: missing key = "send" for the engine claim plan but "don't send / no content" in `buildVariablesV2` (§1.3).
5. **Media**: items without `cloudUrl` and with a `localPath` from another machine ⇒ CFG20, campaign paused. Cloud URL returning 403/404 ⇒ CFG01 pause. URL/name without a recognised extension and no usable `Content-Type` ⇒ "Media Facebook chỉ hỗ trợ ảnh hoặc video". Large video ⇒ 60 s timeout, re-downloaded per target. `postAsReels` needs exactly one video. Page post API mode: images only. `imageOption` missing ⇒ `'all'` (every image attached to every post).
6. **Run as Page**: `runAsPageName` must equal the scanned contact name exactly and the page row must still exist at run time; the page list only exists after a desktop scan. Using an unsupported action or a secondary account with `runAsPage` ⇒ CFG02 at unit open.
7. **Page inbox**: PSIDs and page uid exist only in the desktop's local SQLite; the web cannot build this campaign from Supabase data.
8. **Lists go stale / empty**: groups, friends, pages in `auto_account_contacts` are only as fresh as the last desktop scan; `skipPostIfGroupRequiresApproval` and the form's group picker depend on them.
9. **Row shape**: wrong field (keyword must be in `uid` for search; page uid in `uid` + page name in `name` for page post; group `name` needed for share-to-joined-groups and readable logs). Duplicate rows are not rejected by the DB unless `canonical_target_key` is supplied. `facebook_comment_seeding` rows keep `data_type_category_item_id` NULL unless the writer sets it.
10. **Limits**: `actionLimits` in another shape (or missing `enabledActionCodes`) changes which actions are quota-checked (`registry.ts:170-173`); values above the package ceiling are capped at run time, so what the web shows can differ from what runs. Missing `sleepBetweenActions` ⇒ 0 s between targets unless the account group sets one.
11. **Comment counts** above `facebook.max_comments` (20) are silently capped; `commentImageOption` typos are treated as `'all'`.
12. **Schedule**: null `schedule` ⇒ never due; weekly/monthly without end date (desktop form forbids it); `multiDailyTimeSlots` as array vs string (works on current code/DB, but an older desktop + pre-V585 logic differed); `daily_stop_time` format `HH:mm[:ss]` Vietnam time.
13. **Repeat after completion** not registered (`aka_agent_campaign_repeat_sync_v1`) ⇒ the DB sweeper ignores it; the desktop's own decide RPC behaviour without registration: **CHƯA XÁC MINH**.
14. **Find-data targets**: ids pointing at deleted / wrong-action / data-group-mode campaigns are blocked at push time (⚠️ once per hour), data is not delivered. Child campaigns created by the web for this purpose have the same owner/shape requirements.
15. **Post-bump**: `postBumpMode='create'` makes the desktop create extra campaigns under the same staff at run time (the web list must expect them). A web-created `facebook_comment_seeding_post` campaign whose name starts with `Up tin cho chiến dịch ` is treated as a bump child by maintenance logic.
16. **Concurrent edits**: no `updated_at` trigger; the desktop runtime rewrites whole `extra_settings` for cursors during a run and keeps the unit's config in memory, so a web edit during a run can be lost or applied only from the next unit. Edits should follow the V461 rules (paused + optimistic lock + no lease).
17. **Deleting / pausing**: deleting a campaign that still holds a claim/unit lease blocks daily maintenance for the whole staff (must go through `delete_control_campaign_atomic`); resume must respect `runtime_busy`.
18. **Old desktops / random-run accounts / test-workflow staff** run the legacy runner or a different workflow, where outcomes (pause on error, history rows) differ from engine v2 for the same record.
19. **Organisations with separated app access**: insert can fail with `app_access_denied` (`app_access_guard_campaign_claim`).
20. **Nothing happens when the desktop is off or the account's tab is closed**: the web must surface `desktopPresence` / `browser_tab_closed`, otherwise a created campaign just sits in `'chờ xử lý'` (a note appears only after the desktop is running and the campaign is 10 minutes overdue).

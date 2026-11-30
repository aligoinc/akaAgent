# Desktop form for Facebook campaigns: inventory (read-only research, 30/11/2026)

Repo: `/home/user/akaAgent` (nothing edited, nothing built). One production read: `select ... from auto_campaign_actions where flatform_type='facebook'` on project `cgjbsmqtfhqvttudyjzq` (read-only) to get the display names.

Path shorthands used in citations:

- `F` = `src/renderer/src/components/CampaignPanels/CampaignFormModal.tsx` (18,745 lines; the form)
- `T` = `src/shared/types.ts`
- `D` = `src/shared/campaignActionDescriptors.ts`
- `H` = `src/main/ipc/handlers/campaignHandlers.ts`
- `R` = `src/main/data/repositories/campaignRepository.ts`
- `P` = `src/preload/index.ts`
- `E` = `src/renderer/src/utils/entitlements.ts`

Anything marked **CHƯA XÁC MINH** was not read directly.

---

## 1. Facebook action ids, names, picker

### 1.1 The 13 types (names come from DB `auto_campaign_actions.name`, not from code)

Form renders `a.name` in the "Hành động *" select (F:16592-16607). Names below read from production 30/11/2026; all 13 `is_active=true`, `allow_parallel_run=false`, `show_staff_delivery_cooldown=false`.

| action id | DB name | allow_multiple_accounts | allow_secondary_account | limit_check_action_codes | workflow_id |
|---|---|---|---|---|---|
| `facebook_group_post` | Facebook - Đăng bài vào group | true | **true** | fb_post_group, fb_comment | 1 |
| `facebook_timeline_post` | Facebook - Đăng bài lên trang cá nhân | true | false | (none) | 2 |
| `facebook_page_post` | Facebook - Đăng bài lên fanpage | true | false | fb_post_page | 226 |
| `facebook_message_friend` | Facebook - Nhắn tin đến bạn bè | true | false | fb_message_friend | 3 |
| `facebook_message_uid` | Facebook - Nhắn tin & Kết bạn đến UID | true | **true** | fb_message_stranger, fb_add_friend | 208 |
| `facebook_page_to_message` | Facebook - Gửi tin nhắn đến khách hàng từng inbox với page | **false** | false | fb_message_page_inbox_customer | 227 |
| `facebook_comment_seeding` | Facebook - Comment seeding vào danh sách group/page/profile | true | false | fb_comment | 157 |
| `facebook_comment_seeding_post` | Facebook - Comment seeding vào danh sách bài post | true | false | fb_comment | 207 |
| `facebook_newsfeed_interaction` | Facebook - Lướt newsfeed và tương tác | true | false | (none) | 238 |
| `facebook_join_group` | Facebook - Tham gia vào group | true | false | fb_join_group | 284 |
| `facebook_group_invite` | Facebook - Mời vào group | **false** | false | fb_group_invite | 304 |
| `facebook_find_data_group` | Facebook - Tìm kiếm data trong group | true | false | (none) | 206 |
| `facebook_find_data_search` | Facebook - Tìm kiếm data bằng search | true | false | (none) | 239 |

`CampaignAction` shape: T:377-397 (`flatformType` is spelled with "fl" everywhere, DB column `flatform_type`). Constants for ids: D:11-19; find-data ids F:772-773.

Action codes each type actually runs (used for limits cards, "enabledActionCodes"): `getDefaultCampaignActionDescriptors` D:197-304. group_post → fb_post_group (+fb_comment when `enableComment`, +fb_like_post when `enablePostLike`); timeline_post → fb_post_my_profile; page_post → fb_post_page; message_friend → fb_message_friend; page_to_message → fb_message_page_inbox_customer; message_uid → fb_message_stranger (when `enableMessage !== false`) + fb_add_friend (when `enableAddFriend`); comment_seeding(_post) → fb_comment (+fb_like_post); newsfeed → fb_like_post / fb_comment when configured (D:39-49); join_group → fb_join_group; group_invite → fb_group_invite; find-data types → none. Vietnamese action names: D:51-82.

### 1.2 Picker: grouping, order, visibility, gating

- Platform buttons, fixed order Facebook, Zalo, Email, SMS, Website (F:234-248); `renderActionPlatformSwitcher` F:3259-3282. Within a platform the select is sorted by name with `localeCompare('vi')`, then id (F:260-272).
- "Hiển thị loại chiến dịch": `displayedCampaignActions` drops ids in `snapshot.hiddenActionIds` (per organization) but always keeps the currently selected id; when editing a saved campaign all available actions are shown (F:2973-2976). Contract: `src/shared/campaignTypeVisibility.ts:1-48`, IPC `settings:campaign-type-visibility:get|patch` (`campaignTypeVisibility.ts:18-21`). Presentation-only (comment at `campaignTypeVisibility.ts:50`).
- Entitlement gating: `availableCampaignActions = campaignActions.filter(canUseCampaignAction)` (F:2966-2972). `canUseCampaignAction` (E:147-159): `facebook_page_post` and `facebook_page_to_message` need `facebookFanpage` (E:26-29, E:157); all other FB types need `facebookCore`.
- Products: core = product 3, fanpage = product 10 (`src/shared/authProductCatalog.ts:10-11`). **But the renderer merges them**: `normalizeEntitlements` sets both `facebookCore` and `facebookFanpage` to true when either is present (E:67-100). So in the form, any Facebook product shows all 13 types. The main process keeps a separate check: page contacts (`page`, `page_inbox_customer`) require `ensureCurrentUserFeatureActive('facebookFanpage')` (`src/main/ipc/handlers/accountContactHandlers.ts:24-27`), and `createCampaign` calls `ensureCurrentUserCanUseCampaignAction` (R:2147). Which product ids map to the `facebookFanpage` feature in main (`AUTH_PRODUCTS_BY_FEATURE`): **CHƯA XÁC MINH**.
- Daily-limit cap per feature from the entitlement snapshot: E:186-202; main clamps on save (`clampCampaignExtraSettingsDailyLimits`, R:2162).
- Props that lock the picker: `lockedActionId`, `cloneFromId`, `savedDraft`, `draftMode` (F:447-469).

---

## 2. Form structure

### 2.1 Sections (stepper) in actual JSX render order (F:16571-18506)

1. `general` "Cài đặt chung" (F:16571-16764)
2. `actionOptions` "Tuỳ chọn hành động" (F:16768+; only message_uid and group_invite, F:2738)
3. Find-data config, rendered as the `content` step titled "Cấu hình tìm kiếm" (F:3815-3848, F:11576-11771)
4. `findDataConditions` "Điều kiện chạy" (F:13138-13373)
5. `newsfeedSettings` (F:9447-9576; step def F:1095-1109)
6. `dataTargetSource` "Cách thêm data vào chiến dịch" (F:16937-17003), then "Chọn data bằng cách chọn nhóm" (F:17032-17102)
7. `details` "Danh sách data" (title changes per type) (F:17105-17598)
8. `foundDataHandling` "Xử lý data tìm được" (F:12695-13042)
9. `commentPostSearch` "Điều kiện tìm kiếm bài post" (F:17636-17675 region)
10. `pagePostMethod` "Phương thức đăng" (F:11336-11357)
11. Send-exclusion cards: **never for Facebook** (`SEND_EXCLUSION_ACTIONS` is Zalo-only, `src/shared/campaignSendExclusion.ts:48-51`; F:2534, F:17703-17731)
12. `content` "Nội dung" (F:17746+; options F:13881-14279)
13. `groupComment` "Kiêm comment" (F:13716-13854)
14. `postBump` "Kiêm up tin" (F:13375-13547, toggle F:13856-13879)
15. `schedule` "Lịch chạy" (F:17911-18160)
16. `limits` "Giới hạn hành động" (F:18162-18255)
17. `facebookRestBrowse` "Facebook: Kiêm nghỉ và lướt Facebook" (F:18257-18271)
18. `deliveryCooldown` "Kiểm tra trùng lặp" (F:18273-18344)
19. `extra` "Cài đặt thêm" (F:18346-18455)
20. `externalSms` (Zalo only, not FB)
21. `resultGroups` (title from `campaignResultGroupsWording`, `src/shared/campaignResultGroups.ts:212-218`) (F:18482-18514)

Step definitions: F:1635-1775. Step list built per type: F:3724-4004. Footer buttons "Lưu nháp", "Lưu chiến dịch" / "Tạo chiến dịch" / "Thử lại hoàn tất" / "Chọn chiến dịch tạm" (F:18515-18531).

### 2.2 Sections per action id

Legend: G general, AO action options, FC find config, FCond find conditions, NF newsfeed, DS data source choice, Dt details, FH found-data handling, CPS comment post search, PPM page post method, C content, GC kiêm comment, PB kiêm up tin, S schedule, L limits, RB rest browse, DC delivery cooldown, X extra, RG result groups.

| action id | sections shown (in order) | source |
|---|---|---|
| timeline_post | G, C (basic / nâng cao / nhóm mẫu / "Copy nguồn nội dung", Reels, phông nền), S, L | F:3724-3737; no details (`SIMPLE_CAMPAIGN_ACTIONS` F:763-766) |
| newsfeed_interaction | G, NF, S, L | F:3727-3732 |
| page_post | G, [DS], Dt "Danh sách fanpage", PPM, C, S, L, DC | F:3738-3752 |
| group_post | G, [DS], Dt, C (+ "Nội dung từ bài viết nguồn"), GC, PB, S, L, RB, DC, X, RG | F:3964-3987; GC and PB hidden in native-share or anonymous mode |
| message_friend | G, [DS], Dt "Danh sách bạn bè", C "Nội dung tin nhắn", S, L, DC, RG | F:3871-3963 |
| message_uid | G, AO, [DS], Dt "Danh sách UID" (hidden when "đề xuất của Facebook" on a new campaign, F:2705-2707), C (hidden when `enableMessage` off), S, L, RB, DC (only when `enableMessage !== false`), RG | F:3871-3963, F:10115-10171 |
| page_to_message | G, Dt "Danh sách khách inbox Page", C, S, L, DC, RG | F:3871-3963; single account (DB `allow_multiple_accounts=false`); not in data-group list (T:1085-1099) |
| comment_seeding | G, [DS], Dt "Danh sách group/page/profile", CPS, C (comment content + comment media), S, L (+ "Số bài cần comment trên mỗi group/page/profile"), RB, X ("Like bài post khi comment"), RG | F:3753-3802 |
| comment_seeding_post | G, [DS], Dt "Danh sách bài post", C, S, L, X, RG | F:3753-3802 |
| join_group | G, [DS], Dt "Danh sách group Facebook", S, L, RG | F:3860-3870 |
| group_invite | G, AO ("Group nhận lời mời"), [DS], Dt (friends to invite), S, L, RG | default branch F:3988; AO F:10714-10885; content hidden (`canShowContentSection` F:2817-2831). Exact step list of the default branch: **CHƯA XÁC MINH** in detail |
| find_data_group | G, FC, FCond, [DS], Dt "Danh sách group", FH, S, L | F:3815-3848 |
| find_data_search | G, FC, FCond, [DS], Dt "Danh sách từ khóa", FH, S, L | F:3815-3848 |

Notes:
- `[DS]` appears only when the type supports Nhóm data and is not a "simple" type (F:3990-4001). Supported FB ids: group_post, join_group, message_uid, find_data_group, find_data_search, comment_seeding, comment_seeding_post, message_friend, group_invite, page_post (T:1085-1099). Other conditions inside `canUseDataGroupSource`: **CHƯA XÁC MINH**.
- RB only for group_post, comment_seeding, message_uid (`src/shared/facebookRestBrowse.ts:14-16`).
- DC only for group_post, page_post, message_friend, page_to_message, and message_uid with messaging on (`src/shared/campaignDeliveryCooldown.ts:7-35`).
- RG for 8 FB types: message_uid, message_friend, group_invite, page_to_message, group_post, join_group, comment_seeding_post, comment_seeding (`src/shared/campaignResultGroups.ts:49-53`). Not for timeline/page post, newsfeed, find-data.
- `showFindDataSourceSection = false` (F:2775): the old "source campaigns" section is hidden.
- `CampaignAgentFormModal.tsx` (18,870 lines) is a near-copy with its own `ALL_STEPS` (line 1580), `buildCampaignSaveBundleItems` (6323), `handleSave` (6939), `FIND_DATA_GROUP_DESTINATION_CONFIG` (744). Step titles differ only by two entries ("Danh sách từ khoá", "Thông tin lấy thêm"). Every form change has to be made twice on Desktop.

---

## 3. Fields per section

Persisted location: "col" = `auto_campaigns` column (mapping R:2196-2222), "xs" = key inside `extra_settings`. Payload builder: `buildCampaignSaveBundleItems` F:6413-6985 (top-level keys F:6665-6687, F:6977; extraSettings F:6689-6975). Validation: `handleSave` F:7031-7897. Type of every xs key: T:569-791.

### 3.1 General (F:16571-16764)

| Label | formData key | Persisted | Default | Validation / message | Types |
|---|---|---|---|---|---|
| Hành động * | `actionId` | col `action_id` | none (or `lockedActionId`) | "Vui lòng nhập Tên, Hành động và Tài khoản." (F:7092) | all |
| Tài khoản / Tài khoản chính * (picker grouped by account group + "Chưa có nhóm", "Chọn tất cả" / "Bỏ chọn tất cả") | `accountIds[]` | col `account_id`, **one campaign per account** | `initialAccountIds` | same message; "Tài khoản đã chọn không còn khả dụng. Vui lòng chọn lại tài khoản." (F:7127); "Hành động chiến dịch này chỉ hỗ trợ chọn 1 tài khoản." (F:7153); "Tài khoản đã chọn không đúng nền tảng của chiến dịch." (F:7213); "Tính năng này chưa được kích hoạt hoặc đã hết hạn." (F:7148) | all; single-select when `allowMultipleAccounts=false`, run-as-Page, editing a saved campaign, or a secondary account is set (F:3017, F:3103-3107) |
| Chạy bằng Page (switch) | `runAsPage` | xs `runAsPage` | false | `validateFacebookPageIdentitySettings` (`src/shared/facebookPageIdentity.ts:20-31`): "Hành động này không hỗ trợ chạy bằng Page." / "Chạy bằng Page không sử dụng tài khoản phụ." / "Vui lòng chọn Page để chạy chiến dịch."; on save the page list is re-read: "Page đã chọn không còn trong danh sách của tài khoản. Vui lòng tải lại và chọn Page." (F:7158-7169) | join_group, comment_seeding, comment_seeding_post, group_post, find_data_group, find_data_search (`facebookPageIdentity.ts:3-10`) |
| Chọn Page * + "Load Page" button | `runAsPageUid`, `runAsPageName` | xs same names | '' | as above; switch disabled with >1 account ("Chọn đúng 1 tài khoản chính để chạy bằng Page.", `FacebookPageIdentitySettings.tsx:139`); toggling on clears secondary account (F:16701-16703); changing accounts clears the page (F:3022-3029) | same |
| Tài khoản phụ (không bắt buộc) | `secondaryAccountId` | col `secondary_account_id` | null | messages F:7170-7207; main re-validates (`validateSecondaryCampaignAccount`, R:2155) | only types with `allow_secondary_account`: group_post, message_uid |
| Tên chiến dịch * (placeholder "Nhập tên chiến dịch...") | `name` | col `name` | '' | F:7092 | all. Campaign-name AI helper exists (F:4116-5130 region): **CHƯA XÁC MINH** details |
| AI popover "aka Cài đặt" for Cài đặt chung | n/a | n/a | n/a | `renderFacebookAi('general')` F:16583 | all 13 (`src/shared/campaignFacebookAi.ts:19-21`) |

### 3.2 Action options

message_uid (F:10115-10171):

| Label | key | Persisted | Default | Validation | 
|---|---|---|---|---|
| Chọn hành động: Nhắn tin | `enableMessage` | xs `enableMessage` | true (F:1987-2243) | "Vui lòng chọn ít nhất một hành động nhắn tin hoặc kết bạn." (F:7790) |
| Chọn hành động: Kết bạn | `enableAddFriend` | xs `enableAddFriend` | false | same |
| Nguồn UID: "Gửi tin/Kết bạn theo đề xuất của Facebook" (disabled when editing or Nhóm data) | `useSuggestedFriends` | xs | false | n/a |
| Số lượng | `suggestedFriendsCount` | xs | 10 | "Vui lòng nhập số lượng đề xuất lớn hơn 0." (F:7821) |

For message_friend and page_to_message the builder forces `enableMessage=true`, `enableAddFriend=false` (F:6689-6975).

group_invite (F:10714-10885):

| Label | key | Persisted | Validation |
|---|---|---|---|
| Group nhận lời mời / "Chọn group đích"; buttons "Load" (reads saved joined groups, F:4826-4852) and "Tải group từ Facebook" (opens Quét data `facebook_groups`) | `facebookGroupInviteTargetGroupUid/Url/Name` | xs same names (URL normalized by F:978-1008) | "Chiến dịch mời vào group chỉ hỗ trợ chọn 1 tài khoản Facebook." (F:7229); "Vui lòng chọn group nhận lời mời." (F:7233); "Vui lòng chọn 1 tài khoản Facebook trước khi load group." (F:4830) |

### 3.3 Find-data config "Cấu hình tìm kiếm" (F:11576-11771) and "Điều kiện chạy" (F:13138-13373)

| Label | key (formData = xs key) | Default | Types |
|---|---|---|---|
| Tìm kiếm gì: Số điện thoại | `isFindPhone` | false | both |
| Link group Zalo | `isFindLinkGroupZalo` | false | both |
| Uid user facebook | `isFindUid` | false | both |
| Link post | `isFindPostLink` | false | both |
| Link group Facebook | `isFindFacebookGroup` | false | search only |
| Tìm kiếm từ đâu: Bài post | `isFindInPost` | false | both |
| Comment | `isFindInComment` | false | both |
| Những người tương tác mới | `isFindNewInteractors` | false | both |
| Thành viên group mới | `isFindInGroupMembers` | false | group only |
| Group Facebook | (search for groups) | n/a | search only |
| Mục tiêu tìm kiếm: Chế độ theo đuổi mục tiêu | `findDataGoalModeEnabled` | false | both |
| Lựa chọn ưu tiên | `findDataGoalPriority` (phone / zalo_group_link / facebook_uid / post_link / facebook_group, F:1155-1165) | n/a | both |
| Số lượng mỗi ngày là | `findDataGoalDailyLimit` | 30 (F:1148-1153) | both |
| Cách hiển thị bài post search / trong group | `sortTypePost` (most_relevant / recent_activity / new_posts, F:1111-1146) | most_relevant | both |
| Số post tối đa / từ khóa | `countSearchPostFindData` | 10 | search |
| Số post tối đa trong 1 group | `countPostFindData` | 10 | group |
| Bài viết mới đây | `searchPostRecentOnly` | false | search |
| Bài viết bạn đã xem | `searchPostSeenOnly` | false | search |
| Ngày đăng | `searchPostDateFilter` (all / today / this_week / this_month) | all | search |
| Bài viết của | `searchPostAuthorFilter` (all / you / friends / groups_pages) | all | search |
| Vị trí được gắn thẻ | `searchPostTaggedLocation` (all / near_me) | all | search |
| Cách hiển thị comment trong post | `sortTypeComment` (most_relevant / all_comments / newest) | most_relevant | both |
| Số comment tối đa trong 1 post | `countCommentFindData` | 30 | both |
| Lấy danh sách thành viên tối đa | `countGroupMemberFindData` | 100 | group |
| Số group tối đa / từ khóa | `countSearchGroupFindData` | 20 | search |
| Số lượng thành viên tối thiểu | `minSearchGroupMembers` | 0 | search |
| Số bài đăng tối thiểu/ngày | `minSearchGroupPostsPerDay` | 0 | search |
| Tỉnh/Thành phố | `searchGroupCity` | '' | search |
| Gần tôi | `searchGroupNearMe` | false | search |
| Nhóm công khai | `searchGroupPublicOnly` | false | search |
| Nhóm của tôi | `searchGroupMineOnly` | false | search |
| Lấy thông tin quản trị viên của group (tên, link trang cá nhân, SĐT, email) | `isFindFacebookGroupAdmins` | false | search (with group search) |
| Bài viết phải chứa 1 trong các từ khoá (cách nhau dấu phẩy) | `isFindPostByKeywords`, `postKeywords` | false, '' | find-data + comment_seeding (F:13044-13136) |
| Ý nghĩa bài viết là (dùng AI) | `isFindPostByContentAI`, `postContentAI` | false, '' | same |
| Comment phải chứa 1 trong các từ khoá… | `isFindCommentByKeywords`, `commentKeywords` | false, '' | find-data |
| Ý nghĩa comment là (dùng AI) | `isFindCommentByContentAI`, `commentContentAI` | false, '' | find-data |

Validation (F:7610-7768): "Vui lòng chọn ít nhất một loại data cần tìm." (F:7610-7616 region); "nơi tìm" messages F:7617-7621; AI box ticked but empty: `"<label>: Nhập mô tả cho AI hoặc bỏ tích ô này."` (`src/shared/campaignAiFilterForm.ts:17-48`, called at F:7095-7112); placeholders and hints `campaignAiFilterForm.ts:7-15`. Unticking a find type clears its targets (F:11486-11574). AI popover: `renderFacebookAi('search', 'Cấu hình tìm kiếm và Điều kiện chạy')` F:16824.

### 3.4 Found-data handling "Xử lý data tìm được" (F:12695-13042, F:799-885)

Push to campaigns (arrays of campaign ids in xs):

| UI row | xs key | Target type |
|---|---|---|
| Gửi tin nhắn & kết bạn đến UID | `findUidTargetCampaignIds` | facebook_message_uid |
| Comment vào link bài post | `findPostLinkTargetCampaignIds` | facebook_comment_seeding_post |
| Đẩy group sang chiến dịch tham gia group | `findFacebookGroupJoinTargetCampaignIds` | facebook_join_group |
| Đẩy group sang chiến dịch đăng bài vào group | `findFacebookGroupPostTargetCampaignIds` | facebook_group_post |
| Đẩy group sang chiến dịch comment seeding vào group | `findFacebookGroupCommentTargetCampaignIds` | facebook_comment_seeding |
| Đẩy SĐT sang chiến dịch Zalo gửi tin nhắn, kết bạn | `findPhoneZaloMessagePhoneTargetCampaignIds` | zalo_message_phone |
| Đẩy link group Zalo sang chiến dịch tham gia group | `findZaloGroupLinkJoinTargetCampaignIds` | zalo_join_group_link |

Each row lets the user pick an existing campaign or create a new "temporary" target campaign inline (a nested `CampaignFormModal` in `draftMode`, F:18533-18741; negative temp ids resolved on save F:7976-8035, F:8405-8494).

Push to Nhóm data: xs `findDataTargetDataGroups` = `{ [kind]: { groupId, groupName } }` (T:556-561, T:771; F:855-885). Kinds and labels (F:799-840): `phone` "Đẩy SĐT sang Nhóm data", `zalo_group_link` "Đẩy link group Zalo sang Nhóm data", `facebook_uid` "Đẩy UID Facebook sang Nhóm data", `post_link` "Đẩy link bài post sang Nhóm data", `facebook_group` "Đẩy group Facebook sang Nhóm data", `facebook_group_admin_uid` "Đẩy UID quản trị viên sang Nhóm data", `facebook_group_admin_phone` "Đẩy SĐT quản trị viên sang Nhóm data". Buttons "Chọn nhóm" / "Đổi nhóm" / "Tạo nhóm mới" (no quick-create for `zalo_group_link`).

Validation: "Vui lòng chọn Nhóm data nhận ${label}." (F:7658) and related F:7667-7682; target campaign messages F:7686-7704.

Preserved but not rendered (legacy external akaBiz targets): `findPhoneSmsTargetCampaignIds`, `findPhoneZaloWebTargetCampaignIds`, `findZaloGroupLinkWebTargetCampaignIds`, `findPhoneAkaBizDesktopTargetCampaignIds`, `findZaloGroupLinkAkaBizDesktopTargetCampaignIds` (still validated at F:7706-7762 and still written).

### 3.5 Newsfeed (F:9447-9576, `NewsfeedMessageRequestSettings.tsx`)

| Label | key = xs key | Default | Validation (F:7364-7407) |
|---|---|---|---|
| Thời gian lướt (phút) | `newsfeedTimeMinutes` | 20 | "Vui lòng nhập thời gian lướt newsfeed lớn hơn 0 phút." |
| Like/tim: Tính chất bài viết | `newsfeedLikeKind` | '' | "Vui lòng nhập tính chất bài viết cần like." |
| Like: Tối đa | `newsfeedLikeLimit` | 10 | "Vui lòng nhập số like tối đa lớn hơn 0." |
| Comment: Tính chất bài viết | `newsfeedCommentKind` | '' | "Vui lòng nhập tính chất bài viết cần comment." |
| Comment: Tối đa | `newsfeedCommentLimit` | 10 | "Vui lòng nhập số comment tối đa lớn hơn 0." |
| Nội dung comment | `newsfeedCommentContent` | '' | "Vui lòng nhập nội dung comment hoặc bật AI tạo nội dung comment." |
| Hoặc lời nhắc AI tạo nội dung | `newsfeedCommentUseAI` | false | same |
| (both off) | n/a | n/a | "Vui lòng chọn ít nhất một hành động like hoặc comment cho chiến dịch lướt newsfeed." |
| Kiểm tra tin nhắn chờ | `newsfeedCheckMessageRequests` | false | rule messages F:7398, F:7403 |
| Phản hồi tin nhắn chờ theo từ khóa | `newsfeedReplyMessageRequests` | false | same |
| Từ khóa N / Nội dung phản hồi N | `newsfeedMessageRequestRules[] {id, keyword, replyContent}` | [] | same |

The message-request block shows "Cài đặt được lưu; tính năng kiểm tra và phản hồi tin nhắn chờ chưa hoạt động." (`NewsfeedMessageRequestSettings.tsx:37`). AI popover `renderFacebookAi('newsfeed')` F:16919.

### 3.6 Data source choice (F:16937-17102)

| Label | key | Persisted | Notes |
|---|---|---|---|
| Thêm trực tiếp data vào chiến dịch / Chọn nhóm data để chạy | `dataTargetSourceMode` ('direct' / 'data_group') | col `data_target_source_mode` | locked when editing a saved campaign; switching to data_group clears split, `refreshData`, `findDataRerunEnabled`, `multiDailyTimeSlotsEnabled`, `useSuggestedFriends` (F:16982-16991) |
| Nhóm data picker | `dataGroupId` | col `data_group_id` | "Vui lòng chọn Nhóm data cho chiến dịch." (F:7140; main R:2173-2175); main: "Hành động này không hỗ trợ nguồn Nhóm data." (R:2170-2172) |

### 3.7 Details / data list: see section 4.

### 3.8 Comment post search (comment_seeding only, F:17636-17675 region)

| Label | key = xs key | Default |
|---|---|---|
| Tùy chọn sắp xếp bài post | `commentPostSort` (recent_activity / most_relevant / new_posts) | recent_activity |
| Chỉ comment vào bài mới nhất (Không comment trùng lặp, tương ứng với đặt lịch dài hạn) | `commentOnlyLatestPost` | false (type comment says UI-only config, T:606) |
| Keyword / AI meaning filters for posts | `isFindPostByKeywords`, `postKeywords`, `isFindPostByContentAI`, `postContentAI` | see 3.3 |

AI popover `renderFacebookAi('postSearch', 'Điều kiện tìm kiếm bài post')` (F:17636).

### 3.9 Page post method (F:11336-11357)

| Label | key | Persisted | Default |
|---|---|---|---|
| Đăng bài bằng API / Đăng bài trên giao diện | `pagePostMode` ('api' / 'ui') | xs `pagePostMode` | 'api'; API mode forces `postWithBackground=false` and media mode "image" only (F:2677-2683) |

### 3.10 Content (F:17746+, F:13881-14279, F:14685-14760, F:9923-10113, F:11359-11482)

Content mode segmented control (F:14685-14747): "Cơ bản", "Nâng cao", "Nhóm mẫu nội dung", plus "Nội dung từ bài viết nguồn" (group_post) / "Copy nguồn nội dung" (timeline_post). Template channel per type (`contentTemplateCampaignUtils.ts:19-53`): timeline/page/group post → `facebook_post`; message_friend/uid/page_to_message → `facebook_message`; comment_seeding(_post) → `facebook_comment`; others → no advanced mode.

| Label | key | Persisted | Default | Validation | Types |
|---|---|---|---|---|---|
| Nội dung (textarea; variants split by `\|`, escape `\\|`) | `content` | col `content` | '' | "Vui lòng nhập nội dung tin nhắn hoặc chọn ít nhất một ảnh/video." / "Vui lòng nhập nội dung chiến dịch hoặc chọn ít nhất một ảnh/video." (F:7477-7491); syntax guard (F:7424-7476, mode from setting `campaign.content_syntax_guard`, default block) | post and message types |
| Nội dung có định dạng | `formattedContentEnabled` | xs | false | content becomes sanitized HTML | **group_post only** among FB (`src/shared/formattedContent.ts:11-21`) |
| Viết nội dung cho mỗi lượt chạy | `rewriteContentEachRun` | xs | false | forced false with formatted content / group snapshot (F:6695-6697) | content types |
| Đăng bài với phông nền (tối đa 130 ký tự, 3 dòng và KHÔNG gửi media) | `postWithBackground` | xs | false | F:5859-5909: "Vui lòng nhập nội dung để đăng bài với phông nền.", "Nội dung phông nền số N không được quá 130 ký tự.", "… chỉ được tối đa 3 dòng.", "Đăng bài với phông nền không thể gửi kèm media. Vui lòng chọn Không gửi media trước khi lưu.", "Đăng bài với phông nền không hỗ trợ copy/chia sẻ nội dung từ nguồn hoặc đăng Reels." | timeline_post, page_post (UI mode), group_post (F:2779, F:2789-2794) |
| Nâng cao: list of items {content, mediaOption, mediaItems, randomMediaCount} | `advancedContentEnabled`, `advancedContentItems`, `advancedContentSource` ('manual' / 'group_snapshot'), `advancedContentGroupSnapshot`, `advancedContentManualDraft` | xs (T:582-593) | off | "Vui lòng thêm ít nhất 1 nội dung nâng cao hoặc chuyển về chế độ Cơ bản." (F:6052-6056); "Nội dung nâng cao số N đang rỗng. …" (F:6083-6089) | types with a template channel |
| Ảnh/Video: "Không gửi ảnh/video" / "Gửi ảnh/video (png, jpg, mp4,...)" / "Gửi ngẫu nhiên số media trong các media đã chọn" + count; buttons "Chọn từ Media" / "Chọn từ máy tính" | `imageOption` ('none' / 'all' / 'random'), `randomImageCount`, `images[]` | xs `imageOption`, `randomImageCount`; col `images` (array of `CampaignMediaInput`) | 'none', 3, [] | `validateSelectedImages` F:6008-6041: "… chỉ hỗ trợ ảnh/video: …", "… có file không còn tồn tại và không có cloud URL fallback: …" | post and message types (page post API: images only) |
| Đăng Reels (Đăng video trên Reels) | `postAsReels` | xs | false | F:6121-6158: "Đăng Reels cần ít nhất một video.", "Reels cần chọn ít nhất một video để đăng Reels.", "… chỉ được dùng video khi bật Đăng Reels. …", "… chỉ được chọn đúng 1 video. …" | timeline_post only (F:2676) |
| Source tab: Danh sách uid/link (page, profile, group, post) | `sourceLinks` (comma separated) | xs `sourceLinks`; `copyContentFromSource` set true | '' | "Vui lòng nhập ít nhất một uid/link nguồn để copy hoặc chia sẻ nội dung." (F:7413) | timeline_post, group_post (F:2660) |
| Lấy kèm hình ảnh | `includeSourceImages` | xs | false | n/a | same |
| Đăng bài bằng cách chia sẻ | `sharePost` | xs | false | n/a | timeline_post only |
| Đăng bài bằng cách chia sẻ bài viết từ Facebook cá nhân/fanpage | `groupPostShareFromPost` | xs | false | `validateGroupPostShareLinks` (`src/shared/facebookGroupPostShare.ts:30-35`): "Vui lòng nhập ít nhất một link bài viết để chia sẻ." / "Link nguồn số N phải là link bài viết Facebook cụ thể." | group_post only |
| Nội dung kèm bài chia sẻ (không bắt buộc) | `groupPostShareCaption` | xs | '' | n/a | group_post native share |
| Lời nhắc AI - Edit lại nội dung + "Lời nhắc AI" (placeholder "Viết lại nội dung sau: [content]") | `rewriteSourceContentWithAI`, `sourceContentAiPrompt` | xs | false, '' | "Vui lòng nhập lời nhắc AI để edit nội dung nguồn." (F:7417) | source mode, not native share |
| Comment seeding: Nội dung comment * | `commentContent` | xs `commentContent` (col `content` not used for the comment) | '' | "Vui lòng nhập nội dung comment hoặc chọn media comment." (F:7826) | comment_seeding(_post) (F:15611-15620) |
| Viết nội dung comment cho mỗi lượt chạy | `rewriteCommentContentEachRun` | xs | false | n/a | comment seeding |
| Comment media (max 1 media per comment) | `commentImageOption`, `commentImages[]` | xs | 'none', [] | "… chỉ được chọn tối đa 1 ảnh hoặc video. …" (F:6043-6047) | comment seeding, group_post comment |
| AI toolbar: "Số nội dung khác nhau", "Tạo ra các nội dung khác nhau", "Viết lại nội dung" | n/a | n/a | n/a | F:5921-5952: "Vui lòng soạn 1 nội dung trong form nội dung.", "Tính năng này chỉ phù hợp khi chỉ có 1 nội dung duy nhất trong form nội dung.", "Số lượng nội dung khác nhau phải từ 2 nội dung trở lên." | content types; IPC `writeMultiOtherContentWithAI`, `rewriteContentWithAI` |
| Content AI popover | n/a | n/a | n/a | `CampaignContentAi` F:17746-17769 | per `ai_form_configs` availability |

Rotation pointers kept across edits, reset to 0 on clone: `sourceLinkIndex`, `contentRotationIndex` (builder F:6689-6975).

### 3.11 Kiêm comment (group_post, F:13716-13854)

| Label | key = xs key | Default | Validation |
|---|---|---|---|
| Kiêm comment | `enableComment` | false | forced false in anonymous mode |
| Comment vào group nào: "Comment vào mọi group" / "Chỉ comment vào group bị duyệt đăng bài" / "Chỉ comment vào group đăng bài thành công ngay" | `commentGroupMode` (all / pending_only / published_only) | all | n/a |
| Comment vào post nào: "Comment vào post của mình" / "Không comment vào post của mình" / "Comment tất cả" | `commentType` (own / others / all) | own | n/a |
| Số comment tối đa | `commentCount` | 3 | clamped 1..`facebook.max_comments` (default 20; `src/shared/desktopUiReads.ts:55-66`) |
| Nội dung comment | `commentContent` | '' | "Vui lòng nhập nội dung comment hoặc chọn media comment." (F:7826) |
| Comment media | `commentImageOption`, `commentImages` | none | F:7353-7359 |

AI popover `renderFacebookAi('groupComment')` F:17874. Limits card for `fb_comment` is shown inside this section for group_post (F:3628-3631).

### 3.12 Kiêm up tin (group_post, F:13375-13547, F:13856-13879)

| Label | key = xs key | Default | Validation (F:7838-7853) |
|---|---|---|---|
| Kiêm up tin | `enablePostBump` | false | warning when video selected: "Bài có video sẽ không được up tin vì Facebook chưa duyệt bài video ngay sau khi đăng." |
| Số tin up tối đa 1 post | `postBumpCount` | 3, clamp 1..10 (F:1253-1257) | n/a |
| Up tin sau khi đăng thành công (phút) | `postBumpInitialDelayMinutes` | 30 | n/a |
| Khoảng cách mỗi lần up (phút) | `postBumpIntervalMinutes` | 10 | n/a |
| Chiến dịch up tin: "Tạo mới" / "Chọn chiến dịch" | `postBumpMode` ('create' / 'select') | create | n/a |
| Chọn chiến dịch comment vào bài post | `postBumpTargetCampaignIds` | [] | "Vui lòng chọn ít nhất một chiến dịch comment vào bài post để up tin." |
| Chọn tài khoản tạo chiến dịch up tin | `postBumpAccountIds` | [] | "Vui lòng chọn ít nhất một tài khoản để tạo chiến dịch up tin." |
| Nội dung up tin | `postBumpContent` | '' | "Vui lòng nhập nội dung up tin." |
| (hidden state) | `postBumpCreatedCampaignIdsByAccount`, `postBumpRotationIndex` | {} / 0, reset on clone (F:2135-2138) | n/a |

### 3.13 Schedule (F:17911-18160)

| Label | key | Persisted | Default | Validation |
|---|---|---|---|---|
| Lịch: Hàng ngày / Theo tuần / Theo tháng | `scheduleType` | col `schedule_type` | daily | n/a |
| Giờ chạy, Ngày chạy | `schedule` | col `schedule` (+ `original_schedule`) | now-ish | 23:59 rule F:7555-7557 |
| Ngày kết thúc | `scheduleEndDate` | col `schedule_end_date` (date + `T23:59:59+07:00`); daily: only when repeat is on | today + 7 (F:1890-1896) | weekly/monthly mandatory (`src/shared/campaignScheduleEnd.ts:14-19, 89-94`): "Vui lòng chọn ngày kết thúc.", "Ngày kết thúc phải từ ngày chạy trở đi.", "Ngày kết thúc đã qua. Vui lòng chọn ngày kết thúc mới."; hint "Hết ngày này chiến dịch dừng hẳn. Data chưa gửi sẽ không gửi nữa." |
| Lịch tuần (Thứ 2…Chủ nhật = '2'..'8', F:752-760) | `scheduleWeekDays` | col `schedule_week_days` | n/a | n/a |
| Lịch tháng (placeholder "Ví dụ: 5,10,19,25") | `scheduleDays` | col `schedule_days` | n/a | n/a |
| Hôm sau tiếp tục chạy theo thời gian hẹn giờ (text F:18057) | `continueNextDay` | col `continue_next_day` | true; newsfeed forced false (F:2004-2006) | hidden for newsfeed |
| Làm mới data (weekly/monthly, text F:18077) | `refreshData` | col `refresh_data` | true; false for Nhóm data | n/a |
| Giờ dừng chạy trong ngày (F:18108) | `useDailyStopTime`, `dailyStopTime` | col `daily_stop_time` (null when off) | off, '18:00' | F:7560-7584 |
| Chạy trong nhiều khung giờ trong 1 ngày (placeholder "hh:mm, hh:mm,...") | `multiDailyTimeSlotsEnabled`, `multiDailyTimeSlots` | xs (comma-joined string, T:744-745) | off | F:7539-7550: "Khung giờ không hợp lệ: … Vui lòng nhập dạng hh:mm, ví dụ 09:00, 10:30.", "Vui lòng nhập ít nhất 2 khung giờ chạy trong ngày."; FB: timeline_post, page_post only (F:2780-2784) |
| Lặp lại sau khi chạy xong: "Chạy hết danh sách thì tự chạy lại", "Chạy lại sau mỗi" + unit, "Số lượt tối đa" | `repeatAfterCompletionEnabled/Every/Unit/MaxRuns` | xs (T:749-753) | every 1 day, maxRuns 2 (`src/shared/campaignRepeat.ts:30`) | units per type (`campaignRepeat.ts:33-88`): find_data_group/search, comment_seeding, newsfeed → minute/hour/day; group/timeline/page post → hour/day; message_uid/friend, page_to_message, join_group, group_invite → day; comment_seeding_post → none. Limits minute 5-1439, hour 1-168, day 1-90, runs 2-100 (`campaignRepeat.ts:22-29`). Daily schedule + direct data only. Visibility by setting `campaign.repeat_after_completion` audience (`campaignRepeat.ts:15-64`). Error F:7511-7525 |
| Chạy lại sau mỗi (giờ) (legacy) | `findDataRerunEnabled`, `findDataRerunAfterHours` | xs | off, 1 | "Vui lòng nhập số giờ chạy lại lớn hơn hoặc bằng 1." (F:7607); shown for find-data, comment_seeding, newsfeed when repeat panel is not shown and not Nhóm data (F:2684, F:18134). Legacy → repeat conversion on edit: `src/shared/campaignRepeatDesktop.ts:21-36`, F:2016-2031 |
| Chạy cùng lúc | `parallelRunEnabled` | col `parallel_run_enabled` | false | never shown for FB (all 13 have `allow_parallel_run=false`) |

Schedule AI popover: `CampaignScheduleAi` F:17923-17931.

### 3.14 Limits (F:18162-18255, card F:13581-13714)

| Label | key | Persisted | Default |
|---|---|---|---|
| Thời gian nghỉ giữa 2 lần gửi (giây) | `sleepBetweenActions` | xs `actionLimits.sleepBetweenActions` | 30 (F:943); not shown for timeline_post, newsfeed, group_invite (F:2685) |
| Chiến dịch sẽ tiếp tục chạy khi 1 trong các hành động đạt giới hạn | `continueWhenActionLimitReached` | xs `actionLimits.continueWhenActionLimitReached` | true for new, false for existing without a saved value (F:1921-1924) |
| Per action code card "Giới hạn {label}": checkbox, "Giới hạn trong ngày (đến 24h)", "Giới hạn trong giờ (N phút)", "Đổi số phút/giờ" / "Trong số phút:" | `actionLimits.byActionCode[code]`, `enabledActionCodes` | xs `actionLimits.{enabledActionCodes, byActionCode{code:{dailyLimit, rateLimitCount, rateLimitMinutes}}, dailyLimit, rateLimitCount, rateLimitMinutes}` (T:525-537) | 30 / day, 9 per 65 minutes (F:579-585); daily max = entitlement cap; new campaigns inherit the account's `rateLimitMinutes` (F:6449-6457, F:6741) |
| Số bài cần comment trên mỗi group/page/profile | `postsPerTarget` | xs `postsPerTarget` and `commentCount` (seeding: commentCount = postsPerTarget; seeding_post: postsPerTarget = 1) | 3 |

Labels/units per code: F:590-642. Which cards show: `isLimitActionVisible` F:3585-3623. Limits AI popover: `CampaignLimitsAi` F:18175-18187.

### 3.15 Rest browse (group_post, comment_seeding, message_uid; `FacebookRestBrowseSettings.tsx`)

xs `facebookRestBrowse = {enabled, browseSeconds, restSeconds, browseTarget, browseHome}`, defaults `{false, 180, 60, true, true}` (`src/shared/facebookRestBrowse.ts:1-12`). Labels: "Kiêm nghỉ và lướt Facebook khi đạt giới hạn giờ", "Tổng thời gian lướt (giây)", "Thời gian nghỉ (giây)", "Lướt trong group/profile/page", "Lướt trang chủ". Errors (`facebookRestBrowse.ts:22-33`): "Vui lòng chọn ít nhất một nơi lướt Facebook.", "Vui lòng nhập tổng thời gian lướt Facebook là số nguyên dương hợp lệ.", "Vui lòng nhập thời gian nghỉ là số nguyên không âm hợp lệ."

### 3.16 Delivery cooldown "Kiểm tra trùng lặp" (F:18273-18344)

xs `recentDeliveryCooldownEnabled`, `recentDeliveryCooldownAllAccounts`, `recentDeliveryCooldownDays` (default 3, range 1-3650, `src/shared/campaignDeliveryCooldown.ts:3-5`; range message F:7136). The "all accounts of staff" option depends on `showStaffDeliveryCooldown` (false for all FB types today).

### 3.17 Extra "Cài đặt thêm" (F:18346-18455)

| Label | key = xs key | Types |
|---|---|---|
| Like bài post khi comment | `enablePostLike` | comment_seeding, comment_seeding_post |
| Đăng bài ẩn danh | `groupPostAnonymous` | group_post; when on, hides and on save turns off Kiêm comment, Kiêm up tin, share-to-joined-groups |
| Đăng bài dạng chia sẻ (mỗi lần đăng thì chia sẻ thêm cho 3 nhóm) - Chỉ dành cho nhóm mà bạn đã tham gia | `enableGroupPostShareToJoinedGroups` | group_post |
| Không đăng bài vào group bị duyệt bài | `skipPostIfGroupRequiresApproval` | group_post |
| RỜI GROUP chờ duyệt bài đăng (Nếu đã tham gia) | `leaveGroupOnPendingApproval` | group_post |
| Tự động THAM GIA GROUP sau khi đăng bài thành công và không bị kiểm duyệt (Nếu chưa tham gia) | `autoJoinGroupAfterPost` | group_post |
| XÁO TRỘN DANH SÁCH GROUP trước khi chạy chiến dịch … | `shuffleGroupList` | group_post |

### 3.18 Result groups box (F:18482-18514)

Title by target kind (`src/shared/campaignResultGroups.ts:212-218`): "Sau khi chạy: đưa group vào nhóm" (group_post, join_group), "… đưa bài viết vào nhóm" (comment_seeding_post), "… đưa data vào nhóm" (comment_seeding), "… đưa khách vào nhóm" (message types, group_invite). Draft lives in `values.campaignResultGroups`; **not saved into auto_campaigns**: saved after the campaign via `resultGroups.saveForCampaigns` (F:8702), which goes through IPC to the API Web (per repo notes: `campaign-result-groups:call` → `/api/aka-agent/desktop/v1/campaign-result-groups`). Max 5 rows (`campaignResultGroups.ts:18`). Validation F:7113-7121.

### 3.19 AI popovers ("aka Cài đặt")

`renderFacebookAi(kind, title)` F:9384-9445; section ids `campaign.facebook.{general,search,keywords,post_search,newsfeed,group_comment}` (`src/shared/campaignFacebookAi.ts:5-10`) plus `campaign.content`, `campaign.schedule`, `campaign.action_limits` (`src/shared/campaignFormAiConfig.ts:3-11`). Shown only when DB table `ai_form_configs` has a row for the section and action (`formAiAvailable`, `campaignFormAiConfig.ts:19-25`; IPC `campaign-form-ai:availability`). Placement: general F:16583, search F:16824, keywords F:17152, postSearch F:17636, newsfeed F:16919, groupComment F:17874, content F:17746-17769, schedule F:17923-17931, limits F:18175-18187.

---

## 4. Data input

Row table: `auto_campaign_input_data` (`CampaignInputData`, T:988-1021): `name, phone, phoneCarrier, uid, email, info1..info5, note, status` (`normalizeCampaignInputDataForSave`, F:6343-6377). For every FB type the required field is `uid` (T:1129-1140); rows with empty uid are dropped, and a campaign with zero valid rows is rejected: `Chiến dịch "<tên>" … chưa có <label> hợp lệ. Vui lòng bổ sung data hoặc bỏ chiến dịch này trước khi tạo.` (F:6379-6411).

| action id | what a row is | columns shown | input methods |
|---|---|---|---|
| group_post | group; `uid` = group URL (`c.url` or `https://www.facebook.com/groups/<uid>`), `name` | Tên / Uid… | "Thêm data" (upload modal), "Thêm bằng nhóm" (Nhóm data snapshot), "Chọn nhóm" (Quét data `facebook_groups`), Nhóm data live source |
| join_group | group URL/UID in `uid` | single column "Group URL/UID" | upload, Thêm bằng nhóm, Nhóm data |
| comment_seeding | group/page/profile link in `uid` | default grid | upload, "Chọn nhóm", Thêm bằng nhóm, Nhóm data |
| comment_seeding_post | post link in `uid` | single column "Link bài post" | upload ("Thêm link"), Thêm bằng nhóm, Nhóm data |
| find_data_group | group URL in `uid` | default grid | upload, "Chọn nhóm", Nhóm data |
| find_data_search | keyword in `uid` (`buildFindDataSearchKeywordRows`, F:1498-1506) | textarea "Từ khóa search", comma separated, placeholder "spa Hà Nội, thẩm mỹ viện, chăm sóc da" (F:17498-17508) | typing, upload (appends keywords), Nhóm data; AI popover keywords |
| page_post | fanpage; `uid` = Page ID, `name`, **page URL stored in `email` column** (F:9103-9123) | Tên fanpage / Page ID / Link | "Chọn page" only (Quét data `facebook_pages`); no upload (F:2737); Nhóm data |
| message_friend | friend; `uid` = `c.url || c.uid`, `name` | Tên / Số điện thoại / Uid / Email | "Chọn bạn bè" only (Quét data `facebook_friends`); no upload; Nhóm data |
| message_uid | profile UID/link in `uid` | default grid | upload, "Chọn data" (Quét data sources: `facebook_friends`, `facebook_post_commenters`, `facebook_post_likes`, `facebook_profile_friends`, `facebook_group_members`; F:17346-17365), Thêm bằng nhóm, Nhóm data, or no data at all with "đề xuất của Facebook" |
| page_to_message | page inbox customer; `uid` = PSID, `name`, `phone` | default grid | "Chọn khách inbox Page" only (Quét data `facebook_page_inbox_customers`, title "Chọn khách từng inbox với Page từ dữ liệu local", F:17366-17389). All rows must belong to one Page; sets xs `pageInboxPageUid/Name` (F:9125-9170). "Vui lòng chọn khách inbox Page từ form Quét data để xác định Page cần gửi tin." (F:7817) |
| group_invite | friend to invite in `uid` | default grid | "Chọn bạn bè cần mời" (Quét data `facebook_friends`); no upload; Nhóm data. "Vui lòng chọn ít nhất một bạn bè cần mời." (F:7778) |
| timeline_post, newsfeed | no data; details discarded on save (F:6419) | n/a | n/a |

Common rules:

- Upload modal `CampaignDataUploadModal.tsx` (platform 'facebook'): tabs "Form txt", "Ảnh", "Link sheet", "Từ template Excel akaBiz", "File Excel/CSV của khách hàng" (line 1115); files `.txt`, `.xlsx/.xls/.csv` (lines 735, 1123, 1151, 1176); max 10,000 rows per import (`src/shared/campaignImportVerification.ts:7-8`: "Mỗi lần chỉ được nhập tối đa 10.000 dòng dữ liệu. Vui lòng chia nhỏ dữ liệu rồi thử lại."). Not offered for message_friend, group_invite, suggested UID, page_post, page_to_message (F:2737).
- Google Sheet periodic sync ("Đồng bộ định kỳ" in the Link sheet tab): FB ids group_post, join_group, message_uid, comment_seeding, comment_seeding_post, find_data_group, find_data_search, group_invite (`src/shared/campaignSheetSync.ts:15-21`); the form passes it for all except find-data search (F:18533-18741 region). Saved after the campaign through `campaignSheetSyncCall({action:'save'})` (F:8689).
- Phone-duplicate check against other campaigns ("Lọc trùng dữ liệu") is Zalo-phone only; for FB only in-file dedupe.
- Dedupe when appending rows in the form: key = `uid` trimmed, trailing slashes removed, lowercased (F:8873-8897).
- Split across accounts ("Chia đều data cho các tài khoản", F:17170-17190): default on only for message_uid; never for message_friend (hidden); others default shared (`src/shared/campaignDataSplit.ts:21-24, 50-59`). When split: duplicates removed first, row i goes to account `i % n` (`campaignDataSplit.ts:115-148`); too few rows F:7855-7858; shared-list confirm "Mỗi tài khoản gửi cả danh sách?" with "Vẫn gửi cả danh sách" / "Quay lại" (F:7860-7875).
- Row limit per campaign: system setting `campaign.input_data.max_rows`, default 10,000 (H:266-271, T:969); error "Mỗi chiến dịch chỉ được lưu tối đa … data. Chiến dịch đang có … data." (F:659-680).
- Editing a saved campaign: the list is read-only in the form ("Danh sách data đã lưu không chỉnh sửa trong form sửa chiến dịch.", F:17165-17169); data is added through the separate "Thêm data" flow.
- Nhóm data live source: campaign created with `provisioning_state='staged'`, then `bindCampaignDataGroupSource`; no rows written by the form (R:2217-2219, F:8333).
- Empty-data messages: group_post / join_group F:7769-7776; page_post "Vui lòng chọn ít nhất một fanpage." (F:7786); message types F:7793-7815; seeding F:7830-7835; find-data "Vui lòng thêm ít nhất một từ khóa vào danh sách data." / "Vui lòng thêm ít nhất một group vào danh sách data." (F:7765).
- Grid page size 100 (F:250). Row status on create: 'chờ xử lý'.

---

## 5. Save flow

1. `handleSave` (F:7031) runs all client validations (section 3), then `prepareAdvancedContentForSave` (F:7909).
2. `buildCampaignSaveBundleItems` (F:6413-6985) returns one item per selected account: `{campaignPayload, details}`. Same config for every account; details are the full list or a split chunk.
3. Modes:
   - `draftMode` (nested target campaign): nothing saved, returns `{tempId, sourceType, actionId, requiredTargetField, items}` to the parent form (F:7928-7956).
   - Edit: asks which status to save into (`campaignEdit.chooseSaveStatus`, F:7958-7965); first item goes to `saveCampaignConfig(id, payload, updatedAt, signal, editVersion)` (F:8564) → IPC `db:update-campaign` (P:511-512, T:3533). Main requires the campaign to be paused and the edit version to match: "Chiến dịch chưa tạm dừng hoặc đã được tiếp tục ở phiên khác. Vui lòng tạm dừng rồi thử lại." / "Cấu hình chiến dịch đã thay đổi ở phiên khác. Vui lòng mở lại form sửa để tải cấu hình mới nhất." (H:184-197). Details are not rewritten (F:8585).
   - Clone: same as create, status forced 'tạm dừng', rotation indexes reset.
   - Create: `createCampaignWithInputDataSafely` (F:8169-8379): IPC `db:create-campaign` with status 'tạm dừng' (P:508-509, T:3532) → rows via `db:create-campaign-input-data-batch` with progress events (P:549-565, T:3548), or `addCampaignInputDataRows`, or `snapshotDataGroupToCampaign` (F:8237-8307) → then `resumeStagedCampaigns` sets the final status (F:8381-8399). On row-write failure the campaign keeps a note "Tạo data chiến dịch chưa hoàn tất: …" or the linked draft is deleted (F:8352-8378).
4. Multi-account with Nhóm data: a creation bundle (`createCampaignCreationBundle({requestId, expectedCampaignCount})`, F:8117-8125; children carry `creationBundleId` / `creationBundleChildIndex`, F:8522-8528; retry fingerprint in `localStorage` key prefix `aka-agent:data-group-bundle-retry:`, F:797). Direct-data multi-account is just N independent creates in a loop (F:8499-8754).
5. Linked children:
   - Find-data inline target campaigns: created by `persistDraftCampaign` (forced direct mode, F:8405-8448), then the source campaign's xs target-id arrays are patched (`patchSavedSourceCampaignTargets`, F:8467-8494; loop F:8660-8668).
   - Post-bump campaigns are **not** created by the form. Only settings are stored; the scheduler creates/links them at run time (`enqueuePostBumpAfterGroupPost`, `src/main/services/campaignScheduler.ts:16696`, mapping written back to `postBumpCreatedCampaignIdsByAccount` at 16823-16848). Exact name of the created campaign: **CHƯA XÁC MINH**.
6. After campaigns are saved (`saveCompletion.finish`, retryable with "Thử lại hoàn tất"): sheet sync save (F:8689), result groups save (F:8702), resume (F:8714), reload list (F:8717), alert "Lưu chiến dịch thành công!" (F:8748).
7. Draft: "Lưu nháp" only for new campaigns (F:18517-18520): `window.electronAPI.saveCampaignDraft({id, revision, payload})` (F:7008, P:135; handlers H:101-105 → `campaignDraftRepo`). Where drafts are stored (DB table vs local): **CHƯA XÁC MINH**.
8. Main-process validation on create (R:2145-2175, H:153-162): entitlement for the action; primary account exists and fits the package ("Tài khoản chiến dịch không tồn tại hoặc không phù hợp với gói hiện tại."); secondary account; daily limits clamped to entitlement; `validateCampaignPageIdentity` (`src/main/data/repositories/facebookPageIdentityRepository.ts:8`); advanced-content contract; content-group selection; Nhóm data support; content syntax guard `assertCampaignContentSyntax` on `content` + xs keys `emailSubject, advancedContentItems, friendRequestMessage, zaloAliasTemplate, internalSmsContent, externalSmsContent, commentContent, postBumpContent, newsfeedCommentContent` (`src/main/services/contentSyntaxGuard.ts:36-39`); repeat registration `syncCampaignRepeat` (H:142-159).
9. Main on update (H:164-236): same guard only for content fields that changed; `syncPostBumpTargetContent` when `postBumpContent` is in the payload (H:213-228); repeat re-registration.

---

## 6. Desktop-only dependencies

| # | Dependency | What the form does | Ends up in DB | Stays on the machine |
|---|---|---|---|---|
| 1 | Local media ("Chọn từ máy tính") | hidden `<input type=file>`; path from `webUtils.getPathForFile` (P:1264-1265); checks `fileExists` (P:1267); builds snapshot `{name, localPath, cloudUrl:'', mimeType, sizeBytes, provider:'local'}` (`src/renderer/src/components/CampaignPanels/localCampaignMedia.ts:148-208`). Size limits image 5 MB, other 25 MB (T:184-185); FB post videos unlimited (`localCampaignMedia.ts:185-190`) | snapshot JSON in `auto_campaigns.images`, xs `commentImages`, `advancedContentItems[].mediaItems` (T:159-168). **No media id, only the path** | the file itself; campaign only runs on the machine that has that path |
| 2 | Media library ("Chọn từ Media") | `MediaLibraryModal`: uploads from local paths via IPC `uploadMediaFiles(paths)` / clipboard (lines 960, 1012); returns snapshot `{name, localPath, cloudUrl, mimeType, sizeBytes, provider:'r2'}` (lines 126-134) | snapshot with `cloudUrl` (R2 public URL) in the same places; library rows `MediaFile` (T:189-199) | optional `localPath` copy; upload is done by the main process |
| 3 | Media preview / availability | `readCampaignPreviewFileDataUrl` (P:1278), `fileExists`; save-time check "file không còn tồn tại và không có cloud URL fallback" (F:6001-6040) | nothing | reads local disk |
| 4 | "Load Page" (run as Page) | IPC `contacts:load-pages` (P:1025-1026, `accountContactHandlers.ts:102-105`) → `contactLoader.loadPages` drives the account's embedded browser | page list in `auto_account_contacts` (contact_type page), read back with `contacts:list` (`FacebookPageIdentitySettings.tsx:39, 105-108`); campaign stores only `runAsPageUid/Name` | the logged-in Facebook session |
| 5 | Quét data sources (friends, groups, pages, post commenters, post likes, profile friends, group members) | IPC `contacts:load-*` (P:1019-1041; `DataScanModal.tsx:3444-3602`) on the account webview | scanned contacts in `auto_account_contacts` / datasets; chosen rows copied into `auto_campaign_input_data` | browser session; scan only runs on Desktop |
| 6 | Page inbox customers | `loadPageInboxCustomers` scan (P:1043-1044), list via `listPageInboxContacts` (`DataScanModal.tsx:1988`) from **local SQLite** `aka_agent_local.db` table `auto_account_contacts` (`src/main/data/repositories/localAccountContactRepository.ts:18, 54`; routing `accountContactHandlers.ts:237`) | only the chosen rows (`uid`=PSID, `name`, `phone`) + xs `pageInboxPageUid/Name` | the full customer list; a web form cannot offer this picker without a server copy |
| 7 | Group-invite target group, "Load" | `listContacts(accountId,'group')` filtered `isJoined===true` (F:4826-4852) | DB (`auto_account_contacts`), but populated only by Desktop scans | n/a |
| 8 | "Đề xuất của Facebook" (message_uid) | no data at save | flags `useSuggestedFriends`, `suggestedFriendsCount` | UIDs fetched in the browser at run time |
| 9 | Account eligibility in picker | account action snapshot / login status (`canSelectAccountForCampaignAction`, F:45; `useCampaignAccountActionSnapshot`, F:43) | reads DB (`auto_accounts`, action status) | values are maintained by the Desktop poller. Details **CHƯA XÁC MINH** |
| 10 | AI helpers | IPC `rewriteContentWithAI`, `writeMultiOtherContentWithAI` (F:5943-5945), form AI popovers | n/a | go through the Desktop AI proxy (API Web) |
| 11 | Data-group bundle retry | `localStorage` fingerprint (F:797) | bundle row in DB | retry token local |
| 12 | Runtime | all Facebook campaigns execute only in the Desktop app on the account's webview (scheduler + engine) | campaign rows | a campaign created on Web still needs a Desktop with that account logged in |

Already server-side (no Desktop-only blocker): type visibility, form AI availability, content templates, Nhóm data pickers/bind/snapshot, sheet sync, result groups (API Web), repeat registration (DB RPC), input-row limit setting.

---

## 7. Easy to miss

1. One builder for all platforms: every Facebook campaign also gets all Zalo/SMS/email keys in `extra_settings` (e.g. `zaloMessageSendMode:'normal'`, `friendRequestMessage:''`, `internalSms*`, `zaloTag*`, `emailSubject`, `voiceCall`, `webScan`) (F:6689-6975). A web form that writes only FB keys produces a different JSON shape; Desktop readers use defaults, but compare before relying on equality.
2. Type-driven overrides at save: comment seeding forces `enableComment=true` and `commentCount=postsPerTarget`; seeding_post forces `postsPerTarget=1`; message_friend / page_to_message force `enableMessage=true`, `enableAddFriend=false`; newsfeed forces `continue_next_day=false`; anonymous group post forces `enableComment=false`; source-content mode, join_group, group_invite and phông nền force `imageOption='none'` and (source mode / join / invite) empty `images`; Reels forces `randomImageCount=1`; page post API forces `postWithBackground=false`.
3. `page_post` rows keep the page URL in the `email` column (F:9103-9123).
4. find_data_search keywords are rows with `uid = keyword`.
5. Hidden but preserved: external akaBiz target-id arrays (3.4), `sharePost`, `sourceLinkIndex`, `contentRotationIndex`, `postBumpCreatedCampaignIdsByAccount`, `postBumpRotationIndex`, `advancedContentManualDraft`. Clone resets the rotation / post-bump state (F:2135-2138).
6. Saved-but-inactive settings: newsfeed message requests (`NewsfeedMessageRequestSettings.tsx:37`), `commentOnlyLatestPost` (T:606), `pagePostMode:'ui'` (T:723 says API is V1).
7. `multiDailyTimeSlots` is written by Desktop as a comma string (T:745). The Web writes an array for Zalo (repo notes, V585); keep the Desktop string form or make sure every reader accepts both.
8. Daily schedule: `schedule_end_date` is null unless "Lặp lại sau khi chạy xong" is on; weekly/monthly must have an end date.
9. Legacy "Chạy lại sau mỗi x giờ" (`findDataRerun*`) and the new repeat settings coexist; the form converts legacy to repeat only when the user opens a daily campaign for edit (`campaignRepeatDesktop.ts`).
10. Run as Page forces a single account and no secondary account; it is validated in three places (form, shared validator, main repository).
11. Group post: native share (`groupPostShareFromPost`) disables comment and like action codes (D:100-101) and hides Kiêm comment / Kiêm up tin; anonymous does the same plus share-to-joined-groups.
12. "Số comment tối đa" is capped by system setting `facebook.max_comments` (default 20), not by a constant in the form.
13. New campaigns copy `rateLimitMinutes` from the account unless the user edits it (F:6449-6457).
14. Renderer treats any Facebook product as both core and fanpage (E:67-100); only the main process distinguishes fanpage for page contacts.
15. The edit path needs the campaign paused plus an `editVersion` compare-and-set (H:184-197); the form pauses it first through `campaignEdit` (`campaignEdit.ts:12-15`).
16. Content syntax guard runs twice (form F:7424-7476, main H:153-157 / H:198-204), with mode from setting `campaign.content_syntax_guard`.
17. Post-bump child campaigns and their names are produced by the scheduler, so a web-created group_post with `postBumpMode:'create'` works only because Desktop creates the children later.
18. `CampaignAgentFormModal.tsx` duplicates the whole form; "identical to desktop" has two desktop references that are kept in sync by hand.
19. Send exclusions never apply to Facebook; `zaloSendExclusionsByAccountId` is written only when `canUseSendExclusions` (Zalo).
20. Repo notes (CLAUDE.md, V476) say the Web/API create, edit and add-data paths currently reject Facebook campaigns on purpose; only list, pause/resume and delete are open. Not re-verified in the web repo here: **CHƯA XÁC MINH**.

## Not verified (summary)

- Exact product-to-feature map in main (`AUTH_PRODUCTS_BY_FEATURE`).
- Full definition of `canUseDataGroupSource` and of the default step branch used by group_invite.
- Campaign-name AI helper and content-template apply/save code (F:4116-5855), advanced-content modal internals (F:14760-15610).
- Draft storage location (`campaignDraftRepo`).
- Account picker eligibility rules (`campaignAccountActionSnapshot.ts`).
- Name of scheduler-created post-bump campaigns.
- Current state of the Web API guard against Facebook create/edit.

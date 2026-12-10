-- Gỡ V752: workflow engine 318 về bản trước (bỏ nhánh tìm theo từ khóa, biến mới), block 2860 / 2861 / 2862 / 2863 / 2864 / 2866 về code cũ,
-- xoá block "[engine] fb_open_group_keyword_search". Chỉ chạy khi workflow và các block đang đúng bản V752 (đã ai sửa sau V752 thì dừng, không ghi đè). Bộ cũ không đổi.
-- Lượt tìm data đang chạy dở lúc gỡ: lượt đó đã nạp workflow nên chạy hết theo bản V752. SINH TỪ scripts/build-v752-sql.cjs.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $pre$
DECLARE v_kw bigint;
BEGIN
  SELECT id INTO v_kw FROM public.auto_blocks WHERE name = '[engine] fb_open_group_keyword_search' AND md5(code) = 'ec91406f58b1d6d2a03fde00d8b20ac0';
  IF v_kw IS NULL THEN RAISE EXCEPTION 'Gỡ V752: không thấy block "[engine] fb_open_group_keyword_search" đúng bản V752, không ghi đè'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2860 AND md5(code) = '9f3853f97a32fc29226cabd71af96539') THEN
    RAISE EXCEPTION 'Gỡ V752: block 2860 không phải bản V752 (md5 9f3853f97a32fc29226cabd71af96539), không ghi đè';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2861 AND md5(code) = '5e15c961287d07745c833b2309652123') THEN
    RAISE EXCEPTION 'Gỡ V752: block 2861 không phải bản V752 (md5 5e15c961287d07745c833b2309652123), không ghi đè';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2862 AND md5(code) = '9d000b94701a3e6c8092eb362718a12d') THEN
    RAISE EXCEPTION 'Gỡ V752: block 2862 không phải bản V752 (md5 9d000b94701a3e6c8092eb362718a12d), không ghi đè';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2863 AND md5(code) = '38ef61d88cc9ee9d26eb178dd4420848') THEN
    RAISE EXCEPTION 'Gỡ V752: block 2863 không phải bản V752 (md5 38ef61d88cc9ee9d26eb178dd4420848), không ghi đè';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2864 AND md5(code) = '7cf9bad96d20dced730275dcdb55bd60') THEN
    RAISE EXCEPTION 'Gỡ V752: block 2864 không phải bản V752 (md5 7cf9bad96d20dced730275dcdb55bd60), không ghi đè';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2866 AND md5(code) = 'e922fd11435a913ca57a93ae17211a4b') THEN
    RAISE EXCEPTION 'Gỡ V752: block 2866 không phải bản V752 (md5 e922fd11435a913ca57a93ae17211a4b), không ghi đè';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_workflows w WHERE w.id = 318 AND w.nodes = replace('[{"blockId":2860,"blockName":"fb_open_group_discussion","config":{},"id":"node-open-group","label":"Mở group","position":{"x":0,"y":0}},{"blockId":2861,"blockName":"fb_sort_group_posts","config":{},"id":"node-sort-posts","label":"Sắp xếp bài viết","position":{"x":260,"y":0}},{"blockId":2862,"blockName":"fb_collect_group_posts","config":{},"id":"node-collect-posts","label":"Tải bài viết","position":{"x":520,"y":0}},{"blockId":2863,"blockName":"fb_extract_data_from_group_posts","config":{},"id":"node-extract-posts","label":"Lọc data từ bài viết","position":{"x":780,"y":0}},{"blockId":2864,"blockName":"fb_collect_group_comments","config":{},"id":"node-collect-comments","label":"Tải comment","position":{"x":1040,"y":0}},{"blockId":2865,"blockName":"fb_extract_data_from_group_comments","config":{},"id":"node-extract-comments","label":"Lọc data từ comment","position":{"x":1300,"y":0}},{"blockId":2866,"blockName":"fb_find_group_data_summary","config":{},"id":"node-summary","label":"Tổng kết","position":{"x":1560,"y":0}},{"blockId":2876,"blockName":"fb_open_group_members","config":{},"id":"node-open-members","label":"Mở danh sách thành viên","position":{"x":1560,"y":180}},{"blockId":2877,"blockName":"fb_collect_group_members","config":{},"id":"node-collect-members","label":"Lấy thành viên group","position":{"x":1820,"y":180}},{"blockId":2838,"blockName":"if_else","config":{"condition":"vars.runAsPage === true && vars.pageIdentityRestoreOnly === true"},"id":"page_identity_restore_only","label":"Chỉ chuyển về danh tính ban đầu?","position":{"x":0,"y":-920},"systemType":"ifElse"},{"blockId":2838,"blockName":"if_else","config":{"condition":"vars.runAsPage === true && vars.pageIdentityReady !== true"},"id":"page_identity_needs_switch","label":"Cần chuyển sang Page?","position":{"x":0,"y":-790},"systemType":"ifElse"},{"blockId":2879,"blockName":"fb_get_current_identity_name","config":{},"id":"page_identity_original","label":"Nhớ danh tính ban đầu","position":{"x":-220,"y":-660}},{"blockId":2880,"blockName":"fb_switch_identity_by_name","config":{"identityNameFromVars":"runAsPageName"},"id":"page_identity_switch","label":"Chuyển sang Page đã chọn","position":{"x":-220,"y":-530}},{"blockId":2915,"blockName":"fb_campaign_page_identity_state","config":{"pageIdentityStateOperation":"ready"},"id":"page_identity_ready","label":"Kiểm tra đã chuyển Page","position":{"x":-220,"y":-400}},{"blockId":2840,"blockName":"merge","config":{"mode":"any"},"id":"page_identity_enter","label":"Chạy hành động chiến dịch","position":{"x":0,"y":-240},"systemType":"merge"},{"blockId":2915,"blockName":"fb_campaign_page_identity_state","config":{"pageIdentityStateOperation":"capture_result"},"id":"page_identity_capture_result","label":"Giữ kết quả hành động","position":{"x":0,"y":440}},{"blockId":2840,"blockName":"merge","config":{"mode":"any"},"id":"page_identity_restore_join","label":"Kết thúc phần hành động","position":{"x":400,"y":570},"systemType":"merge"},{"blockId":2838,"blockName":"if_else","config":{"condition":"vars.runAsPage === true && !!vars.originalIdentityName && (vars.pageIdentityRestoreOnly === true || vars.pageIdentityRestoreAfterTarget !== false)"},"id":"page_identity_needs_restore","label":"Cần chuyển về danh tính ban đầu?","position":{"x":400,"y":700},"systemType":"ifElse"},{"blockId":2880,"blockName":"fb_switch_identity_by_name","config":{"useOriginalIdentity":true},"id":"page_identity_restore","label":"Chuyển về danh tính ban đầu","position":{"x":180,"y":830}},{"blockId":2915,"blockName":"fb_campaign_page_identity_state","config":{"pageIdentityStateOperation":"restored"},"id":"page_identity_restored","label":"Kiểm tra đã chuyển về","position":{"x":180,"y":960}},{"blockId":2840,"blockName":"merge","config":{"mode":"any"},"id":"page_identity_result_join","label":"Kết thúc phiên Page","position":{"x":400,"y":1090},"systemType":"merge"},{"blockId":2915,"blockName":"fb_campaign_page_identity_state","config":{"pageIdentityStateOperation":"result"},"id":"page_identity_result","label":"Trả kết quả hành động","position":{"x":400,"y":1220}},{"id":"node-if-group-search","blockId":2838,"blockName":"if_else","systemType":"ifElse","label":"Tìm theo từ khóa?","position":{"x":130,"y":-120},"config":{"condition":"Array.isArray(vars.findDataGroupPasses) && vars.findDataGroupPasses.length > 0 && !!vars.findDataGroupPasses[0] && vars.findDataGroupPasses[0].mode === \"group_search\""}},{"id":"node-group-pass-loop","blockId":2839,"blockName":"loop","systemType":"loop","label":"Lặp từng từ khóa","position":{"x":260,"y":-240},"config":{"loopType":"forEach","itemsExpr":"vars.findDataGroupPasses"}},{"id":"node-open-group-keyword-search","blockId":"__V752_KW_BLOCK_ID__","blockName":"fb_open_group_keyword_search","config":{},"label":"Tìm từ khóa trong group","position":{"x":390,"y":-360}},{"id":"node-gs-sort-posts","blockId":2861,"blockName":"fb_sort_group_posts","config":{},"label":"Sắp xếp bài viết (tìm từ khóa)","position":{"x":520,"y":-360}},{"id":"node-gs-collect-posts","blockId":2862,"blockName":"fb_collect_group_posts","config":{},"label":"Tải bài viết (tìm từ khóa)","position":{"x":780,"y":-360}},{"id":"node-gs-extract-posts","blockId":2863,"blockName":"fb_extract_data_from_group_posts","config":{},"label":"Lọc data từ bài viết (tìm từ khóa)","position":{"x":1040,"y":-360}},{"id":"node-gs-collect-comments","blockId":2864,"blockName":"fb_collect_group_comments","config":{},"label":"Tải comment (tìm từ khóa)","position":{"x":1300,"y":-360}},{"id":"node-gs-extract-comments","blockId":2865,"blockName":"fb_extract_data_from_group_comments","config":{},"label":"Lọc data từ comment (tìm từ khóa)","position":{"x":1560,"y":-360}},{"id":"node-merge-group-search","blockId":2840,"blockName":"merge","systemType":"merge","label":"Gộp","position":{"x":1430,"y":180},"config":{"mode":"any"}}]', '"__V752_KW_BLOCK_ID__"', (v_kw)::text)::jsonb AND w.edges = '[{"id":"e-sort-collect-posts","source":"node-sort-posts","target":"node-collect-posts"},{"id":"e-collect-extract-posts","source":"node-collect-posts","target":"node-extract-posts"},{"id":"e-extract-posts-collect-comments","source":"node-extract-posts","target":"node-collect-comments"},{"id":"e-collect-comments-extract","source":"node-collect-comments","target":"node-extract-comments"},{"id":"e-open-members-collect","source":"node-open-members","target":"node-collect-members"},{"id":"e-collect-members-summary","source":"node-collect-members","target":"node-summary"},{"id":"e-page_identity_restore_only-page_identity_restore_join-true","source":"page_identity_restore_only","sourceHandle":"true","target":"page_identity_restore_join"},{"id":"e-page_identity_restore_only-page_identity_needs_switch-false","source":"page_identity_restore_only","sourceHandle":"false","target":"page_identity_needs_switch"},{"id":"e-page_identity_needs_switch-page_identity_original-true","source":"page_identity_needs_switch","sourceHandle":"true","target":"page_identity_original"},{"id":"e-page_identity_needs_switch-page_identity_enter-false","source":"page_identity_needs_switch","sourceHandle":"false","target":"page_identity_enter"},{"id":"e-page_identity_original-page_identity_switch","source":"page_identity_original","target":"page_identity_switch"},{"id":"e-page_identity_switch-page_identity_ready","source":"page_identity_switch","target":"page_identity_ready"},{"id":"e-page_identity_ready-page_identity_enter","source":"page_identity_ready","target":"page_identity_enter"},{"id":"e-page_identity_original-page_identity_restore_join","source":"page_identity_original","target":"page_identity_restore_join"},{"id":"e-page_identity_enter-node-open-group","source":"page_identity_enter","target":"node-open-group"},{"id":"e-node-summary-page_identity_capture_result","source":"node-summary","target":"page_identity_capture_result"},{"id":"e-page_identity_capture_result-page_identity_restore_join","source":"page_identity_capture_result","target":"page_identity_restore_join"},{"id":"e-page_identity_restore_join-page_identity_needs_restore","source":"page_identity_restore_join","target":"page_identity_needs_restore"},{"id":"e-page_identity_needs_restore-page_identity_restore-true","source":"page_identity_needs_restore","sourceHandle":"true","target":"page_identity_restore"},{"id":"e-page_identity_needs_restore-page_identity_result_join-false","source":"page_identity_needs_restore","sourceHandle":"false","target":"page_identity_result_join"},{"id":"e-page_identity_restore-page_identity_restored","source":"page_identity_restore","target":"page_identity_restored"},{"id":"e-page_identity_restored-page_identity_result_join","source":"page_identity_restored","target":"page_identity_result_join"},{"id":"e-page_identity_result_join-page_identity_result","source":"page_identity_result_join","target":"page_identity_result"},{"id":"e-open-group-if-group-search","source":"node-open-group","target":"node-if-group-search"},{"id":"e-if-group-search-sort-false","source":"node-if-group-search","sourceHandle":"false","target":"node-sort-posts"},{"id":"e-if-group-search-loop-true","source":"node-if-group-search","sourceHandle":"true","target":"node-group-pass-loop"},{"id":"e-group-pass-loop-body","source":"node-group-pass-loop","sourceHandle":"body","target":"node-open-group-keyword-search"},{"id":"e-open-group-keyword-search-gs-sort-posts","source":"node-open-group-keyword-search","target":"node-gs-sort-posts"},{"id":"e-gs-sort-posts-gs-collect-posts","source":"node-gs-sort-posts","target":"node-gs-collect-posts"},{"id":"e-gs-collect-posts-gs-extract-posts","source":"node-gs-collect-posts","target":"node-gs-extract-posts"},{"id":"e-gs-extract-posts-gs-collect-comments","source":"node-gs-extract-posts","target":"node-gs-collect-comments"},{"id":"e-gs-collect-comments-gs-extract-comments","source":"node-gs-collect-comments","target":"node-gs-extract-comments"},{"id":"e-group-pass-loop-done-merge","source":"node-group-pass-loop","sourceHandle":"done","target":"node-merge-group-search"},{"id":"e-extract-comments-merge","source":"node-extract-comments","target":"node-merge-group-search"},{"id":"e-merge-group-search-open-members","source":"node-merge-group-search","target":"node-open-members"}]'::jsonb) THEN
    RAISE EXCEPTION 'Gỡ V752: workflow 318 không phải bản V752 (đã có sửa khác), không ghi đè';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_engine_block_steps WHERE block_id = v_kw) THEN
    RAISE EXCEPTION 'Gỡ V752: block "[engine] fb_open_group_keyword_search" đã có dòng danh mục bước, gỡ dòng đó trước';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_workflows w, jsonb_array_elements(w.nodes) n WHERE w.id <> 318 AND (n->>'blockId') = v_kw::text) THEN
    RAISE EXCEPTION 'Gỡ V752: block "[engine] fb_open_group_keyword_search" còn được workflow khác dùng';
  END IF;
END $pre$;

UPDATE public.auto_workflows
   SET nodes = '[{"blockId":2860,"blockName":"fb_open_group_discussion","config":{},"id":"node-open-group","label":"Mở group","position":{"x":0,"y":0}},{"blockId":2861,"blockName":"fb_sort_group_posts","config":{},"id":"node-sort-posts","label":"Sắp xếp bài viết","position":{"x":260,"y":0}},{"blockId":2862,"blockName":"fb_collect_group_posts","config":{},"id":"node-collect-posts","label":"Tải bài viết","position":{"x":520,"y":0}},{"blockId":2863,"blockName":"fb_extract_data_from_group_posts","config":{},"id":"node-extract-posts","label":"Lọc data từ bài viết","position":{"x":780,"y":0}},{"blockId":2864,"blockName":"fb_collect_group_comments","config":{},"id":"node-collect-comments","label":"Tải comment","position":{"x":1040,"y":0}},{"blockId":2865,"blockName":"fb_extract_data_from_group_comments","config":{},"id":"node-extract-comments","label":"Lọc data từ comment","position":{"x":1300,"y":0}},{"blockId":2866,"blockName":"fb_find_group_data_summary","config":{},"id":"node-summary","label":"Tổng kết","position":{"x":1560,"y":0}},{"blockId":2876,"blockName":"fb_open_group_members","config":{},"id":"node-open-members","label":"Mở danh sách thành viên","position":{"x":1560,"y":180}},{"blockId":2877,"blockName":"fb_collect_group_members","config":{},"id":"node-collect-members","label":"Lấy thành viên group","position":{"x":1820,"y":180}},{"blockId":2838,"blockName":"if_else","config":{"condition":"vars.runAsPage === true && vars.pageIdentityRestoreOnly === true"},"id":"page_identity_restore_only","label":"Chỉ chuyển về danh tính ban đầu?","position":{"x":0,"y":-920},"systemType":"ifElse"},{"blockId":2838,"blockName":"if_else","config":{"condition":"vars.runAsPage === true && vars.pageIdentityReady !== true"},"id":"page_identity_needs_switch","label":"Cần chuyển sang Page?","position":{"x":0,"y":-790},"systemType":"ifElse"},{"blockId":2879,"blockName":"fb_get_current_identity_name","config":{},"id":"page_identity_original","label":"Nhớ danh tính ban đầu","position":{"x":-220,"y":-660}},{"blockId":2880,"blockName":"fb_switch_identity_by_name","config":{"identityNameFromVars":"runAsPageName"},"id":"page_identity_switch","label":"Chuyển sang Page đã chọn","position":{"x":-220,"y":-530}},{"blockId":2915,"blockName":"fb_campaign_page_identity_state","config":{"pageIdentityStateOperation":"ready"},"id":"page_identity_ready","label":"Kiểm tra đã chuyển Page","position":{"x":-220,"y":-400}},{"blockId":2840,"blockName":"merge","config":{"mode":"any"},"id":"page_identity_enter","label":"Chạy hành động chiến dịch","position":{"x":0,"y":-240},"systemType":"merge"},{"blockId":2915,"blockName":"fb_campaign_page_identity_state","config":{"pageIdentityStateOperation":"capture_result"},"id":"page_identity_capture_result","label":"Giữ kết quả hành động","position":{"x":0,"y":440}},{"blockId":2840,"blockName":"merge","config":{"mode":"any"},"id":"page_identity_restore_join","label":"Kết thúc phần hành động","position":{"x":400,"y":570},"systemType":"merge"},{"blockId":2838,"blockName":"if_else","config":{"condition":"vars.runAsPage === true && !!vars.originalIdentityName && (vars.pageIdentityRestoreOnly === true || vars.pageIdentityRestoreAfterTarget !== false)"},"id":"page_identity_needs_restore","label":"Cần chuyển về danh tính ban đầu?","position":{"x":400,"y":700},"systemType":"ifElse"},{"blockId":2880,"blockName":"fb_switch_identity_by_name","config":{"useOriginalIdentity":true},"id":"page_identity_restore","label":"Chuyển về danh tính ban đầu","position":{"x":180,"y":830}},{"blockId":2915,"blockName":"fb_campaign_page_identity_state","config":{"pageIdentityStateOperation":"restored"},"id":"page_identity_restored","label":"Kiểm tra đã chuyển về","position":{"x":180,"y":960}},{"blockId":2840,"blockName":"merge","config":{"mode":"any"},"id":"page_identity_result_join","label":"Kết thúc phiên Page","position":{"x":400,"y":1090},"systemType":"merge"},{"blockId":2915,"blockName":"fb_campaign_page_identity_state","config":{"pageIdentityStateOperation":"result"},"id":"page_identity_result","label":"Trả kết quả hành động","position":{"x":400,"y":1220}}]'::jsonb, edges = '[{"id":"e-open-sort","source":"node-open-group","target":"node-sort-posts"},{"id":"e-sort-collect-posts","source":"node-sort-posts","target":"node-collect-posts"},{"id":"e-collect-extract-posts","source":"node-collect-posts","target":"node-extract-posts"},{"id":"e-extract-posts-collect-comments","source":"node-extract-posts","target":"node-collect-comments"},{"id":"e-collect-comments-extract","source":"node-collect-comments","target":"node-extract-comments"},{"id":"e-extract-comments-open-members","source":"node-extract-comments","target":"node-open-members"},{"id":"e-open-members-collect","source":"node-open-members","target":"node-collect-members"},{"id":"e-collect-members-summary","source":"node-collect-members","target":"node-summary"},{"id":"e-page_identity_restore_only-page_identity_restore_join-true","source":"page_identity_restore_only","sourceHandle":"true","target":"page_identity_restore_join"},{"id":"e-page_identity_restore_only-page_identity_needs_switch-false","source":"page_identity_restore_only","sourceHandle":"false","target":"page_identity_needs_switch"},{"id":"e-page_identity_needs_switch-page_identity_original-true","source":"page_identity_needs_switch","sourceHandle":"true","target":"page_identity_original"},{"id":"e-page_identity_needs_switch-page_identity_enter-false","source":"page_identity_needs_switch","sourceHandle":"false","target":"page_identity_enter"},{"id":"e-page_identity_original-page_identity_switch","source":"page_identity_original","target":"page_identity_switch"},{"id":"e-page_identity_switch-page_identity_ready","source":"page_identity_switch","target":"page_identity_ready"},{"id":"e-page_identity_ready-page_identity_enter","source":"page_identity_ready","target":"page_identity_enter"},{"id":"e-page_identity_original-page_identity_restore_join","source":"page_identity_original","target":"page_identity_restore_join"},{"id":"e-page_identity_enter-node-open-group","source":"page_identity_enter","target":"node-open-group"},{"id":"e-node-summary-page_identity_capture_result","source":"node-summary","target":"page_identity_capture_result"},{"id":"e-page_identity_capture_result-page_identity_restore_join","source":"page_identity_capture_result","target":"page_identity_restore_join"},{"id":"e-page_identity_restore_join-page_identity_needs_restore","source":"page_identity_restore_join","target":"page_identity_needs_restore"},{"id":"e-page_identity_needs_restore-page_identity_restore-true","source":"page_identity_needs_restore","sourceHandle":"true","target":"page_identity_restore"},{"id":"e-page_identity_needs_restore-page_identity_result_join-false","source":"page_identity_needs_restore","sourceHandle":"false","target":"page_identity_result_join"},{"id":"e-page_identity_restore-page_identity_restored","source":"page_identity_restore","target":"page_identity_restored"},{"id":"e-page_identity_restored-page_identity_result_join","source":"page_identity_restored","target":"page_identity_result_join"},{"id":"e-page_identity_result_join-page_identity_result","source":"page_identity_result_join","target":"page_identity_result"}]'::jsonb, variables_schema = '[{"label":"Group URL/UID","name":"targetUrl","type":"string"},{"default":false,"label":"Tìm số điện thoại","name":"isFindPhone","type":"boolean"},{"default":false,"label":"Tìm link group Zalo","name":"isFindLinkGroupZalo","type":"boolean"},{"default":false,"label":"Tìm UID","name":"isFindUid","type":"boolean"},{"default":false,"label":"Tìm link bài post","name":"isFindPostLink","type":"boolean"},{"default":false,"label":"Tìm trên post","name":"isFindInPost","type":"boolean"},{"default":"most_relevant","label":"Sắp xếp post","name":"sortTypePost","type":"string"},{"default":10,"label":"Số post tối đa","name":"countPostFindData","type":"number"},{"default":false,"label":"Tìm trong comment","name":"isFindInComment","type":"boolean"},{"default":"most_relevant","label":"Sắp xếp comment","name":"sortTypeComment","type":"string"},{"default":30,"label":"Số comment tối đa","name":"countCommentFindData","type":"number"},{"default":false,"label":"Tìm thành viên group","name":"isFindInGroupMembers","type":"boolean"},{"default":100,"label":"Số thành viên tối đa","name":"countGroupMemberFindData","type":"number"},{"default":false,"label":"Tìm người tương tác mới","name":"isFindNewInteractors","type":"boolean"},{"default":false,"label":"Lọc từ khoá bài viết","name":"isFindPostByKeywords","type":"boolean"},{"default":"","label":"Từ khoá bài viết","name":"postKeywords","type":"string"},{"default":false,"label":"Lọc ý nghĩa bài viết bằng AI","name":"isFindPostByContentAI","type":"boolean"},{"default":"","label":"Ý nghĩa bài viết","name":"postContentAI","type":"string"},{"default":false,"label":"Lọc từ khoá comment","name":"isFindCommentByKeywords","type":"boolean"},{"default":"","label":"Từ khoá comment","name":"commentKeywords","type":"string"},{"default":false,"label":"Lọc ý nghĩa comment bằng AI","name":"isFindCommentByContentAI","type":"boolean"},{"default":"","label":"Ý nghĩa comment","name":"commentContentAI","type":"string"},{"default":false,"label":"Chạy bằng Page","name":"runAsPage","type":"boolean"},{"default":"","label":"ID Page","name":"runAsPageUid","type":"string"},{"default":"","label":"Tên Page","name":"runAsPageName","type":"string"},{"default":false,"label":"Đã chuyển Page trong lượt","name":"pageIdentityReady","type":"boolean"},{"default":"","label":"Danh tính ban đầu","name":"originalIdentityName","type":"string"},{"default":false,"label":"Chỉ chuyển về danh tính ban đầu","name":"pageIdentityRestoreOnly","type":"boolean"},{"default":true,"label":"Chuyển về sau target (chạy thử)","name":"pageIdentityRestoreAfterTarget","type":"boolean"}]'::jsonb,
       default_variables = '{"commentContentAI":"","commentKeywords":"","countCommentFindData":30,"countGroupMemberFindData":100,"countPostFindData":10,"isFindCommentByContentAI":false,"isFindCommentByKeywords":false,"isFindInComment":false,"isFindInGroupMembers":false,"isFindInPost":false,"isFindLinkGroupZalo":false,"isFindNewInteractors":false,"isFindPhone":true,"isFindPostByContentAI":false,"isFindPostByKeywords":false,"isFindPostLink":false,"isFindUid":false,"originalIdentityName":"","pageIdentityReady":false,"pageIdentityRestoreAfterTarget":true,"pageIdentityRestoreOnly":false,"postContentAI":"","postKeywords":"","runAsPage":false,"runAsPageName":"","runAsPageUid":"","sortTypeComment":"most_relevant","sortTypePost":"most_relevant","targetUrl":""}'::jsonb, updated_at = now()
 WHERE id = 318;
UPDATE public.auto_blocks SET code = $v752_block$
const raw = String(vars.targetUrl || vars.inputDataUid || input.raw || '').trim();
if (!raw) throw new Error('Thiếu link hoặc UID group');

function normalizeGroupUrl(value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';

  if (/^https?:\/\//i.test(trimmed) || /^(www\.)?facebook\.com\//i.test(trimmed)) {
    const urlText = /^https?:\/\//i.test(trimmed) ? trimmed : 'https://' + trimmed.replace(/^https?:\/\//i, '');
    try {
      const url = new URL(urlText);
      const parts = url.pathname.split('/').filter(Boolean);
      const groupIndex = parts.findIndex(part => part.toLowerCase() === 'groups');
      if (groupIndex >= 0 && parts[groupIndex + 1]) {
        return 'https://www.facebook.com/groups/' + parts[groupIndex + 1];
      }
      url.hash = '';
      url.search = '';
      return url.href.replace(/\/+$/g, '');
    } catch {}
  }

  const cleaned = trimmed.replace(/^\/+|\/+$/g, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts[0] && parts[0].toLowerCase() === 'groups' && parts[1]) {
    return 'https://www.facebook.com/groups/' + parts[1];
  }
  return 'https://www.facebook.com/groups/' + cleaned;
}

const groupUrl = normalizeGroupUrl(raw);
vars.findDataGroupUrl = groupUrl;

const needsFeed = vars.isFindInPost === true || vars.isFindInComment === true || vars.isFindPostLink === true || vars.isFindNewInteractors === true;
if (!needsFeed) {
  return { groupUrl, skippedFeed: true };
}

helpers.log('Mở group ' + (String(vars.inputDataName || '').trim() || groupUrl));

await page.navigate(groupUrl);
await helpers.sleep(5000, signal);
await helpers.logRunEvent({
  eventType: 'open_group',
  eventName: 'Mở group',
  targetType: 'group',
  status: 'success',
  isUserVisible: false,
  targetUrl: groupUrl,
  message: 'Đã mở group ' + (String(vars.inputDataName || '').trim() || groupUrl)
});

try {
  const discussionTab = await helpers.element('fb_group_discussion_tab');
  if (await page.$(discussionTab)) {
    await page.click(discussionTab);
    await helpers.logRunEvent({
      eventType: 'open_discussion_tab',
      eventName: 'Mở tab thảo luận',
      targetType: 'group',
      status: 'success',
      isUserVisible: false,
      xpath: discussionTab,
      targetUrl: groupUrl
    });
    await helpers.sleep(2000, signal);
  }
} catch {}

return { groupUrl };
$v752_block$, updated_at = now()
 WHERE id = 2860 AND md5(code) = '9f3853f97a32fc29226cabd71af96539';
UPDATE public.auto_blocks SET code = $v752_block$// Opt-in for comment feeds; the existing find-data branch below stays unchanged.
if (input.commentFeedSort === true) {
  const sortType = ['most_relevant', 'new_posts'].includes(vars.commentPostSort)
    ? vars.commentPostSort : 'recent_activity';
  const labels = {
    most_relevant: 'Phù hợp nhất',
    recent_activity: 'Hoạt động mới đây',
    new_posts: 'Bài viết mới'
  };
  const optionNames = {
    most_relevant: 'fb_feed_most_relevant_post_option',
    recent_activity: 'fb_recent_activity_post_btn',
    new_posts: 'fb_new_post_btn'
  };
  const checkAbort = () => {
    if (signal && signal.aborted) throw new Error('Đã hủy sắp xếp bài viết');
  };
  const recordSort = async (status, reason, message, xpath) => {
    helpers.log(message);
    await helpers.logRunEvent({
      eventType: 'sort_posts',
      eventName: 'Sắp xếp bài viết',
      targetType: 'feed',
      status,
      isUserVisible: false,
      message,
      ...(xpath ? { xpath } : {}),
      debugData: { sortType, reason }
    });
    return { postSort: sortType, postSortApplied: status === 'success', postSortReason: reason };
  };
  checkAbort();
  let menuOpened = false;
  try {
    const sortButton = await helpers.element('fb_feed_post_sort_button');
    checkAbort();
    const button = await page.$(sortButton);
    checkAbort();
    if (!button) {
      return await recordSort('skipped', 'sort_unavailable',
        'ℹ️ Trang này không có tùy chọn sắp xếp bài viết; giữ thứ tự đang hiển thị.');
    }
    await page.click(sortButton);
    menuOpened = true;
    await helpers.sleep(1000, signal);
    checkAbort();
    const option = await helpers.element(optionNames[sortType]);
    checkAbort();
    const available = await page.$(option);
    checkAbort();
    if (!available) {
      await page.press('Escape');
      menuOpened = false;
      checkAbort();
      return await recordSort('skipped', 'option_unavailable',
        'ℹ️ Trang này không có lựa chọn “' + labels[sortType] + '”; giữ thứ tự đang hiển thị.');
    }
    await page.click(option);
    menuOpened = false;
    await helpers.sleep(2500, signal);
    checkAbort();
    return await recordSort('success', 'selected',
      'Đã sắp xếp bài viết: ' + labels[sortType] + '.', option);
  } catch (err) {
    checkAbort();
    if (menuOpened) {
      try { await page.press('Escape'); } catch (_) {}
      checkAbort();
    }
    return await recordSort('failed', 'sort_failed',
      'Không đổi được sắp xếp bài viết; tiếp tục theo thứ tự đang hiển thị.');
  }
}


const needsFeed = vars.isFindInPost === true || vars.isFindInComment === true || vars.isFindPostLink === true || vars.isFindNewInteractors === true;
if (!needsFeed) {
  const skippedSort = String(vars.sortTypePost || input.sortTypePost || 'most_relevant');
  return { postSort: skippedSort, skippedFeed: true };
}

const sortType = String(vars.sortTypePost || input.sortTypePost || 'most_relevant');
if (sortType === 'most_relevant') {
  await helpers.logRunEvent({
    eventType: 'sort_posts',
    eventName: 'Sắp xếp bài viết',
    targetType: 'feed',
    status: 'success',
    isUserVisible: false,
    message: 'Giữ sắp xếp phù hợp nhất',
    debugData: { sortType }
  });
  return { postSort: sortType };
}

try {
  const sortButton = await helpers.element('fb_most_relevant_btn');
  if (await page.$(sortButton)) {
    await page.click(sortButton);
    await helpers.sleep(1000, signal);
    const optionName = sortType === 'new_posts' ? 'fb_new_post_btn' : 'fb_recent_activity_post_btn';
    const option = await helpers.element(optionName);
    if (await page.$(option)) {
      await page.click(option);
      await helpers.sleep(2500, signal);
      await helpers.logRunEvent({
        eventType: 'sort_posts',
        eventName: 'Sắp xếp bài viết',
        targetType: 'feed',
        status: 'success',
        isUserVisible: false,
        xpath: option,
        message: 'Đã đổi sắp xếp bài viết',
        debugData: { sortType, optionName }
      });
    }
  }
} catch (err) {
  const message = err && err.message ? err.message : String(err);
  helpers.log('Không đổi được sắp xếp bài viết: ' + message);
  await helpers.logRunEvent({
    eventType: 'sort_posts',
    eventName: 'Sắp xếp bài viết',
    targetType: 'feed',
    status: 'failed',
    isUserVisible: false,
    message,
    debugData: { sortType }
  });
}

return { postSort: sortType };
$v752_block$, updated_at = now()
 WHERE id = 2861 AND md5(code) = '5e15c961287d07745c833b2309652123';
UPDATE public.auto_blocks SET code = $v752_block$
const needsFeed = vars.isFindInPost === true || vars.isFindInComment === true || vars.isFindPostLink === true || vars.isFindNewInteractors === true;
if (!needsFeed) {
  vars.findDataPosts = [];
  return { posts: [], skippedFeed: true };
}

const limit = Math.max(1, Number(vars.countPostFindData || input.countPostFindData || 10));
const collectPostDetails = vars.isFindInPost === true || vars.isFindPostLink === true;
const useUidOnlyPostScan = vars.isFindNewInteractors === true && collectPostDetails !== true;

const selectors = {
  posts: await helpers.element('fb_post_in_uid'),
  seeMore: await helpers.element('fb_see_more_content_post_btn'),
  uidInPost: await helpers.element('fb_uid_in_post_in_uid'),
  content: await helpers.element('fb_content_in_post_in_uid'),
  rawPostLink: await helpers.element('RawPostLinkInUid'),
  postLink: await helpers.element('PostLinkInUid')
};
const collectPostLinks = true;

const posts = await page.evaluate(`
  const selectors = __args[0];
  const limit = __args[1];
  const collectPostLinks = __args[2] === true;

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function xpathAll(xpath, root) {
    const out = [];
    if (!xpath) return out;
    const context = root || document;
    try {
      const result = document.evaluate(xpath, context, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (let i = 0; i < result.snapshotLength; i++) out.push(result.snapshotItem(i));
    } catch {}
    const filtered = out.filter(Boolean);
    if (root && root !== document && root.nodeType === 1) {
      return filtered.filter(el => el === root || (root.contains && root.contains(el)));
    }
    return filtered;
  }

  function clickSynthetic(el) {
    if (!el) return;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch {}
    const init = { bubbles: true, cancelable: true, view: window };
    try { el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {}
    try { el.dispatchEvent(new MouseEvent('mousedown', init)); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {}
    try { el.dispatchEvent(new MouseEvent('mouseup', init)); } catch {}
    try { el.click(); } catch {}
  }

  function simulateFocusin(element) {
    if (!element) return;
    try {
      let event = new FocusEvent("focusin", {
        view: window,
        bubbles: true,
        cancelable: true,
      });

      element.dispatchEvent(event);
    } catch {
      try { element.dispatchEvent(new Event('focusin', { bubbles: true, cancelable: true })); } catch {}
    }
  }

  function hrefOf(el) {
    return el ? (el.href || el.getAttribute('href') || '') : '';
  }

  function cleanPostHref(href) {
    if (!href) return '';
    try {
      const url = new URL(href, location.href);
      if (/^(m|mbasic|mobile)\.facebook\.com$/i.test(url.hostname)) {
        url.hostname = 'www.facebook.com';
      }
      url.hash = '';
      Array.from(url.searchParams.keys()).forEach(key => {
        if (
          key.startsWith('__') ||
          key === 'mibextid' ||
          key === 'ref' ||
          key === 'locale' ||
          key === 'comment_id' ||
          key === 'reply_comment_id'
        ) {
          url.searchParams.delete(key);
        }
      });
      return url.href;
    } catch {
      return String(href || '').trim();
    }
  }

  function normalizeHref(href) {
    return cleanPostHref(href);
  }

  function isCommentPermalink(href) {
    if (!href) return false;
    try {
      const url = new URL(href, location.href);
      if (url.searchParams.has('comment_id') || url.searchParams.has('reply_comment_id')) return true;
      const rawQuery = String(url.search || '').toLowerCase();
      return rawQuery.includes('comment_id=') || rawQuery.includes('reply_comment_id=');
    } catch {
      const raw = String(href || '').toLowerCase();
      return raw.includes('comment_id=') || raw.includes('reply_comment_id=');
    }
  }

  function isPostPermalink(href) {
    if (!href || isCommentPermalink(href)) return false;
    return href.includes('/posts/') || href.includes('story_fbid=');
  }

  function firstPostLink(post) {
    const links = xpathAll(selectors.postLink, post)
      .map(el => normalizeHref(hrefOf(el)))
      .filter(Boolean)
      .filter(isPostPermalink);
    return links[0] || '';
  }

  async function resolvePostLink(post) {
    let rawPostLink = '';
    let postLink = firstPostLink(post);
    if (postLink) return { rawPostLink, postLink };

    const rawLinks = xpathAll(selectors.rawPostLink, post)
      .filter(el => !isCommentPermalink(normalizeHref(hrefOf(el))))
      .slice(0, 5);
    for (const rawLinkEl of rawLinks) {
      rawPostLink = rawPostLink || cleanPostHref(hrefOf(rawLinkEl));
      try { rawLinkEl.scrollIntoView({ block: 'center', inline: 'nearest' }); } catch {}
      simulateFocusin(rawLinkEl);
      await delay(500);
      postLink = firstPostLink(post);
      if (postLink) break;
    }

    return { rawPostLink, postLink };
  }

  function extractUid(href) {
    if (!href) return '';
    try {
      const url = new URL(href, location.href);
      const id = url.searchParams.get('id');
      if (id) return id;
      const parts = url.pathname.split('/').filter(Boolean);
      const userIndex = parts.indexOf('user');
      if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1];
      return parts[parts.length - 1] || '';
    } catch {
      return String(href || '').trim();
    }
  }

  let postElements = xpathAll(selectors.posts);
  const startedAt = Date.now();
  let stableCount = 0;
  while (postElements.length < limit && Date.now() - startedAt < 5 * 60 * 1000 && stableCount < 2) {
    const oldCount = postElements.length;
    if (postElements.length > 0) {
      postElements[postElements.length - 1].scrollIntoView(true);
    }
    await delay(2500);
    postElements = xpathAll(selectors.posts);
    stableCount = postElements.length <= oldCount ? stableCount + 1 : 0;
  }

  const rows = [];
  const selected = postElements.slice(0, limit);
  for (let i = 0; i < selected.length; i++) {
    const post = selected[i];
    try {
      const seeMoreButtons = xpathAll(selectors.seeMore, post).filter(isVisible).slice(0, 5);
      for (const btn of seeMoreButtons) {
        clickSynthetic(btn);
        await delay(300);
      }
    } catch {}

    const contentParts = xpathAll(selectors.content, post)
      .map(el => (el.innerText || el.textContent || '').trim())
      .filter(Boolean);
    const content = Array.from(new Set(contentParts)).join('\\n').trim() || (post.innerText || post.textContent || '').trim();
    const authorLink = xpathAll(selectors.uidInPost, post)[0];
    const authorUrl = authorLink ? (authorLink.href || authorLink.getAttribute('href') || '') : '';
    const authorName = authorLink ? (authorLink.innerText || authorLink.textContent || '').trim() : '';
    const linkInfo = collectPostLinks ? await resolvePostLink(post) : { rawPostLink: '', postLink: '' };
    rows.push({
      index: i + 1,
      content,
      authorUrl,
      authorName,
      authorUid: extractUid(authorUrl),
      rawPostLink: linkInfo.rawPostLink || '',
      postLink: linkInfo.postLink || ''
    });
  }

  return rows;
`, selectors, limit, collectPostLinks);

vars.findDataPosts = Array.isArray(posts) ? posts : [];
helpers.log('Đã tải ' + vars.findDataPosts.length + ' bài viết trong group');
await helpers.logRunEvent({
  eventType: 'scroll_feed',
  eventName: 'Cuộn feed',
  targetType: 'feed',
  status: 'success',
  isUserVisible: false,
  xpath: selectors.posts,
  message: 'Đã cuộn feed để tải bài viết',
  debugData: { limit, collectPostLinks, useUidOnlyPostScan }
});
await helpers.logRunEvent({
  eventType: 'collect_posts',
  eventName: 'Lấy danh sách bài post',
  targetType: 'post',
  status: 'success',
  isUserVisible: true,
  xpath: selectors.posts,
  elementCount: vars.findDataPosts.length,
  message: 'Lấy được ' + vars.findDataPosts.length + ' bài viết trong group',
  debugData: { limit, collectPostLinks }
});
return { posts: vars.findDataPosts };
$v752_block$, updated_at = now()
 WHERE id = 2862 AND md5(code) = '9d000b94701a3e6c8092eb362718a12d';
UPDATE public.auto_blocks SET code = $v752_block$// Centralized AI find-data filter via ai_using.
const __aiFindDataUsingCode = "fb_extract_data_from_group_posts_ai_filter_v2";
const __extractAIText = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (Array.isArray(value)) return value.map(__extractAIText).filter(Boolean).join('\n').trim();
  if (typeof value === 'object') {
    const data = value;
    const direct = data.content ?? data.data ?? data.Data ?? data.text ?? data.output ?? data.response ?? data.message ?? data.Message ?? data.answer ?? data.result;
    if (direct !== undefined && direct !== null && direct !== value) {
      const directText = __extractAIText(direct);
      if (directText) return directText;
    }
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  return String(value || '').trim();
};
// AI lọc bài / comment: thử lại rồi gọi mô hình dự phòng. Câu trả lời phải là JSON có "matched" true / false, sai khuôn cũng tính là lỗi.
// Lỗi không thử lại được (hết tiền, sai khoá, thiếu cấu hình) thì chuyển ngay sang mô hình dự phòng.
const __AI_FILTER_FALLBACK_CODE = 'fb_ai_content_filter_fallback'
const __AI_FILTER_UNAVAILABLE = 'AI lọc bài tạm thời không dùng được'
async function __aiFilterCall(usingCode, payload) {
  const readText = result => {
    const value = result && (result.content ?? result.data ?? result.text ?? result.output ?? result.response)
    if (typeof value === 'string') return value
    if (value === undefined || value === null) return ''
    try { return JSON.stringify(value) } catch (e) { return String(value) }
  }
  const usable = result => {
    if (!result || result.ok !== true) return false
    const text = readText(result).trim()
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
    const body = (fenced ? fenced[1] : text).trim()
    const start = body.indexOf('{')
    const end = body.lastIndexOf('}')
    if (start < 0 || end <= start) return false
    try {
      const parsed = JSON.parse(body.slice(start, end + 1))
      return typeof parsed.matched === 'boolean' || typeof parsed.match === 'boolean'
    } catch (e) {
      return false
    }
  }
  const hopeless = message => /lỗi (?:400|401|402|403|404)\b|Không tìm thấy cấu hình AI|Thiếu mã cấu hình AI|no credits|insufficient|credit_balance/i.test(message)
  const abortSignal = typeof signal !== 'undefined' ? signal : undefined
  const plan = [[usingCode, 3], [__AI_FILTER_FALLBACK_CODE, 2]]
  let lastError = 'AI lỗi'
  for (const [code, tries] of plan) {
    for (let attempt = 0; attempt < tries; attempt++) {
      if (attempt > 0) await helpers.sleep(attempt === 1 ? 2000 : 5000, abortSignal)
      const result = await helpers.callAIUsing(code, payload)
      if (result && result.unsupported) return result
      if (usable(result)) return result
      lastError = result && result.ok === true ? 'AI trả lời sai khuôn' : String((result && (result.error || result.message)) || 'AI lỗi')
      if (hopeless(lastError)) break
    }
  }
  throw new Error(__AI_FILTER_UNAVAILABLE + ' (' + String(lastError).slice(0, 200) + ')')
}
const __callCentralAI = async (usingCode, payload) => {
  if (!usingCode) throw new Error('Thiếu mã cấu hình AI');
  if (typeof helpers.callAIUsing !== 'function') throw new Error('Runtime chưa hỗ trợ helper callAIUsing');
  const result = await __aiFilterCall(usingCode, payload || {});
  if (result && result.unsupported) throw new Error('Runtime chưa hỗ trợ helper callAIUsing');
  if (!result || result.ok !== true) throw new Error(String(result && result.error ? result.error : 'AI lỗi'));
  return result;
};
const __splitMeaningTraits = (prompt) => {
  const lines = String(prompt || '')
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  return lines.length > 0 ? lines : [String(prompt || '').trim()].filter(Boolean);
};
const __extractJsonText = (raw) => {
  const trimmed = String(raw || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const text = (fenced ? fenced[1] : trimmed).trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
};
const checkMeaningAI = async (options = {}) => {
  const prompt = String(options.prompt || '').trim();
  const contentText = String(options.contentText || '').trim();
  const entityType = String(options.entityType || 'content').trim() || 'content';
  const traits = __splitMeaningTraits(prompt);
  const criteria = traits.map((trait, index) => (index + 1) + '. ' + trait).join('\n');
  const result = await __callCentralAI(__aiFindDataUsingCode, {
    prompt,
    criteria,
    entity_type: entityType,
    entityType,
    content: JSON.stringify(contentText),
    contentText
  });
  const rawResult = __extractAIText(result && (result.content ?? result.data ?? result.text ?? result.output ?? result.response ?? result.rawResponse ?? result));
  let matched = false;
  let reason = '';
  try {
    const parsed = JSON.parse(__extractJsonText(rawResult));
    matched = parsed.matched === true || parsed.match === true || String(parsed.result || parsed.checkResult || '').toLowerCase() === 'matched';
    reason = String(parsed.reason || parsed.explanation || parsed.message || '').trim();
  } catch {
    const normalized = rawResult.toLowerCase();
    matched = normalized.includes('matched') || normalized.includes('true') || normalized.includes('phù hợp') || normalized.includes('phu hop') || normalized.includes('có');
    reason = rawResult.slice(0, 500);
  }
  return {
    ok: true,
    matched,
    checkResult: matched ? 'matched' : 'not_matched',
    prompt,
    finalPrompt: String(result.renderedUserPrompt || result.rendered_user_prompt || ''),
    rawResult,
    reason,
    provider: result.provider || '',
    model: result.model || ''
  };
};


function ensureResults() {
  if (!vars.findDataResults || typeof vars.findDataResults !== 'object') {
    vars.findDataResults = {};
  }
  const results = vars.findDataResults;
  if (!Array.isArray(results.phones)) results.phones = [];
  if (!Array.isArray(results.linkGroupZalos)) results.linkGroupZalos = [];
  if (!Array.isArray(results.uids)) results.uids = [];
  if (!Array.isArray(results.uidProfiles)) results.uidProfiles = [];
  if (!Array.isArray(results.phoneProfiles)) results.phoneProfiles = [];
  if (!Array.isArray(results.postLinks)) results.postLinks = [];
  if (!Array.isArray(results.groupMembers)) results.groupMembers = [];
  if (!results.sourceData || typeof results.sourceData !== 'object') results.sourceData = {};
  if (!results.sourceData.post || typeof results.sourceData.post !== 'object') results.sourceData.post = {};
  if (!Array.isArray(results.sourceData.post.phones)) results.sourceData.post.phones = [];
  if (!Array.isArray(results.sourceData.post.linkGroupZalos)) results.sourceData.post.linkGroupZalos = [];
  if (!Array.isArray(results.sourceData.post.uids)) results.sourceData.post.uids = [];
  if (!Array.isArray(results.sourceData.post.postLinks)) results.sourceData.post.postLinks = [];
  if (!results.sourceData.newInteractors || typeof results.sourceData.newInteractors !== 'object') results.sourceData.newInteractors = {};
  if (!Array.isArray(results.sourceData.newInteractors.uids)) results.sourceData.newInteractors.uids = [];
  return results;
}

function normalizeKeywordText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}
function keywordList() {
  return String(vars.postKeywords || '')
    .split(',')
    .map(x => normalizeKeywordText(x.trim()))
    .filter(Boolean);
}

function matchesContent(text) {
  if (!vars.isFindPostByKeywords) return true;
  const words = keywordList();
  if (words.length === 0) return true;
  const haystack = normalizeKeywordText(text);
  return words.some(word => haystack.includes(word));
}

function isMeaningAiEnabled() {
  return vars.isFindPostByContentAI === true && String(vars.postContentAI || '').trim().length > 0;
}

function createEmptyMeaningAiCheck() {
  return {
    ok: true,
    matched: true,
    checkResult: '',
    prompt: String(vars.postContentAI || ''),
    finalPrompt: '',
    rawResult: '',
    reason: '',
    error: ''
  };
}

function normalizeMeaningAiCheck(result) {
  if (result && result.unsupported) {
    return {
      ok: false,
      matched: false,
      checkResult: 'error',
      prompt: String(vars.postContentAI || ''),
      finalPrompt: '',
      rawResult: '',
      reason: 'Runtime chưa hỗ trợ helper callAIUsing',
      error: 'Runtime chưa hỗ trợ helper callAIUsing'
    };
  }
  const raw = result && typeof result === 'object' ? result : {};
  const checkResult = String(raw.checkResult || raw.check_result || (raw.ok === true ? (raw.matched === true ? 'matched' : 'not_matched') : 'error'));
  return {
    ok: raw.ok === true,
    matched: raw.matched === true,
    checkResult,
    prompt: String(raw.prompt || vars.postContentAI || ''),
    finalPrompt: String(raw.finalPrompt || raw.final_prompt || ''),
    rawResult: String(raw.rawResult || raw.raw_result || ''),
    reason: String(raw.reason || raw.error || ''),
    error: String(raw.error || '')
  };
}

async function checkMeaningAi(content, entityType) {
  if (!isMeaningAiEnabled()) return createEmptyMeaningAiCheck();
  const result = await checkMeaningAI({
    contentText: String(content || ''),
    prompt: String(vars.postContentAI || ''),
    entityType
  });
  return normalizeMeaningAiCheck(result);
}

function isMeaningAiAccepted(aiCheck) {
  return !isMeaningAiEnabled() || (aiCheck && aiCheck.ok === true && aiCheck.matched === true);
}

function isMeaningAiFailed(aiCheck) {
  return isMeaningAiEnabled() && (!aiCheck || aiCheck.ok !== true);
}

function getMeaningAiMessage(aiCheck) {
  if (isMeaningAiFailed(aiCheck)) return 'Lỗi kiểm tra ý nghĩa AI: ' + String(aiCheck && (aiCheck.error || aiCheck.reason) ? (aiCheck.error || aiCheck.reason) : 'Không rõ nguyên nhân');
  if (isMeaningAiEnabled() && aiCheck && aiCheck.matched !== true) return 'Không đúng ý nghĩa AI';
  return 'Đúng ý nghĩa AI';
}

function buildFilterData(matchedKeyword, aiCheck) {
  const keywordEnabled = vars.isFindPostByKeywords === true && String(vars.postKeywords || '').trim().length > 0;
  const rawResult = String(aiCheck && aiCheck.rawResult ? aiCheck.rawResult : '');
  const reason = String(aiCheck && aiCheck.reason ? aiCheck.reason : '');
  return {
    keywordEnabled,
    keyword: keywordEnabled ? String(vars.postKeywords || '') : null,
    matchedKeyword: keywordEnabled ? matchedKeyword : null,
    aiPrompt: String(vars.postContentAI || '') || null,
    aiFinalPrompt: String(aiCheck && aiCheck.finalPrompt ? aiCheck.finalPrompt : ''),
    aiRawResult: rawResult,
    aiCheckResult: String(aiCheck && aiCheck.checkResult ? aiCheck.checkResult : ''),
    aiMatched: aiCheck && typeof aiCheck.matched === 'boolean' ? aiCheck.matched : null,
    aiReason: reason || null,
    aiResult: rawResult || null
  };
}


function normalizePhone(value) {
  const raw = String(value || '').trim();
  const compact = raw.replace(/[\s.\-]/g, '');
  let digits = compact.replace(/[^\d+]/g, '');
  if (digits.startsWith('+84')) digits = '0' + digits.slice(3);
  else if (digits.startsWith('84')) digits = '0' + digits.slice(2);
  digits = digits.replace(/\D/g, '');
  if (/^0[35789]\d{8}$/.test(digits)) return digits;
  return '';
}

function findPhones(text) {
  const matches = String(text || '').match(/(?:\+84|84|0)[\s.\-]?[35789](?:[\s.\-]?\d){8}\b/g) || [];
  return matches.map(normalizePhone).filter(Boolean);
}

function findZaloLinks(text) {
  const matches = String(text || '').match(/(?:https?:\/\/)?zalo\.me\/g\/[a-z0-9]+/gi) || [];
  return matches.map(x => x.trim()).filter(Boolean);
}

function unique(arr) {
  return Array.from(new Set((arr || []).map(x => String(x || '').trim()).filter(Boolean)));
}

function authorUidFromItem(item) {
  const rawHref = String(item && item.authorUrl ? item.authorUrl : '').trim();
  const fallbackUid = String(item && item.authorUid ? item.authorUid : '').trim();

  try {
    const url = new URL(rawHref, 'https://www.facebook.com');
    const parts = url.pathname
      .split('/')
      .map(part => {
        try { return decodeURIComponent(part); } catch { return part; }
      })
      .map(part => part.trim())
      .filter(Boolean);
    const lowerParts = parts.map(part => part.toLowerCase());
    const firstPathPart = lowerParts[0] || '';

    if (firstPathPart === 'profile.php') {
      const id = url.searchParams.get('id');
      return id ? id.trim() : '';
    }

    const userIndex = lowerParts.indexOf('user');
    if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1];

    if (firstPathPart === 'groups') return '';

    const blockedPathParts = new Set(['posts', 'permalink', 'permalink.php', 'story.php', 'photo.php', 'photos', 'watch', 'reel', 'videos', 'video.php']);
    if (lowerParts.some(part => blockedPathParts.has(part))) return '';

    if (parts.length === 1 && parts[0]) return parts[0];
  } catch {}

  return fallbackUid;
}

const results = ensureResults();
const sourcePost = results.sourceData.post;
const sourceNewInteractors = results.sourceData.newInteractors;
const posts = Array.isArray(input.posts) ? input.posts : (Array.isArray(vars.findDataPosts) ? vars.findDataPosts : []);

let matchedPosts = 0;
const postFilterEnabled = (
  vars.isFindPostByKeywords === true && String(vars.postKeywords || '').trim().length > 0
) || (
  vars.isFindPostByContentAI === true && String(vars.postContentAI || '').trim().length > 0
);
const matchedPostIndexes = [];
vars.findDataPostFilterEnabled = postFilterEnabled;
vars.findDataMatchedPostIndexes = [];


if (vars.isFindInPost || vars.isFindInComment || vars.isFindPostLink || vars.isFindNewInteractors) {
  for (let postLoopIndex = 0; postLoopIndex < posts.length; postLoopIndex++) {
    const post = posts[postLoopIndex];
    const content = String(post && post.content ? post.content : '');
    const postIndexForFilter = Math.max(1, Number(post && post.index ? post.index : postLoopIndex + 1));
    const contentMatches = matchesContent(content);
    const shouldExtractPostData = vars.isFindInPost || vars.isFindPostLink;
    const shouldFilterPostForComments = vars.isFindInComment === true && postFilterEnabled;
    const shouldEvaluatePostContent = shouldExtractPostData || shouldFilterPostForComments;
    const meaningAiCheck = shouldEvaluatePostContent && contentMatches ? await checkMeaningAi(content, 'post') : createEmptyMeaningAiCheck();
    const meaningAiAccepted = isMeaningAiAccepted(meaningAiCheck);
    const postAuthorUidForLog = authorUidFromItem(post);
    const postAuthorNameForLog = String(post && post.authorName ? post.authorName : '').trim();
    const postPhonesForLog = findPhones(content);
    const postZaloLinksForLog = findZaloLinks(content);
    const postLinksForLog = post && post.postLink ? [String(post.postLink)] : [];

    if (shouldEvaluatePostContent && !contentMatches) {
      await helpers.logRunEvent({
        eventType: 'extract_post_data',
        eventName: 'Lấy thông tin bài post',
        targetType: 'post',
        status: 'skipped',
        isUserVisible: true,
        itemIndex: post && post.index ? post.index : null,
        targetUrl: String(post && post.postLink ? post.postLink : ''),
        message: 'Không chứa keyword',
        extractedData: {
          entity: {
            type: 'post',
            url: String(post && post.postLink ? post.postLink : ''),
            name: postAuthorNameForLog || null,
            uid: postAuthorUidForLog || null,
            contentText: content
          },
          filters: buildFilterData(false, createEmptyMeaningAiCheck()),
          values: {
            phones: postPhonesForLog,
            zaloGroupLinks: postZaloLinksForLog,
            postLinks: postLinksForLog,
            uids: unique([postAuthorUidForLog].filter(Boolean))
          }
        },
        debugData: {
          postIndex: post && post.index ? post.index : null,
          authorName: postAuthorNameForLog,
          authorUrl: String(post && post.authorUrl ? post.authorUrl : ''),
          rawPostLink: String(post && post.rawPostLink ? post.rawPostLink : '')
        }
      });
    }

    if (shouldEvaluatePostContent && contentMatches && !meaningAiAccepted) {
      await helpers.logRunEvent({
        eventType: 'extract_post_data',
        eventName: 'Lấy thông tin bài post',
        targetType: 'post',
        status: isMeaningAiFailed(meaningAiCheck) ? 'failed' : 'skipped',
        isUserVisible: true,
        itemIndex: post && post.index ? post.index : null,
        targetUrl: String(post && post.postLink ? post.postLink : ''),
        message: getMeaningAiMessage(meaningAiCheck),
        extractedData: {
          entity: {
            type: 'post',
            url: String(post && post.postLink ? post.postLink : ''),
            name: postAuthorNameForLog || null,
            uid: postAuthorUidForLog || null,
            contentText: content
          },
          filters: buildFilterData(true, meaningAiCheck),
          values: {
            phones: postPhonesForLog,
            zaloGroupLinks: postZaloLinksForLog,
            postLinks: postLinksForLog,
            uids: unique([postAuthorUidForLog].filter(Boolean))
          }
        },
        debugData: {
          postIndex: post && post.index ? post.index : null,
          authorName: postAuthorNameForLog,
          authorUrl: String(post && post.authorUrl ? post.authorUrl : ''),
          rawPostLink: String(post && post.rawPostLink ? post.rawPostLink : '')
        }
      });
    }

    if (shouldEvaluatePostContent && contentMatches && meaningAiAccepted) {
      matchedPosts++;
      if (postFilterEnabled) matchedPostIndexes.push(postIndexForFilter);

      if (vars.isFindInPost && vars.isFindPhone) {
        const phones = findPhones(content);
        results.phones.push(...phones);
        sourcePost.phones.push(...phones);
        for (const phone of phones) {
          results.phoneProfiles.push({
            phone,
            name: postAuthorNameForLog,
            uid: authorUidFromItem(post),
            url: String(post && post.authorUrl ? post.authorUrl : ''),
            source: 'post'
          });
        }
      }
      if (vars.isFindInPost && vars.isFindLinkGroupZalo) {
        const linkGroupZalos = findZaloLinks(content);
        results.linkGroupZalos.push(...linkGroupZalos);
        sourcePost.linkGroupZalos.push(...linkGroupZalos);
      }
      const authorUid = authorUidFromItem(post);
      if (vars.isFindInPost && vars.isFindUid && authorUid) {
        results.uids.push(authorUid);
        sourcePost.uids.push(authorUid);
        results.uidProfiles.push({
          uid: authorUid,
          name: postAuthorNameForLog,
          url: String(post && post.authorUrl ? post.authorUrl : ''),
          source: 'post'
        });
      }
      if (vars.isFindPostLink && post && post.postLink) {
        results.postLinks.push(String(post.postLink));
        sourcePost.postLinks.push(String(post.postLink));
      }
    }
    const newInteractorUid = authorUidFromItem(post);
    if (vars.isFindNewInteractors && vars.isFindUid && newInteractorUid) {
      results.uids.push(newInteractorUid);
      sourceNewInteractors.uids.push(newInteractorUid);
      results.uidProfiles.push({
        uid: newInteractorUid,
        name: postAuthorNameForLog,
        url: String(post && post.authorUrl ? post.authorUrl : ''),
        source: 'new_interactor'
      });
    }
    const shouldLogPostExtract = (shouldEvaluatePostContent && contentMatches && meaningAiAccepted) || (vars.isFindNewInteractors && vars.isFindUid && newInteractorUid);
    if (shouldLogPostExtract) {
      await helpers.logRunEvent({
        eventType: 'extract_post_data',
        eventName: 'Lấy thông tin bài post',
        targetType: 'post',
        status: 'success',
        isUserVisible: true,
        itemIndex: post && post.index ? post.index : null,
        targetUrl: String(post && post.postLink ? post.postLink : ''),
        message: 'Đã duyệt bài viết' + (post && post.index ? ' #' + post.index : ''),
        extractedData: {
          entity: {
            type: 'post',
            url: String(post && post.postLink ? post.postLink : ''),
            name: postAuthorNameForLog || null,
            uid: postAuthorUidForLog || newInteractorUid || null,
            contentText: content
          },
          filters: buildFilterData(contentMatches, meaningAiCheck),
          values: {
            phones: postPhonesForLog,
            zaloGroupLinks: postZaloLinksForLog,
            postLinks: postLinksForLog,
            uids: unique([postAuthorUidForLog, newInteractorUid].filter(Boolean))
          }
        },
        debugData: {
          postIndex: post && post.index ? post.index : null,
          authorName: postAuthorNameForLog,
          authorUrl: String(post && post.authorUrl ? post.authorUrl : ''),
          rawPostLink: String(post && post.rawPostLink ? post.rawPostLink : ''),
          source: vars.isFindNewInteractors ? 'new_interactors_or_post' : 'post'
        }
      });
    }
  }
}

results.phones = unique(results.phones);
results.linkGroupZalos = unique(results.linkGroupZalos);
results.uids = unique(results.uids);
results.postLinks = unique(results.postLinks);
sourcePost.phones = unique(sourcePost.phones);
sourcePost.linkGroupZalos = unique(sourcePost.linkGroupZalos);
sourcePost.uids = unique(sourcePost.uids);
sourcePost.postLinks = unique(sourcePost.postLinks);
sourceNewInteractors.uids = unique(sourceNewInteractors.uids);

vars.findDataMatchedPostIndexes = unique(matchedPostIndexes);
vars.findDataPostFilterEnabled = postFilterEnabled;

return {
  matchedPosts,
  phones: results.phones,
  linkGroupZalos: results.linkGroupZalos,
  uids: results.uids,
  postLinks: results.postLinks,
  sourceCounts: {
    post: {
      phones: sourcePost.phones.length,
      linkGroupZalos: sourcePost.linkGroupZalos.length,
      uids: sourcePost.uids.length,
      postLinks: sourcePost.postLinks.length
    },
    newInteractors: {
      uids: sourceNewInteractors.uids.length
    }
  }
};
$v752_block$, updated_at = now()
 WHERE id = 2863 AND md5(code) = '38ef61d88cc9ee9d26eb178dd4420848';
UPDATE public.auto_blocks SET code = $v752_block$// Centralized AI find-data filter via ai_using.
const __aiFindDataUsingCode = "fb_collect_group_comments_ai_filter_v2";
const __extractAIText = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  if (Array.isArray(value)) return value.map(__extractAIText).filter(Boolean).join('\n').trim();
  if (typeof value === 'object') {
    const data = value;
    const direct = data.content ?? data.data ?? data.Data ?? data.text ?? data.output ?? data.response ?? data.message ?? data.Message ?? data.answer ?? data.result;
    if (direct !== undefined && direct !== null && direct !== value) {
      const directText = __extractAIText(direct);
      if (directText) return directText;
    }
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  return String(value || '').trim();
};
// AI lọc bài / comment: thử lại rồi gọi mô hình dự phòng. Câu trả lời phải là JSON có "matched" true / false, sai khuôn cũng tính là lỗi.
// Lỗi không thử lại được (hết tiền, sai khoá, thiếu cấu hình) thì chuyển ngay sang mô hình dự phòng.
const __AI_FILTER_FALLBACK_CODE = 'fb_ai_content_filter_fallback'
const __AI_FILTER_UNAVAILABLE = 'AI lọc bài tạm thời không dùng được'
async function __aiFilterCall(usingCode, payload) {
  const readText = result => {
    const value = result && (result.content ?? result.data ?? result.text ?? result.output ?? result.response)
    if (typeof value === 'string') return value
    if (value === undefined || value === null) return ''
    try { return JSON.stringify(value) } catch (e) { return String(value) }
  }
  const usable = result => {
    if (!result || result.ok !== true) return false
    const text = readText(result).trim()
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
    const body = (fenced ? fenced[1] : text).trim()
    const start = body.indexOf('{')
    const end = body.lastIndexOf('}')
    if (start < 0 || end <= start) return false
    try {
      const parsed = JSON.parse(body.slice(start, end + 1))
      return typeof parsed.matched === 'boolean' || typeof parsed.match === 'boolean'
    } catch (e) {
      return false
    }
  }
  const hopeless = message => /lỗi (?:400|401|402|403|404)\b|Không tìm thấy cấu hình AI|Thiếu mã cấu hình AI|no credits|insufficient|credit_balance/i.test(message)
  const abortSignal = typeof signal !== 'undefined' ? signal : undefined
  const plan = [[usingCode, 3], [__AI_FILTER_FALLBACK_CODE, 2]]
  let lastError = 'AI lỗi'
  for (const [code, tries] of plan) {
    for (let attempt = 0; attempt < tries; attempt++) {
      if (attempt > 0) await helpers.sleep(attempt === 1 ? 2000 : 5000, abortSignal)
      const result = await helpers.callAIUsing(code, payload)
      if (result && result.unsupported) return result
      if (usable(result)) return result
      lastError = result && result.ok === true ? 'AI trả lời sai khuôn' : String((result && (result.error || result.message)) || 'AI lỗi')
      if (hopeless(lastError)) break
    }
  }
  throw new Error(__AI_FILTER_UNAVAILABLE + ' (' + String(lastError).slice(0, 200) + ')')
}
const __callCentralAI = async (usingCode, payload) => {
  if (!usingCode) throw new Error('Thiếu mã cấu hình AI');
  if (typeof helpers.callAIUsing !== 'function') throw new Error('Runtime chưa hỗ trợ helper callAIUsing');
  const result = await __aiFilterCall(usingCode, payload || {});
  if (result && result.unsupported) throw new Error('Runtime chưa hỗ trợ helper callAIUsing');
  if (!result || result.ok !== true) throw new Error(String(result && result.error ? result.error : 'AI lỗi'));
  return result;
};
const __splitMeaningTraits = (prompt) => {
  const lines = String(prompt || '')
    .split(/\r?\n/)
    .map(line => line.replace(/^\s*(?:[-*\u2022]|\d+[.)])\s*/, '').trim())
    .filter(Boolean);
  return lines.length > 0 ? lines : [String(prompt || '').trim()].filter(Boolean);
};
const __extractJsonText = (raw) => {
  const trimmed = String(raw || '').trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const text = (fenced ? fenced[1] : trimmed).trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  return start >= 0 && end > start ? text.slice(start, end + 1) : text;
};
const checkMeaningAI = async (options = {}) => {
  const prompt = String(options.prompt || '').trim();
  const contentText = String(options.contentText || '').trim();
  const entityType = String(options.entityType || 'content').trim() || 'content';
  const traits = __splitMeaningTraits(prompt);
  const criteria = traits.map((trait, index) => (index + 1) + '. ' + trait).join('\n');
  const result = await __callCentralAI(__aiFindDataUsingCode, {
    prompt,
    criteria,
    entity_type: entityType,
    entityType,
    content: JSON.stringify(contentText),
    contentText
  });
  const rawResult = __extractAIText(result && (result.content ?? result.data ?? result.text ?? result.output ?? result.response ?? result.rawResponse ?? result));
  let matched = false;
  let reason = '';
  try {
    const parsed = JSON.parse(__extractJsonText(rawResult));
    matched = parsed.matched === true || parsed.match === true || String(parsed.result || parsed.checkResult || '').toLowerCase() === 'matched';
    reason = String(parsed.reason || parsed.explanation || parsed.message || '').trim();
  } catch {
    const normalized = rawResult.toLowerCase();
    matched = normalized.includes('matched') || normalized.includes('true') || normalized.includes('phù hợp') || normalized.includes('phu hop') || normalized.includes('có');
    reason = rawResult.slice(0, 500);
  }
  return {
    ok: true,
    matched,
    checkResult: matched ? 'matched' : 'not_matched',
    prompt,
    finalPrompt: String(result.renderedUserPrompt || result.rendered_user_prompt || ''),
    rawResult,
    reason,
    provider: result.provider || '',
    model: result.model || ''
  };
};

if (vars.isFindInComment !== true && vars.isFindNewInteractors !== true) {
  vars.findDataComments = [];
  return { commentItems: [] };
}

const selectors = {
  posts: await helpers.element('fb_post_in_uid'),
  commentButton: await helpers.element('fb_comment_in_post_btn'),
  mostRelevant: await helpers.element('fb_most_relevant_btn'),
  allComments: await helpers.element('fb_all_comments_btn'),
  newestComments: await helpers.element('fb_newest_comments_btn'),
  dialog: await helpers.element('fb_dialog'),
  commentElement: await helpers.element('fb_cmt_element_full'),
  uidInComment: await helpers.element('fb_uid_in_cmt_element'),
  contentInComment: await helpers.element('fb_content_in_cmt_element'),
  closeDialog: await helpers.element('fb_close_dialog_btn')
};
const postLimit = Math.max(1, Number(vars.countPostFindData || 10));
const commentLimit = Math.max(1, Number(vars.countCommentFindData || 30));
const sortType = String(vars.sortTypeComment || 'most_relevant');
const postFilterEnabled = vars.findDataPostFilterEnabled === true;
const matchedPostIndexesForComments = Array.isArray(vars.findDataMatchedPostIndexes)
  ? vars.findDataMatchedPostIndexes.map(value => Math.max(1, Number(value) || 0)).filter(Boolean)
  : [];

const commentResult = await page.evaluate(`
  const selectors = __args[0];
  const postLimit = __args[1];
  const commentLimit = __args[2];
  const sortType = __args[3];
  const postFilterEnabled = __args[4] === true;
  const matchedPostIndexes = new Set((Array.isArray(__args[5]) ? __args[5] : []).map(value => Math.max(1, Number(value) || 0)).filter(Boolean));

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function isVisible(el) {
    if (!el) return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function xpathAll(xpath, root) {
    const out = [];
    if (!xpath) return out;
    try {
      const result = document.evaluate(xpath, root || document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
      for (let i = 0; i < result.snapshotLength; i++) out.push(result.snapshotItem(i));
    } catch {}
    return out.filter(Boolean);
  }

  function first(xpath, root) {
    return xpathAll(xpath, root)[0] || null;
  }

  function clickSynthetic(el) {
    if (!el) return false;
    try { el.scrollIntoView({ block: 'center', inline: 'center' }); } catch {}
    const init = { bubbles: true, cancelable: true, view: window };
    try { el.dispatchEvent(new PointerEvent('pointerdown', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {}
    try { el.dispatchEvent(new MouseEvent('mousedown', init)); } catch {}
    try { el.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, init, { pointerId: 1, pointerType: 'mouse' }))); } catch {}
    try { el.dispatchEvent(new MouseEvent('mouseup', init)); } catch {}
    try { el.click(); return true; } catch {}
    return false;
  }

  async function waitFor(fn, timeoutMs) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const value = fn();
      if (value) return value;
      await delay(300);
    }
    return null;
  }

  function extractUid(href) {
    if (!href) return '';
    try {
      const url = new URL(href, location.href);
      const id = url.searchParams.get('id');
      if (id) return id;
      const parts = url.pathname.split('/').filter(Boolean);
      const userIndex = parts.indexOf('user');
      if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1];
      return parts[parts.length - 1] || '';
    } catch {
      return String(href || '').trim();
    }
  }

  function commentContentOf(comment, authorLink, messageXpath) {
    const candidates = xpathAll(messageXpath, comment)
      .filter(isVisible)
      .filter(el => !authorLink || el !== authorLink && !(el.contains && el.contains(authorLink)))
      .map(el => (el.innerText || el.textContent || '').trim())
      .filter(Boolean);
    return candidates[0] || (comment.innerText || comment.textContent || '').trim();
  }

  const rows = [];
  const postCommentStats = [];
  const posts = xpathAll(selectors.posts).slice(0, postLimit);
  for (let p = 0; p < posts.length; p++) {
    const post = posts[p];
    const postStat = {
      postIndex: p + 1,
      opened: false,
      sorted: sortType === 'most_relevant',
      commentsCount: 0,
      error: '',
      filteredByPostContent: false
    };
    if (postFilterEnabled && !matchedPostIndexes.has(p + 1)) {
      postStat.filteredByPostContent = true;
      postStat.error = 'Không đạt điều kiện nội dung bài viết';
      postCommentStats.push(postStat);
      continue;
    }
    try {
      post.scrollIntoView(true);
      await delay(700);
      const button = first(selectors.commentButton, post);
      if (!button) {
        postStat.error = 'Không tìm thấy nút comment';
        continue;
      }
      clickSynthetic(button);
      postStat.opened = true;
      await delay(2000);

      let root = await waitFor(() => first(selectors.dialog, document), 5000);
      if (!root) root = document.documentElement;

      if (sortType !== 'most_relevant') {
        postStat.sorted = false;
        const sortButton = first(selectors.mostRelevant, root) || first(selectors.mostRelevant, document);
        if (sortButton) {
          clickSynthetic(sortButton);
          await delay(800);
          const optionXpath = sortType === 'newest' ? selectors.newestComments : selectors.allComments;
          const option = first(optionXpath, document);
          if (option) {
            clickSynthetic(option);
            postStat.sorted = true;
            await delay(2000);
          } else {
            postStat.error = 'Không tìm thấy lựa chọn sắp xếp comment';
          }
        } else {
          postStat.error = 'Không tìm thấy nút sắp xếp comment';
        }
      }

      let comments = xpathAll(selectors.commentElement, root);
      const startedAt = Date.now();
      let stableCount = 0;
      while (comments.length < commentLimit && Date.now() - startedAt < 90 * 1000 && stableCount < 3) {
        const oldCount = comments.length;
        if (comments.length > 0) comments[comments.length - 1].scrollIntoView(true);
        await delay(1500);
        comments = xpathAll(selectors.commentElement, root);
        stableCount = comments.length <= oldCount ? stableCount + 1 : 0;
      }

      const selectedComments = comments.slice(0, commentLimit);
      postStat.commentsCount = selectedComments.length;
      selectedComments.forEach((comment, i) => {
        const link = first(selectors.uidInComment, comment);
        const href = link ? (link.href || link.getAttribute('href') || '') : '';
        const authorName = link ? (link.innerText || link.textContent || '').trim() : '';
        const content = commentContentOf(comment, link, selectors.contentInComment);
        rows.push({
          postIndex: p + 1,
          commentIndex: i + 1,
          content,
          authorName,
          authorUrl: href,
          authorUid: extractUid(href)
        });
      });
    } catch (err) {
      postStat.error = err && err.message ? err.message : String(err || 'Lỗi mở comment');
    } finally {
      const closeButton = first(selectors.closeDialog, document);
      if (closeButton) {
        clickSynthetic(closeButton);
        await delay(1000);
      }
      postCommentStats.push(postStat);
    }
  }

  return { rows, postCommentStats };
`, selectors, postLimit, commentLimit, sortType, postFilterEnabled, matchedPostIndexesForComments);

const commentItems = Array.isArray(commentResult)
  ? commentResult
  : (commentResult && Array.isArray(commentResult.rows) ? commentResult.rows : []);
const commentPostStats = commentResult && Array.isArray(commentResult.postCommentStats)
  ? commentResult.postCommentStats
  : [];
vars.findDataComments = commentItems;
helpers.log('Đã tải ' + vars.findDataComments.length + ' comment trong group');

function ensureResults() {
  if (!vars.findDataResults || typeof vars.findDataResults !== 'object') {
    vars.findDataResults = {};
  }
  const results = vars.findDataResults;
  if (!Array.isArray(results.phones)) results.phones = [];
  if (!Array.isArray(results.linkGroupZalos)) results.linkGroupZalos = [];
  if (!Array.isArray(results.uids)) results.uids = [];
  if (!Array.isArray(results.uidProfiles)) results.uidProfiles = [];
  if (!Array.isArray(results.phoneProfiles)) results.phoneProfiles = [];
  if (!Array.isArray(results.postLinks)) results.postLinks = [];
  if (!Array.isArray(results.groupMembers)) results.groupMembers = [];
  if (!results.sourceData || typeof results.sourceData !== 'object') results.sourceData = {};
  if (!results.sourceData.comment || typeof results.sourceData.comment !== 'object') results.sourceData.comment = {};
  if (!Array.isArray(results.sourceData.comment.phones)) results.sourceData.comment.phones = [];
  if (!Array.isArray(results.sourceData.comment.linkGroupZalos)) results.sourceData.comment.linkGroupZalos = [];
  if (!Array.isArray(results.sourceData.comment.uids)) results.sourceData.comment.uids = [];
  if (!results.sourceData.newInteractors || typeof results.sourceData.newInteractors !== 'object') results.sourceData.newInteractors = {};
  if (!Array.isArray(results.sourceData.newInteractors.uids)) results.sourceData.newInteractors.uids = [];
  return results;
}

function normalizeKeywordText(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function keywordList() {
  return String(vars.commentKeywords || '')
    .split(',')
    .map(x => normalizeKeywordText(x.trim()))
    .filter(Boolean);
}

function matchesContent(text) {
  if (!vars.isFindCommentByKeywords) return true;
  const words = keywordList();
  if (words.length === 0) return true;
  const haystack = normalizeKeywordText(text);
  return words.some(word => haystack.includes(word));
}

function isMeaningAiEnabled() {
  return vars.isFindCommentByContentAI === true && String(vars.commentContentAI || '').trim().length > 0;
}

function createEmptyMeaningAiCheck() {
  return {
    ok: true,
    matched: true,
    checkResult: '',
    prompt: String(vars.commentContentAI || ''),
    finalPrompt: '',
    rawResult: '',
    reason: '',
    error: ''
  };
}

function normalizeMeaningAiCheck(result) {
  if (result && result.unsupported) {
    return {
      ok: false,
      matched: false,
      checkResult: 'error',
      prompt: String(vars.commentContentAI || ''),
      finalPrompt: '',
      rawResult: '',
      reason: 'Runtime chưa hỗ trợ helper callAIUsing',
      error: 'Runtime chưa hỗ trợ helper callAIUsing'
    };
  }
  const raw = result && typeof result === 'object' ? result : {};
  const checkResult = String(raw.checkResult || raw.check_result || (raw.ok === true ? (raw.matched === true ? 'matched' : 'not_matched') : 'error'));
  return {
    ok: raw.ok === true,
    matched: raw.matched === true,
    checkResult,
    prompt: String(raw.prompt || vars.commentContentAI || ''),
    finalPrompt: String(raw.finalPrompt || raw.final_prompt || ''),
    rawResult: String(raw.rawResult || raw.raw_result || ''),
    reason: String(raw.reason || raw.error || ''),
    error: String(raw.error || '')
  };
}

async function checkMeaningAi(content, entityType) {
  if (!isMeaningAiEnabled()) return createEmptyMeaningAiCheck();
  const result = await checkMeaningAI({
    contentText: String(content || ''),
    prompt: String(vars.commentContentAI || ''),
    entityType
  });
  return normalizeMeaningAiCheck(result);
}

function isMeaningAiAccepted(aiCheck) {
  return !isMeaningAiEnabled() || (aiCheck && aiCheck.ok === true && aiCheck.matched === true);
}

function isMeaningAiFailed(aiCheck) {
  return isMeaningAiEnabled() && (!aiCheck || aiCheck.ok !== true);
}

function getMeaningAiMessage(aiCheck) {
  if (isMeaningAiFailed(aiCheck)) return 'Lỗi kiểm tra ý nghĩa AI: ' + String(aiCheck && (aiCheck.error || aiCheck.reason) ? (aiCheck.error || aiCheck.reason) : 'Không rõ nguyên nhân');
  if (isMeaningAiEnabled() && aiCheck && aiCheck.matched !== true) return 'Không đúng ý nghĩa AI';
  return 'Đúng ý nghĩa AI';
}

function buildFilterData(matchedKeyword, aiCheck) {
  const keywordEnabled = vars.isFindCommentByKeywords === true && String(vars.commentKeywords || '').trim().length > 0;
  const rawResult = String(aiCheck && aiCheck.rawResult ? aiCheck.rawResult : '');
  const reason = String(aiCheck && aiCheck.reason ? aiCheck.reason : '');
  return {
    keywordEnabled,
    keyword: keywordEnabled ? String(vars.commentKeywords || '') : null,
    matchedKeyword: keywordEnabled ? matchedKeyword : null,
    aiPrompt: String(vars.commentContentAI || '') || null,
    aiFinalPrompt: String(aiCheck && aiCheck.finalPrompt ? aiCheck.finalPrompt : ''),
    aiRawResult: rawResult,
    aiCheckResult: String(aiCheck && aiCheck.checkResult ? aiCheck.checkResult : ''),
    aiMatched: aiCheck && typeof aiCheck.matched === 'boolean' ? aiCheck.matched : null,
    aiReason: reason || null,
    aiResult: rawResult || null
  };
}


function normalizePhone(value) {
  const raw = String(value || '').trim();
  const compact = raw.replace(/[\s.\-]/g, '');
  let digits = compact.replace(/[^\d+]/g, '');
  if (digits.startsWith('+84')) digits = '0' + digits.slice(3);
  else if (digits.startsWith('84')) digits = '0' + digits.slice(2);
  digits = digits.replace(/\D/g, '');
  if (/^0[35789]\d{8}$/.test(digits)) return digits;
  return '';
}

function findPhones(text) {
  const matches = String(text || '').match(/(?:\+84|84|0)[\s.\-]?[35789](?:[\s.\-]?\d){8}\b/g) || [];
  return matches.map(normalizePhone).filter(Boolean);
}

function findZaloLinks(text) {
  const matches = String(text || '').match(/(?:https?:\/\/)?zalo\.me\/g\/[a-z0-9]+/gi) || [];
  return matches.map(x => x.trim()).filter(Boolean);
}

function unique(arr) {
  return Array.from(new Set((arr || []).map(x => String(x || '').trim()).filter(Boolean)));
}

function authorUidFromItem(item) {
  const rawHref = String(item && item.authorUrl ? item.authorUrl : '').trim();
  const fallbackUid = String(item && item.authorUid ? item.authorUid : '').trim();

  try {
    const url = new URL(rawHref, 'https://www.facebook.com');
    const parts = url.pathname
      .split('/')
      .map(part => {
        try { return decodeURIComponent(part); } catch { return part; }
      })
      .map(part => part.trim())
      .filter(Boolean);
    const lowerParts = parts.map(part => part.toLowerCase());
    const firstPathPart = lowerParts[0] || '';

    if (firstPathPart === 'profile.php') {
      const id = url.searchParams.get('id');
      return id ? id.trim() : '';
    }

    const userIndex = lowerParts.indexOf('user');
    if (userIndex >= 0 && parts[userIndex + 1]) return parts[userIndex + 1];

    if (firstPathPart === 'groups') return '';

    const blockedPathParts = new Set(['posts', 'permalink', 'permalink.php', 'story.php', 'photo.php', 'photos', 'watch', 'reel', 'videos', 'video.php']);
    if (lowerParts.some(part => blockedPathParts.has(part))) return '';

    if (parts.length === 1 && parts[0]) return parts[0];
  } catch {}

  return fallbackUid;
}

const results = ensureResults();
const sourceComment = results.sourceData.comment;
const sourceNewInteractors = results.sourceData.newInteractors;
const commentSourcePosts = Array.isArray(vars.findDataPosts) ? vars.findDataPosts : [];
const commentsByPost = new Map();
for (const comment of vars.findDataComments) {
  const postIndex = Math.max(1, Number(comment && comment.postIndex ? comment.postIndex : 0));
  if (!commentsByPost.has(postIndex)) commentsByPost.set(postIndex, []);
  commentsByPost.get(postIndex).push(comment);
}

const commentLogEvents = [];
let matchedComments = 0;
let globalCommentIndex = 0;

for (const rawStat of commentPostStats) {
  const stat = rawStat && typeof rawStat === 'object' ? rawStat : {};
  const postIndex = Math.max(1, Number(stat.postIndex || 0));
  const commentsCount = Math.max(0, Number(stat.commentsCount || 0));
  const opened = stat.opened === true;
  const sorted = stat.sorted === true;
  const error = String(stat.error || '').trim();
  const sourcePost = commentSourcePosts[postIndex - 1] || {};
  const postUrl = String(sourcePost && sourcePost.postLink ? sourcePost.postLink : '');
  const commentsForPost = commentsByPost.get(postIndex) || [];

  commentLogEvents.push({
    eventType: 'open_comments',
    eventName: 'Mở comment',
    targetType: 'comment',
    status: opened ? 'success' : 'skipped',
    isUserVisible: false,
    xpath: selectors.commentButton,
    itemIndex: postIndex,
    targetUrl: postUrl,
    message: opened ? 'Đã mở comment của bài post #' + postIndex : 'Bỏ qua mở comment của bài post #' + postIndex,
    debugData: { postLimit, commentLimit, sortType, postIndex, postUrl, error }
  });

  if (sortType !== 'most_relevant' && opened) {
    commentLogEvents.push({
      eventType: 'sort_comments',
      eventName: 'Sắp xếp comment',
      targetType: 'comment',
      status: sorted ? 'success' : 'failed',
      isUserVisible: false,
      itemIndex: postIndex,
      targetUrl: postUrl,
      message: sorted ? 'Đã đổi sắp xếp comment của bài post #' + postIndex : (error || 'Không sắp xếp được comment của bài post #' + postIndex),
      debugData: {
        sortType,
        postIndex,
        postUrl,
        error,
        selectors: {
          sortButton: selectors.mostRelevant,
          allComments: selectors.allComments,
          newestComments: selectors.newestComments
        }
      }
    });
  }

  commentLogEvents.push({
    eventType: 'collect_comments',
    eventName: 'Lấy danh sách comment',
    targetType: 'comment',
    status: opened ? 'success' : 'skipped',
    isUserVisible: true,
    xpath: selectors.commentElement,
    elementCount: commentsCount,
    itemIndex: postIndex,
    targetUrl: postUrl,
    message: 'Bài post #' + postIndex + ': lấy được ' + commentsCount + ' comment',
    debugData: { postLimit, commentLimit, sortType, postIndex, postUrl, error }
  });

  for (const comment of commentsForPost) {
    globalCommentIndex++;
    const content = String(comment && comment.content ? comment.content : '');
    const contentMatches = matchesContent(content);
    const meaningAiCheck = vars.isFindInComment && contentMatches ? await checkMeaningAi(content, 'comment') : createEmptyMeaningAiCheck();
    const meaningAiAccepted = isMeaningAiAccepted(meaningAiCheck);
    const commentAuthorUidForLog = authorUidFromItem(comment);
    const commentAuthorNameForLog = String(comment && comment.authorName ? comment.authorName : '').trim();
    const commentPhonesForLog = findPhones(content);
    const commentZaloLinksForLog = findZaloLinks(content);
    const commentPostLinksForLog = postUrl ? [postUrl] : [];

    if (vars.isFindInComment && contentMatches && !meaningAiAccepted) {
      commentLogEvents.push({
        eventType: 'extract_comment_data',
        eventName: 'Lấy thông tin comment',
        targetType: 'comment',
        status: isMeaningAiFailed(meaningAiCheck) ? 'failed' : 'skipped',
        isUserVisible: true,
        itemIndex: Math.max(1, Number(comment && comment.commentIndex ? comment.commentIndex : 0)),
        targetUrl: String(comment && comment.authorUrl ? comment.authorUrl : ''),
        message: getMeaningAiMessage(meaningAiCheck),
        extractedData: {
          entity: {
            type: 'comment',
            url: String(comment && comment.authorUrl ? comment.authorUrl : ''),
            name: String(comment && comment.authorName ? comment.authorName : '').trim() || null,
            uid: authorUidFromItem(comment) || null,
            contentText: content
          },
          filters: buildFilterData(true, meaningAiCheck),
          values: {
            phones: findPhones(content),
            zaloGroupLinks: findZaloLinks(content),
            postLinks: postUrl ? [postUrl] : [],
            uids: unique([authorUidFromItem(comment)].filter(Boolean))
          }
        },
        debugData: {
          postIndex,
          commentIndexInPost: Math.max(1, Number(comment && comment.commentIndex ? comment.commentIndex : 0)),
          postUrl,
          authorName: String(comment && comment.authorName ? comment.authorName : '').trim(),
          authorUrl: String(comment && comment.authorUrl ? comment.authorUrl : '')
        }
      });
    }

    if (vars.isFindInComment && contentMatches && meaningAiAccepted) {
      matchedComments++;
      if (vars.isFindPhone) {
        results.phones.push(...commentPhonesForLog);
        sourceComment.phones.push(...commentPhonesForLog);
        for (const phone of commentPhonesForLog) {
          results.phoneProfiles.push({
            phone,
            name: commentAuthorNameForLog,
            uid: commentAuthorUidForLog,
            url: String(comment && comment.authorUrl ? comment.authorUrl : ''),
            source: 'comment'
          });
        }
      }
      if (vars.isFindLinkGroupZalo) {
        results.linkGroupZalos.push(...commentZaloLinksForLog);
        sourceComment.linkGroupZalos.push(...commentZaloLinksForLog);
      }
      if (vars.isFindUid && commentAuthorUidForLog) {
        results.uids.push(commentAuthorUidForLog);
        sourceComment.uids.push(commentAuthorUidForLog);
        results.uidProfiles.push({
          uid: commentAuthorUidForLog,
          name: commentAuthorNameForLog,
          url: String(comment && comment.authorUrl ? comment.authorUrl : ''),
          source: 'comment'
        });
      }
    }

    const newInteractorUid = authorUidFromItem(comment);
    if (vars.isFindNewInteractors && vars.isFindUid && newInteractorUid) {
      results.uids.push(newInteractorUid);
      sourceNewInteractors.uids.push(newInteractorUid);
      results.uidProfiles.push({
        uid: newInteractorUid,
        name: commentAuthorNameForLog,
        url: String(comment && comment.authorUrl ? comment.authorUrl : ''),
        source: 'new_interactor'
      });
    }

    const shouldLogCommentSuccess = (vars.isFindInComment && contentMatches && meaningAiAccepted) || (vars.isFindNewInteractors && vars.isFindUid && newInteractorUid);
    const commentIndexInPost = Math.max(1, Number(comment && comment.commentIndex ? comment.commentIndex : 0));
    const authorUrl = String(comment && comment.authorUrl ? comment.authorUrl : '');

    if (shouldLogCommentSuccess) {
      commentLogEvents.push({
        eventType: 'extract_comment_data',
        eventName: 'Lấy thông tin comment',
        targetType: 'comment',
        status: 'success',
        isUserVisible: true,
        itemIndex: commentIndexInPost,
        targetUrl: authorUrl,
        message: 'Đã duyệt comment #' + commentIndexInPost,
        extractedData: {
          entity: {
            type: 'comment',
            url: authorUrl,
            name: commentAuthorNameForLog || null,
            uid: commentAuthorUidForLog || newInteractorUid || null,
            contentText: content
          },
          filters: buildFilterData(contentMatches, meaningAiCheck),
          values: {
            phones: commentPhonesForLog,
            zaloGroupLinks: commentZaloLinksForLog,
            postLinks: commentPostLinksForLog,
            uids: unique([commentAuthorUidForLog, newInteractorUid].filter(Boolean))
          }
        },
        debugData: {
          postIndex,
          commentIndexInPost,
          globalCommentIndex,
          postUrl,
          authorName: commentAuthorNameForLog,
          authorUrl,
          source: vars.isFindNewInteractors ? 'new_interactors_or_comment' : 'comment'
        }
      });
    } else if (vars.isFindInComment && !contentMatches) {
      commentLogEvents.push({
        eventType: 'extract_comment_data',
        eventName: 'Lấy thông tin comment',
        targetType: 'comment',
        status: 'skipped',
        isUserVisible: true,
        itemIndex: commentIndexInPost,
        targetUrl: authorUrl,
        message: 'Không chứa keyword',
        extractedData: {
          entity: {
            type: 'comment',
            url: authorUrl,
            name: commentAuthorNameForLog || null,
            uid: commentAuthorUidForLog || null,
            contentText: content
          },
          filters: buildFilterData(false, createEmptyMeaningAiCheck()),
          values: {
            phones: commentPhonesForLog,
            zaloGroupLinks: commentZaloLinksForLog,
            postLinks: commentPostLinksForLog,
            uids: unique([commentAuthorUidForLog].filter(Boolean))
          }
        },
        debugData: { postIndex, commentIndexInPost, globalCommentIndex, postUrl, authorName: commentAuthorNameForLog, authorUrl }
      });
    }
  }
}

if (commentLogEvents.length === 0) {
  commentLogEvents.push({
    eventType: 'collect_comments',
    eventName: 'Lấy danh sách comment',
    targetType: 'comment',
    status: 'skipped',
    isUserVisible: true,
    xpath: selectors.commentElement,
    elementCount: 0,
    message: 'Không thấy bài post để lấy comment',
    debugData: { postLimit, commentLimit, sortType }
  });
}

results.phones = unique(results.phones);
results.linkGroupZalos = unique(results.linkGroupZalos);
results.uids = unique(results.uids);
sourceComment.phones = unique(sourceComment.phones);
sourceComment.linkGroupZalos = unique(sourceComment.linkGroupZalos);
sourceComment.uids = unique(sourceComment.uids);
sourceNewInteractors.uids = unique(sourceNewInteractors.uids);

commentLogEvents.push({
  eventType: 'collect_comments_summary',
  eventName: 'Tổng kết comment',
  targetType: 'comment',
  status: 'success',
  isUserVisible: true,
  xpath: selectors.commentElement,
  elementCount: vars.findDataComments.length,
  message: 'Tổng cộng lấy được ' + vars.findDataComments.length + ' comment từ ' + commentPostStats.length + ' bài post',
  debugData: { postLimit, commentLimit, sortType, postCount: commentPostStats.length }
});

await helpers.logRunEvents(commentLogEvents);
return {
  commentItems: vars.findDataComments,
  commentPostStats,
  matchedComments,
  phones: results.phones,
  linkGroupZalos: results.linkGroupZalos,
  uids: results.uids,
  sourceCounts: {
    comment: {
      phones: sourceComment.phones.length,
      linkGroupZalos: sourceComment.linkGroupZalos.length,
      uids: sourceComment.uids.length
    },
    newInteractors: {
      uids: sourceNewInteractors.uids.length
    }
  }
};$v752_block$, updated_at = now()
 WHERE id = 2864 AND md5(code) = '7cf9bad96d20dced730275dcdb55bd60';
UPDATE public.auto_blocks SET code = $v752_block$
function unique(arr) {
  return Array.from(new Set((arr || []).map(x => String(x || '').trim()).filter(Boolean)));
}

function uniqueMembers(arr) {
  const seen = new Set();
  const out = [];
  for (const item of arr || []) {
    if (!item || typeof item !== 'object') continue;
    const uid = String(item.uid || '').trim();
    if (!uid || seen.has(uid)) continue;
    const name = String(item.name || '').trim();
    if (!name) continue;
    seen.add(uid);
    out.push({
      uid,
      name,
      url: String(item.url || '').trim()
    });
  }
  return out;
}

function uniqueUidProfiles(arr, allowedUids) {
  const allowed = new Set(unique(allowedUids));
  const map = new Map();
  for (const item of arr || []) {
    if (!item || typeof item !== 'object') continue;
    const uid = String(item.uid || '').trim();
    if (!uid || !allowed.has(uid)) continue;
    const current = map.get(uid) || { uid, name: '', url: '', source: '' };
    map.set(uid, {
      uid,
      name: current.name || String(item.name || '').trim(),
      url: current.url || String(item.url || '').trim(),
      source: current.source || String(item.source || '').trim()
    });
  }
  return Array.from(map.values());
}

function uniquePhoneProfiles(arr, allowedPhones) {
  const allowed = new Set(unique(allowedPhones).map(phone => phone.toLowerCase()));
  const map = new Map();
  for (const item of arr || []) {
    if (!item || typeof item !== 'object') continue;
    const phone = String(item.phone || '').trim();
    const key = phone.toLowerCase();
    if (!phone || !allowed.has(key)) continue;
    const current = map.get(key) || { phone, name: '', uid: '', url: '', source: '' };
    map.set(key, {
      phone: current.phone || phone,
      name: current.name || String(item.name || '').trim(),
      uid: current.uid || String(item.uid || '').trim(),
      url: current.url || String(item.url || '').trim(),
      source: current.source || String(item.source || '').trim()
    });
  }
  return Array.from(map.values());
}

function ensureSourceData(results) {
  if (!results.sourceData || typeof results.sourceData !== 'object') results.sourceData = {};
  if (!results.sourceData.post || typeof results.sourceData.post !== 'object') results.sourceData.post = {};
  if (!Array.isArray(results.sourceData.post.phones)) results.sourceData.post.phones = [];
  if (!Array.isArray(results.sourceData.post.linkGroupZalos)) results.sourceData.post.linkGroupZalos = [];
  if (!Array.isArray(results.sourceData.post.uids)) results.sourceData.post.uids = [];
  if (!Array.isArray(results.sourceData.post.postLinks)) results.sourceData.post.postLinks = [];
  if (!results.sourceData.comment || typeof results.sourceData.comment !== 'object') results.sourceData.comment = {};
  if (!Array.isArray(results.sourceData.comment.phones)) results.sourceData.comment.phones = [];
  if (!Array.isArray(results.sourceData.comment.linkGroupZalos)) results.sourceData.comment.linkGroupZalos = [];
  if (!Array.isArray(results.sourceData.comment.uids)) results.sourceData.comment.uids = [];
  if (!results.sourceData.groupMembers || typeof results.sourceData.groupMembers !== 'object') results.sourceData.groupMembers = {};
  if (!Array.isArray(results.sourceData.groupMembers.uids)) results.sourceData.groupMembers.uids = [];
  if (!results.sourceData.newInteractors || typeof results.sourceData.newInteractors !== 'object') results.sourceData.newInteractors = {};
  if (!Array.isArray(results.sourceData.newInteractors.uids)) results.sourceData.newInteractors.uids = [];
  return results.sourceData;
}

const results = vars.findDataResults || { phones: [], linkGroupZalos: [], uids: [], postLinks: [], groupMembers: [] };
const groupMembers = uniqueMembers(results.groupMembers || vars.findDataGroupMembers || []);
const groupMemberUids = unique(groupMembers.map(member => member.uid));
const sourceData = ensureSourceData(results);
sourceData.groupMembers.uids = unique([...(sourceData.groupMembers.uids || []), ...groupMemberUids]);

const phones = unique(results.phones);
const linkGroupZalos = unique(results.linkGroupZalos);
const uids = unique([...(results.uids || []), ...groupMemberUids]);
const postLinks = unique(results.postLinks);
const uidProfiles = uniqueUidProfiles(results.uidProfiles, uids);
const phoneProfiles = uniquePhoneProfiles(results.phoneProfiles, phones);
const sourceCounts = {
  post: {
    phones: sourceData.post.phones.length,
    linkGroupZalos: sourceData.post.linkGroupZalos.length,
    uids: sourceData.post.uids.length,
    postLinks: sourceData.post.postLinks.length
  },
  comment: {
    phones: sourceData.comment.phones.length,
    linkGroupZalos: sourceData.comment.linkGroupZalos.length,
    uids: sourceData.comment.uids.length
  },
  groupMembers: {
    uids: sourceData.groupMembers.uids.length
  },
  newInteractors: {
    uids: sourceData.newInteractors.uids.length
  }
};
const total = phones.length + linkGroupZalos.length + uids.length + postLinks.length;
const notes = [];
if (vars.isFindPhone) notes.push('Đã tìm được ' + phones.length + ' số điện thoại');
if (vars.isFindLinkGroupZalo) notes.push('Đã tìm được ' + linkGroupZalos.length + ' link group Zalo');
if (vars.isFindUid) notes.push('Đã tìm được ' + uids.length + ' UID');
if (vars.isFindPostLink) notes.push('Đã tìm được ' + postLinks.length + ' link bài post');
const message = notes.join(' - ') || 'Không có loại data nào được chọn';

vars.findDataResults = { phones, linkGroupZalos, uids, postLinks, groupMembers, uidProfiles, phoneProfiles, sourceData, sourceCounts };
helpers.log(message);
await helpers.logRunEvent({
  eventType: 'find_data_source_summary',
  eventName: 'Tổng kết tìm data',
  targetType: 'group',
  status: 'success',
  isUserVisible: true,
  targetUrl: String(vars.findDataGroupUrl || vars.targetUrl || vars.inputDataUid || ''),
  elementCount: total,
  message,
  extractedData: {
    entity: {
      type: 'group',
      url: String(vars.findDataGroupUrl || vars.targetUrl || vars.inputDataUid || ''),
      name: String(vars.inputDataName || ''),
      uid: String(vars.inputDataUid || ''),
      contentText: ''
    },
    filters: {
      keywordEnabled: false,
      keyword: null,
      matchedKeyword: null,
      aiPrompt: null,
      aiFinalPrompt: '',
      aiRawResult: '',
      aiCheckResult: '',
      aiMatched: null,
      aiReason: null,
      aiResult: null
    },
    values: {
      phones,
      zaloGroupLinks: linkGroupZalos,
      postLinks,
      uids,
      groupMembers,
      uidProfiles,
      phoneProfiles
    }
  },
  debugData: { sourceCounts }
});

return {
  ok: true,
  groupUrl: vars.findDataGroupUrl || vars.targetUrl || vars.inputDataUid || '',
  phones,
  linkGroupZalos,
  uids,
  postLinks,
  groupMembers,
  uidProfiles,
  phoneProfiles,
  sourceCounts,
  total,
  message
};
$v752_block$, updated_at = now()
 WHERE id = 2866 AND md5(code) = 'e922fd11435a913ca57a93ae17211a4b';
DELETE FROM public.auto_blocks WHERE name = '[engine] fb_open_group_keyword_search' AND md5(code) = 'ec91406f58b1d6d2a03fde00d8b20ac0';

DO $post$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.auto_workflows w WHERE w.id = 318 AND md5(w.nodes::text || w.edges::text) = '2023dd9e518b2f1d2dccaeac9036547d'
                    AND md5(w.variables_schema::text || w.default_variables::text) = '2d90c43384c78efd5daf49a073bbe1de') THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: workflow 318 chưa về bản trước V752';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2860 AND md5(code) = 'e7e1c871b792dc43cc3abf193e551a61') THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: block 2860 chưa về code cũ';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2861 AND md5(code) = '4447307bc327781dae154ee8f06d96d1') THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: block 2861 chưa về code cũ';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2862 AND md5(code) = 'ddce66dba9f4a21a183c77e6a01baee8') THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: block 2862 chưa về code cũ';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2863 AND md5(code) = 'c966c4608a3cbee3f524915fb4c090eb') THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: block 2863 chưa về code cũ';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2864 AND md5(code) = '905a88740cee819e0e34feb1351a0476') THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: block 2864 chưa về code cũ';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.auto_blocks WHERE id = 2866 AND md5(code) = '683ec3378ed300612211e91a7163b72a') THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: block 2866 chưa về code cũ';
  END IF;
  IF EXISTS (SELECT 1 FROM public.auto_blocks WHERE name = '[engine] fb_open_group_keyword_search') THEN
    RAISE EXCEPTION 'Gỡ V752 postflight: block "[engine] fb_open_group_keyword_search" vẫn còn';
  END IF;
END $post$;

COMMIT;

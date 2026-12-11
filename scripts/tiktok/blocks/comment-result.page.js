// Kết quả bấm Đăng: phản hồi publish đã ghi + trạng thái ô nhập (TikTok xoá chữ khi đăng xong).
const store = window.__akaTtPublish || null;
const editor = findAll(SEL.tiktok_comment_editor).find(visible);
return { results: store ? store.results : null, challenge: isChallenge(), editorText: editor ? norm(editor.innerText).slice(0, 200) : null,
  elapsedMs: store ? Date.now() - store.clickedAt : null };

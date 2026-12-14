/**
 * Script chạy trong trang của link khách dán (AI nhập liệu Đăng tin BĐS): đọc tiêu đề, chữ của tin, danh sách ảnh. 6 trang BĐS có bộ đọc
 * riêng (cấu trúc trang đọc 08/12/2026: Mua Bán / Nhà Tốt đọc dữ liệu tin Next.js của trang, các trang khác đọc theo khối nội dung của tin);
 * trang khác lấy chữ chính của trang rồi để AI tách. Trả { pending, challenge? } khi trang chưa sẵn sàng, hoặc { ok, site, title, text, images, generic? }.
 * Chuỗi JS thuần (không backtick, không ${), chạy bằng webContents.mainFrame.executeJavaScript.
 */
export const LISTING_LINK_PAGE_SCRIPT = String.raw`(() => {
  const norm = v => String(v == null ? '' : v).replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
  const one = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
  const abs = u => { try { return u ? new URL(u, location.href).href : '' } catch (e) { return '' } };
  const uniq = list => Array.from(new Set(list.map(abs).filter(u => /^https?:\/\//.test(u))));
  const host = location.hostname.replace(/^www\./, '').toLowerCase();
  const title = document.title || '';
  // Khung xác minh nhận theo tên máy của khung: khung quảng cáo có thể mang "challenges.cloudflare.com" trong tham số địa chỉ.
  const cfFrame = Array.from(document.querySelectorAll('iframe[src]')).some(f => { try { return new URL(f.src, location.href).hostname === 'challenges.cloudflare.com' } catch (e) { return false } });
  if (/Just a moment|Chờ một chút|Attention Required|Một chút thôi/i.test(title) || cfFrame
    || document.querySelector('#challenge-form, [name="cf-turnstile-response"]')) return { pending: true, challenge: true };
  if (document.readyState === 'loading' || !document.body) return { pending: true };
  const lines = rows => rows.filter(r => r && one(r[1])).map(r => (r[0] ? one(r[0]) + ': ' : '') + one(r[1])).join('\n');
  const htmlText = html => { const d = document.createElement('div'); d.innerHTML = String(html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li)>/gi, '\n'); return norm(d.textContent) };
  // Chữ của một khối, bỏ phần không thuộc tin (form phản ánh, tin liên quan, hộp thoại...).
  const blockText = (root, skip) => {
    let text = root.innerText || '';
    for (const el of root.querySelectorAll(skip || 'script,style,noscript')) { const t = el.innerText || ''; if (t.length > 15) text = text.split(t).join('\n') }
    return norm(text);
  };
  const next = () => { const s = document.getElementById('__NEXT_DATA__'); try { return s ? JSON.parse(s.textContent) : null } catch (e) { return null } };
  const meta = n => { const m = document.querySelector('meta[property="' + n + '"],meta[name="' + n + '"]'); return m ? one(m.content) : '' };
  const imgSrcs = (root, test) => uniq(Array.from(root.querySelectorAll('img, a[href], [data-src], [data-lazy], [data-original]')).flatMap(el =>
    ['data-src', 'data-lazy', 'data-original', 'src', 'href'].map(a => el.getAttribute(a) || '')).filter(u => test.test(u)));
  // Ngày đăng / cập nhật ghi trên trang tin (Copy từ nguồn xếp tin mới nhất trước): "Ngày đăng: Hôm nay", "Ngày đăng 09/12/2026", "Cập nhật 7 giờ trước".
  const postedText = () => { const m = (document.body.innerText || '').match(/(?:Ngày đăng|Ngày cập nhật|Cập nhật)\s*:?\s*(hôm nay|hôm qua|vừa xong|\d+\s*(?:giây|phút|giờ|tiếng|ngày|tuần|tháng|năm)\s*trước|\d{1,2}[\/-]\d{1,2}[\/-]\d{4})/i); return m ? m[1] : null };
  const textOf = el => el ? norm(el.innerText || el.textContent || '') : null;
  const done = (site, t, text, images, extra) => Object.assign({ ok: true, site, title: one(t), text: norm(text).slice(0, 11000), images: images.slice(0, 30) },
    { posted: (extra && extra.posted != null) ? extra.posted : postedText(), description: extra && extra.description ? String(extra.description).slice(0, 11000) : null });

  if (/(^|\.)muaban\.net$/.test(host)) {
    const data = next();
    const c = data && data.props && data.props.pageProps && data.props.pageProps.classified;
    if (c && c.title) {
      const crumbs = (c.breadcrumbs || []).map(b => one(b && b.name)).filter(n => n && n !== 'Trang chủ');
      return done('muaban', c.title, lines([['Danh mục', crumbs.join(' / ')], ['Giá', c.price_display], ['Địa chỉ', c.address], ['Địa chỉ mới', c.merge_address]]
        .concat((c.parameters || []).map(p => [p && p.label, p && p.value]))) + '\nMô tả:\n' + htmlText(c.body), uniq((c.images || []).map(i => i && (i.url || i.source_url || i.thumb_url))),
        { posted: c.created_at || c.publish_at || null, description: htmlText(c.body) });
    }
  }
  if (/(^|\.)(nhatot|chotot)\.com$/.test(host)) {
    const data = next();
    const view = data && data.props && data.props.initialState && data.props.initialState.adView;
    const ad = view && view.adInfo && view.adInfo.ad;
    if (ad && ad.subject) {
      const params = view.adInfo.ad_params || {};
      // Nhà Tốt ghi cả size (diện tích đất, = ngang × dài) và living_size cùng nhãn "Diện tích sử dụng" (đọc 09/12/2026, tin nhà): hai số cùng tên
      // thì AI bỏ trống diện tích, nên khi có cả hai thì gọi size là "Diện tích đất".
      const label = k => (k === 'size' && params.living_size && params.size ? 'Diện tích đất' : params[k] && params[k].label);
      // Loại tin theo ad.type (đọc 08/12/2026: s = bán, u = cho thuê); Danh mục của Nhà Tốt không ghi bán / thuê.
      return done('nhatot', ad.subject, lines([['Loại tin', ({ s: 'Bán', u: 'Cho thuê' })[ad.type]], ['Danh mục', ad.category_name], ['Giá', ad.price_string]].concat(Object.keys(params).map(k => [label(k), params[k] && params[k].value])))
        + '\nMô tả:\n' + norm(ad.body), uniq((ad.images || []).map(String)), { posted: ad.orig_list_time || ad.list_time || null, description: norm(ad.body) });
    }
  }
  if (/(^|\.)batdongsan\.com\.vn$/.test(host)) {
    const h1 = document.querySelector('h1.re__pr-title, h1.pr-title');
    if (h1) {
      const crumbs = Array.from(document.querySelectorAll('.re__breadcrumb a')).map(a => one(a.textContent)).filter(Boolean);
      const specs = Array.from(document.querySelectorAll('.re__pr-specs-content-item')).map(el => [
        (el.querySelector('.re__pr-specs-content-item-title') || {}).textContent, (el.querySelector('.re__pr-specs-content-item-value') || {}).textContent]);
      const addr = document.querySelector('.re__ldp-address, .js__pr-address');
      const desc = document.querySelector('.re__pr-description .re__section-body');
      return done('batdongsan', h1.textContent, lines([['Danh mục', crumbs.join(' / ')], ['Địa chỉ', addr && addr.textContent]].concat(specs))
        + '\nMô tả:\n' + (desc ? norm(desc.innerText) : ''), imgSrcs(document, /file\d*\.batdongsan\.com\.vn\/(resize\/1275x717|crop)\//).filter(u => !/\/crop\/600x315\//.test(u)),
        { description: textOf(desc) });
    }
  }
  if (/(^|\.)alonhadat\.com\.vn$/.test(host)) {
    const root = document.querySelector('article.property');
    if (root && root.querySelector('h1')) {
      const detail = root.querySelector('section.detail.text-content');
      const heading = detail && detail.querySelector('h2, h3, h4');
      return done('alonhadat', root.querySelector('h1').textContent, blockText(root, 'script,style,form,aside,.reflect-form,.check-ignore,.notices'),
        imgSrcs(root, /\/files\/properties\/.+\/images\//), { description: detail ? norm((detail.innerText || '').replace(heading ? heading.innerText : '', '')) : null });
    }
  }
  if (/(^|\.)cafeland\.vn$/.test(host)) {
    const h1 = document.querySelector('h1.head-title');
    const root = h1 && (h1.closest('.col-left') || h1.parentElement);
    // Ảnh của tin nằm trong khung ảnh (.reals-gallery); tin của môi giới dùng đường dẫn /sgd/news/ (đọc 09/12/2026).
    if (root) return done('cafeland', h1.textContent, blockText(root, 'script,style,form,.modal,.offcanvas,select,.reals-gallery,.reals-map,.reals-location-tool,.reals-notes,.block-list-tool-profile,.reals-goiy-timkiem'),
      uniq((root.querySelector('.reals-gallery') ? imgSrcs(root.querySelector('.reals-gallery'), /(member-listings\/images\/|\/sgd\/news\/)/) : []).concat(imgSrcs(root, /member-listings\/images\//))),
      { description: textOf(root.querySelector('.reals-description .blk-content')) });
  }
  if (/(^|\.)guland\.vn$/.test(host)) {
    const root = document.querySelector('.dtl-col-lft');
    const h1 = document.querySelector('h1.dtl-tle, .dtl-main h1');
    if (root && h1) {
      const id = (location.pathname.match(/-(\d+)\/?$/) || [])[1] || '';
      const html = document.documentElement.innerHTML;
      const images = id ? uniq(html.match(new RegExp('https://[a-z0-9.]*guland\\.vn/images/posts/' + id + '/detail/[^"\' )]+', 'g')) || []) : [];
      return done('guland', h1.textContent, blockText(root, 'script,style,form,.modal,select'), images, { description: textOf(root.querySelector('.dtl-inf__dsr')) });
    }
  }
  // Trang khác (hoặc trang của 6 trang mà không phải trang một tin): chữ chính của trang.
  if (document.readyState !== 'complete' && (document.body.innerText || '').length < 400) return { pending: true };
  const root = document.querySelector('main, [role="main"], article') || document.body;
  const ogImage = meta('og:image');
  const big = Array.from(root.querySelectorAll('img')).filter(i => i.naturalWidth >= 400 && i.naturalHeight >= 250).map(i => i.currentSrc || i.src);
  const h1 = document.querySelector('h1');
  return Object.assign(done(null, meta('og:title') || (h1 && h1.textContent) || title,
    [meta('og:description'), blockText(root, 'script,style,noscript,nav,header,footer,aside,form,select,iframe')].filter(Boolean).join('\n'),
    uniq([ogImage].concat(big))), { generic: true });
})()`

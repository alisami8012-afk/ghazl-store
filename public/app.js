(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const app = $('#app');
  const MKEYS = ['length', 'shoulder', 'sleeve', 'arm', 'sleeve_width', 'bust', 'waist', 'hip'];
  const TAP_SDK = 'https://tap-sdks.b-cdn.net/card/1.0.2/index.js';
  const state = {
    lang: localStorage.getItem('gz_lang') || 'ar',
    cart: JSON.parse(localStorage.getItem('gz_cart') || '[]'),
    buyNow: JSON.parse(sessionStorage.getItem('gz_buynow') || 'null'),
    discountCode: localStorage.getItem('gz_discount') || '',
    catalog: null,
    me: null,
    wish: new Set(JSON.parse(localStorage.getItem('gz_wish') || '[]')),
  };
  let pollTimer = null;
  let cleanup = null;
  const go = (h) => { if (location.hash === h) route(); else location.hash = h; };

  // ---------- أدوات ----------
  const t = (k) => (I18N[state.lang] && I18N[state.lang][k]) || I18N.ar[k] || k;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (f) => `${(f / 1000).toFixed(3)} ${t('currency')}`;
  const nm = (o) => (state.lang === 'en' ? o.name_en : o.name_ar);
  const ds = (o) => (state.lang === 'en' ? o.desc_en : o.desc_ar);
  const S = () => state.catalog.settings;
  const st = (k) => S()[k + '_' + state.lang] ?? S()[k + '_ar'] ?? '';
  const priceOf = (p) => (p.sale_price && p.sale_price < p.price ? p.sale_price : p.price);
  const paras = (txt) => String(txt || '').split(/\n+/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');
  const date = (s, time) => { try { return new Date(String(s).replace(' ', 'T') + 'Z').toLocaleString(state.lang === 'ar' ? 'ar-BH' : 'en-GB', { timeZone: 'Asia/Bahrain', dateStyle: 'medium', ...(time ? { timeStyle: 'short' } : {}) }); } catch { return s; } };
  const errMsg = (e) => {
    const k = 'err_' + (e && e.error);
    let m = I18N[state.lang][k] ? t(k) : t('err_generic');
    if (e && e.error === 'discount_min_total' && e.min) m += ' ' + money(e.min);
    if (e && e.error === 'measurements_invalid' && e.field) m += ` (${t('m_' + e.field)})`;
    if (e && e.error === 'email_failed' && e.detail) m += ` — ${e.detail}`;
    return m;
  };
  function toast(msg, bad, action) {
    const el = $('#toast');
    el.innerHTML = esc(msg) + (action ? ` <a href="${esc(action.href)}">${esc(action.label)}</a>` : '');
    el.className = 'toast show' + (bad ? ' bad' : '');
    clearTimeout(toast.t); toast.t = setTimeout(() => (el.className = 'toast'), action ? 4500 : 3200);
  }
  async function api(url, body, method) {
    const opt = body ? { method: method || 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {};
    let r;
    try { r = await fetch(url, opt); } catch { throw { error: 'network' }; }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw d;
    return d;
  }
  const saveCart = () => { localStorage.setItem('gz_cart', JSON.stringify(state.cart)); updateCount(); };
  const setBuyNow = (it) => { state.buyNow = it; if (it) sessionStorage.setItem('gz_buynow', JSON.stringify(it)); else sessionStorage.removeItem('gz_buynow'); };
  function updateCount() {
    const n = state.cart.reduce((a, i) => a + i.qty, 0);
    $('#cartCount').textContent = n; $('#cartCount').hidden = !n;
  }
  const busy = (btn, on, label) => { btn.disabled = on; if (label != null) btn.textContent = label; };

  // أرقام فقط: يحوّل الأرقام العربية ويحذف أي حرف غير رقم
  const toLatin = (s) => String(s).replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0).replace(/[٫,]/g, '.');
  function numbersOnly(input, { decimal = true, max = 5 } = {}) {
    input.addEventListener('input', () => {
      let v = toLatin(input.value).replace(decimal ? /[^0-9.]/g : /\D/g, '');
      const i = v.indexOf('.');
      if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '');
      input.value = v.slice(0, max);
    });
  }
  // رقم هاتف بحريني: 8 أرقام (يحذف +973 لو انلصق مع الرقم)
  function phoneOnly(input) {
    input.addEventListener('input', () => {
      let v = toLatin(input.value).replace(/\D/g, '');
      if (v.length > 8) v = v.replace(/^(00)?973/, '');
      input.value = v.slice(0, 8);
    });
  }
  const validPhone = (p) => /^[1-9]\d{7}$/.test(toLatin(p || '').trim());
  const phoneField = (name, label, val, hint) => `<label class="fld"><span>${label}${hint ? ` <small>${hint}</small>` : ''}</span><span class="pre"><em dir="ltr">+973</em>
    <input name="${name}" type="tel" inputmode="numeric" autocomplete="tel-national" dir="ltr" placeholder="3XXXXXXX" value="${esc(val || '')}" required></span></label>`;
  const measureFields = (vals = {}) => `<div class="mgrid">${MKEYS.map((k) => `
    <label class="mf"><span>${t('m_' + k)}</span><span class="mi"><input class="num" name="m_${k}" inputmode="decimal" autocomplete="off" value="${esc(vals[k] ?? '')}" dir="ltr"><em>${t('inch')}</em></span></label>`).join('')}</div>`;
  const readMeasures = (root) => Object.fromEntries(MKEYS.map((k) => [k, $(`[name=m_${k}]`, root).value.trim()]));
  const measureSummary = (m) => MKEYS.filter((k) => m[k] != null && m[k] !== '').map((k) => `${t('m_' + k)} ${esc(m[k])}`).join(' · ');
  const sizeLabel = (l) => (l.size === 'custom' ? `${t('custom')} <small class="muted">(${measureSummary(l.measurements || {})})</small>` : l.size ? `${t('size')} ${esc(l.size)}` : '');
  const savedMeasures = () => (state.me && Object.keys(state.me.measurements || {}).length ? state.me.measurements : JSON.parse(localStorage.getItem('gz_meas') || '{}'));
  const pwField = (name, label, auto, hint) => `<label class="fld"><span>${label}${hint ? ` <small>${hint}</small>` : ''}</span>
    <span class="pw"><input name="${name}" type="password" autocomplete="${auto}" dir="ltr" required><button type="button" class="eye" data-show aria-label="${t('show')}" title="${t('show')}">${EYE}</button></span></label>`;
  const EYE = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M4 4l16 16"/></svg>';
  const wirePw = (root) => $$('[data-show]', root).forEach((b) => (b.onclick = () => {
    const i = b.previousElementSibling, show = i.type === 'password';
    i.type = show ? 'text' : 'password'; b.classList.toggle('on', show); b.setAttribute('aria-label', t(show ? 'hide' : 'show')); b.title = t(show ? 'hide' : 'show');
  }));
  const areaOptions = (sel) => `<option value="">${t('choose_area')}</option>` + state.catalog.areas.slice().sort((a, b) => nm(a).localeCompare(nm(b), state.lang))
    .map((a) => `<option value="${a.id}" ${Number(sel) === a.id ? 'selected' : ''}>${esc(nm(a))}</option>`).join('');
  const addressFields = (a = {}) => `
    <label class="fld"><span>${t('area')}</span><select name="area_id" required>${areaOptions(a.area_id)}</select></label>
    <div class="row3"><label class="fld"><span>${t('block')}</span><input name="block" class="int" inputmode="numeric" value="${esc(a.block || '')}" dir="ltr" required></label>
    <label class="fld"><span>${t('road')}</span><input name="road" class="int" inputmode="numeric" value="${esc(a.road || '')}" dir="ltr" required></label>
    <label class="fld"><span>${t('building')}</span><input name="building" value="${esc(a.building || '')}" dir="ltr" required></label></div>
    <label class="fld"><span>${t('flat')}</span><input name="flat" value="${esc(a.flat || '')}" dir="ltr"></label>
    <label class="fld"><span>${t('address_note')}</span><input name="address_note" value="${esc(a.address_note || '')}" maxlength="300"></label>`;
  const head = (title, sub) => `<div class="page-head"><h1>${esc(title)}</h1>${sub ? `<p class="muted">${sub}</p>` : ''}</div>`;

  // ---------- المظهر (من لوحة التحكم) ----------
  function applyTheme() {
    const s = S(), r = document.documentElement.style;
    const ok = (c) => /^#[0-9a-f]{6}$/i.test(c || '');
    if (ok(s.color_bg)) r.setProperty('--bg', s.color_bg);
    if (ok(s.color_ink)) r.setProperty('--ink', s.color_ink);
    if (ok(s.color_card)) r.setProperty('--card', s.color_card);
    $('meta[name=theme-color]').content = s.color_bg || '#d7848e';
  }
  const logoHtml = () => (S().logo ? `<img src="${esc(S().logo)}" alt="${esc(S().store_name_en)}">` : `<span class="logo-ar">${esc(S().store_name_ar)}</span><span class="logo-en">${esc(S().store_name_en)}</span>`);
  function renderChrome() {
    const s = S();
    $('#logo').innerHTML = logoHtml();
    const ann = st('announcement');
    $('#announce').textContent = ann; $('#announce').hidden = !ann;
    $('#guideImg').src = s.size_guide_image || '/img/size-guide.jpg';
    document.title = state.lang === 'ar' ? `${s.store_name_ar} | ${s.store_name_en}` : `${s.store_name_en} | ${s.store_name_ar}`;
    const links = socialLinks();
    $('#footer').innerHTML = `<div class="wrap footer-in">
      <a href="#/" class="logo small">${logoHtml()}</a>
      <p>${esc(st('footer'))}</p>
      <nav class="flinks"><a href="#/page/about">${t('about')}</a><a href="#/page/shipping">${t('shipping')}</a><a href="#/page/privacy">${t('privacy')}</a></nav>
      ${links ? `<nav class="flinks social">${links}</nav>` : ''}
      <p class="badges"><span class="bp-badge">BenefitPay</span><span class="cc-badge">VISA</span><span class="cc-badge mc">Mastercard</span></p>
      <p class="small">${t('pay_note')}</p></div>`;
  }
  function socialLinks() {
    const s = S();
    const wa = String(s.whatsapp || '').replace(/\D/g, '');
    return [
      s.instagram && `<a href="${esc(s.instagram)}" target="_blank" rel="noopener">Instagram</a>`,
      wa && `<a href="https://wa.me/${wa.length === 8 ? '973' + wa : wa}" target="_blank" rel="noopener">WhatsApp</a>`,
      s.tiktok && `<a href="${esc(s.tiktok)}" target="_blank" rel="noopener">TikTok</a>`,
      s.snapchat && `<a href="${esc(s.snapchat)}" target="_blank" rel="noopener">Snapchat</a>`,
      s.contact_email && `<a href="mailto:${esc(s.contact_email)}">${esc(s.contact_email)}</a>`,
      s.contact_phone && `<a href="tel:${esc(s.contact_phone)}" dir="ltr">${esc(s.contact_phone)}</a>`,
    ].filter(Boolean).join('');
  }
  function applyLang() {
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === 'ar' ? 'rtl' : 'ltr';
    $('#langBtn').textContent = state.lang === 'ar' ? 'EN' : 'ع';
    $$('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n)));
    if (state.catalog) renderChrome();
  }
  const switchLang = () => { state.lang = state.lang === 'ar' ? 'en' : 'ar'; localStorage.setItem('gz_lang', state.lang); applyLang(); route(); };
  $('#langBtn').onclick = switchLang;

  // ======================= القائمة ☰ =======================
  const menu = $('#menu');
  function renderMenu() {
    const h = location.hash.replace(/^#\/?/, '');
    const on = (x) => (h === x ? 'class="on"' : '');
    const n = state.cart.reduce((a, i) => a + i.qty, 0);
    const me = state.me, links = socialLinks();
    $('#menuIn').innerHTML = `
      <div class="dr-top"><a href="#/" class="logo small">${logoHtml()}</a><button class="dr-x" data-x aria-label="${t('close')}">×</button></div>
      <nav class="dr-nav">
        <a href="#/" ${on('')}><i>⌂</i>${t('home')}</a>
        <p class="dr-h">${t('shop_by')}</p>
        <div class="dr-cats">${state.catalog.categories.map((c) => `<a href="#/c/${esc(c.slug)}" ${on('c/' + c.slug)}>${esc(nm(c))}</a>`).join('')}</div>
        <div class="dr-sep"></div>
        <a href="#/cart" ${on('cart')}><i>🛍</i>${t('cart')}${n ? `<span class="badge">${n}</span>` : ''}</a>
        <a href="#/wishlist" ${on('wishlist') || on('account/wishlist')}><i>♡</i>${t('sec_wishlist')}${wishCount() ? `<span class="badge">${wishCount()}</span>` : ''}</a>
        ${me ? `<a href="#/account" ${on('account') || on('account/info')}><i>👤</i>${t('account')}</a><a href="#/account/orders" ${on('account/orders')}><i>📦</i>${t('my_orders')}</a>`
          : `<a href="#/login" ${on('login')}><i>👤</i>${t('login')} / ${t('register')}</a>`}
        ${me && me.is_admin ? `<a href="/admin"><i>⚙️</i>${t('admin_panel')}</a>` : ''}
        <button type="button" data-guide><i>📏</i>${t('size_guide')}</button>
        <div class="dr-sep"></div>
        <a href="#/page/about" ${on('page/about')}><i>✦</i>${t('about')}</a>
        <a href="#/page/shipping" ${on('page/shipping')}><i>🚚</i>${t('shipping')}</a>
        <a href="#/page/privacy" ${on('page/privacy')}><i>🔒</i>${t('privacy')}</a>
      </nav>
      <div class="dr-foot"><button class="chip-btn" data-lang>${t('language')}</button>${links ? `<nav class="soc">${links}</nav>` : ''}</div>`;
    $('[data-x]', menu).onclick = () => menu.close();
    $('[data-guide]', menu).onclick = () => { menu.close(); openGuide(); };
    $('[data-lang]', menu).onclick = () => { switchLang(); renderMenu(); };
    $$('a', menu).forEach((a) => a.addEventListener('click', () => menu.close()));
  }
  $('#menuBtn').onclick = () => { if (!state.catalog) return; renderMenu(); if (menu.showModal) menu.showModal(); else menu.setAttribute('open', ''); };
  menu.onclick = (e) => { if (e.target === menu) menu.close(); };
  window.addEventListener('hashchange', () => { if (menu.open) menu.close(); });

  // طريقة القياس
  const openGuide = () => { const d = $('#guide'); if (d.showModal) d.showModal(); else d.setAttribute('open', ''); };
  $('#guideClose').onclick = () => $('#guide').close();
  $('#guide').onclick = (e) => { if (e.target.id === 'guide') $('#guide').close(); };

  // ======================= الرئيسية والأقسام =======================
  function card(p) {
    const sale = p.sale_price && p.sale_price < p.price;
    return `<a class="card" href="#/p/${p.id}">
      <div class="card-img">${sale ? `<span class="tag">${t('sale')}</span>` : ''}${heart(p.id)}<img loading="lazy" src="${esc(p.images[0] || '/img/seed-1.svg')}" alt="${esc(nm(p))}"></div>
      <div class="card-body"><h3>${esc(nm(p))}</h3><div class="price">${sale ? `<s>${money(p.price)}</s>` : ''}<b>${money(priceOf(p))}</b></div></div></a>`;
  }
  // ---------- المفضلة ♡ ----------
  const HEART = '<svg viewBox="0 0 24 24" width="20" height="20" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7.5-4.6-9.2-9.3C1.7 7.6 3.7 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.3 0 5.3 3.1 4.2 6.2C19.5 15.4 12 20 12 20z"/></svg>';
  const heart = (id, cls = '') => { const on = state.wish.has(id); return `<button type="button" class="heart ${cls} ${on ? 'on' : ''}" data-wish="${id}" aria-pressed="${on}" aria-label="${t(on ? 'wish_remove' : 'wish_add')}" title="${t(on ? 'wish_remove' : 'wish_add')}">${HEART}</button>`; };
  const wishCount = () => state.catalog ? state.catalog.products.filter((p) => state.wish.has(p.id)).length : state.wish.size;
  function updateWish() {
    const n = wishCount();
    $('#wishCount').textContent = n; $('#wishCount').hidden = !n;
    $$('[data-wish]').forEach((b) => { const on = state.wish.has(Number(b.dataset.wish)); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); b.title = t(on ? 'wish_remove' : 'wish_add'); b.setAttribute('aria-label', b.title); });
  }
  async function saveWish() {
    const ids = [...state.wish];
    if (!state.me) { localStorage.setItem('gz_wish', JSON.stringify(ids)); return; }
    const r = await api('/api/account/wishlist', { ids }, 'PUT');
    state.wish = new Set(r.wishlist); state.me.wishlist = r.wishlist;
  }
  async function toggleWish(id) {
    const had = state.wish.has(id);
    if (had) state.wish.delete(id); else state.wish.add(id);
    updateWish();
    try { await saveWish(); } catch (e) { if (had) state.wish.add(id); else state.wish.delete(id); updateWish(); return toast(errMsg(e), true); }
    toast(t(had ? 'wish_removed' : 'wish_added'), false, had ? null : { href: '#/wishlist', label: t('wish_view') });
    const h = __hashNow();
    if (h === 'wishlist' || h === 'account/wishlist') route();
  }
  const __hashNow = () => location.hash.replace(/^#\/?/, '');
  document.addEventListener('click', (e) => { const b = e.target.closest('[data-wish]'); if (!b) return; e.preventDefault(); e.stopPropagation(); toggleWish(Number(b.dataset.wish)); });
  // بعد الدخول: نضم المفضلة المحفوظة في الجهاز لحساب العميلة
  async function mergeWish() {
    const local = JSON.parse(localStorage.getItem('gz_wish') || '[]');
    if (!state.me) { state.wish = new Set(local); return; }
    const server = state.me.wishlist || [];
    state.wish = new Set([...server, ...local]);
    if (local.some((id) => !server.includes(id))) { try { await saveWish(); } catch {} }
    localStorage.removeItem('gz_wish');
  }
  const wishGrid = (list) => list.length ? `<div class="grid">${list.map(card).join('')}</div>` : `<div class="wish-empty"><div class="big-heart">♡</div><p>${t('wish_empty')}</p><a class="btn" href="#/">${t('continue_shopping')}</a></div>`;
  const wishProducts = () => state.catalog.products.filter((p) => state.wish.has(p.id));
  function wishlistPage() {
    if (state.me) return go('#/account/wishlist');
    app.innerHTML = `${head(t('sec_wishlist'))}${state.wish.size ? `<div class="alert warn">${t('wish_guest')} <a class="link" href="#/login">${t('login')}</a></div>` : ''}${wishGrid(wishProducts())}`;
  }
  const closedBanner = () => (S().store_open === '0' ? `<div class="alert warn"><b>${t('store_closed')}</b><p>${esc(st('closed_msg'))}</p></div>` : '');

  function home(slug) {
    const { products, categories } = state.catalog;
    const s = S();
    const cat = slug ? categories.find((c) => c.slug === slug) : null;
    const list = cat ? products.filter((p) => p.category_id === cat.id) : products;
    const featured = cat ? [] : products.filter((p) => p.featured).slice(0, 4);
    app.innerHTML = `
      ${closedBanner()}
      ${!cat && s.hero_show !== '0' ? `<section class="hero" style="--hero:url('${esc(s.hero_image || '/img/seed-3.svg')}')"><div class="hero-in">
        <h1>${esc(st('hero_title'))}</h1><p>${esc(st('hero_sub'))}</p><a href="#all" class="btn light" id="shopNow">${esc(st('hero_btn'))}</a></div></section>` : ''}
      ${featured.length ? `<section class="sec"><h2 class="sec-title">${esc(st('featured_title'))}</h2><div class="grid">${featured.map(card).join('')}</div></section>` : ''}
      <section class="sec" id="all">
        <h2 class="sec-title">${esc(cat ? nm(cat) : t('all_abayas'))}</h2>
        <nav class="chips"><a href="#/" class="${!cat ? 'on' : ''}">${t('all')}</a>${categories.map((c) => `<a href="#/c/${esc(c.slug)}" class="${cat && cat.id === c.id ? 'on' : ''}">${esc(nm(c))}</a>`).join('')}</nav>
        ${list.length ? `<div class="grid">${list.map(card).join('')}</div>` : `<p class="empty">${t('no_products')}</p>`}
      </section>`;
    const sn = $('#shopNow');
    if (sn) sn.onclick = (e) => { e.preventDefault(); $('#all').scrollIntoView({ behavior: 'smooth' }); };
  }

  // ======================= صفحة المنتج =======================
  function product(id) {
    const p = state.catalog.products.find((x) => x.id === Number(id));
    if (!p) return home();
    const cat = state.catalog.categories.find((c) => c.id === p.category_id);
    const sale = p.sale_price && p.sale_price < p.price;
    const pref = state.me && state.me.pref_size;
    let size = p.sizes.length === 1 ? p.sizes[0] : p.sizes.includes(pref) ? pref : null;
    let mode = p.sizes.length ? 'ready' : p.allow_custom ? 'custom' : 'ready';
    let qty = 1;
    app.innerHTML = `
      <nav class="crumbs"><a href="#/">${t('home')}</a>${cat ? ` / <a href="#/c/${esc(cat.slug)}">${esc(nm(cat))}</a>` : ''}</nav>
      <div class="pdp">
        <div class="gallery"><div class="main-img"><img id="mainImg" src="${esc(p.images[0] || '/img/seed-1.svg')}" alt="${esc(nm(p))}"></div>
          ${p.images.length > 1 ? `<div class="thumbs">${p.images.map((u, i) => `<button class="${i ? '' : 'on'}" data-u="${esc(u)}"><img src="${esc(u)}" alt=""></button>`).join('')}</div>` : ''}</div>
        <div class="info">
          <div class="title-row"><h1>${esc(nm(p))}</h1>${heart(p.id, 'big')}</div>
          <div class="price big">${sale ? `<s>${money(p.price)}</s>` : ''}<b>${money(priceOf(p))}</b></div>
          ${ds(p) ? `<div class="desc">${paras(ds(p))}</div>` : ''}
          <div class="box">
            ${p.allow_custom && p.sizes.length ? `<div class="seg"><button data-mode="ready">${t('ready_size')}</button><button data-mode="custom">${t('custom_size')}</button></div>` : ''}
            <div id="readyBox">${p.sizes.length ? `<div class="row-between"><span class="lbl">${t('choose_size')}</span><button class="link sm" data-guide>${t('size_guide')}</button></div>
              <div class="sizes">${p.sizes.map((s) => `<button class="size ${s === size ? 'on' : ''}" data-s="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}</div>
            <div id="customBox"><div class="row-between"><span class="muted">${t('measure_hint')}</span><button class="link sm" data-guide>${t('size_guide')}</button></div>${measureFields(savedMeasures())}</div>
            <div class="row-between qty-row"><span class="lbl">${t('qty')}</span>
              <div class="qty"><button data-d="-1" aria-label="-">−</button><span id="q">1</span><button data-d="1" aria-label="+">+</button></div></div>
            <details class="note"><summary>${t('add_note')}</summary><input id="note" maxlength="300" placeholder="${t('note_ph')}"></details>
          </div>
          ${S().store_open === '0' ? closedBanner() : `<div class="actions"><button class="btn" id="buyNow">${t('buy_now')}</button><button class="btn ghost" id="add">${t('add_to_cart')}</button></div>`}
          <p class="muted center">${t('pay_note')}</p>
        </div>
      </div>`;
    const setMode = (m) => {
      mode = m;
      $('#readyBox').hidden = m !== 'ready'; $('#customBox').hidden = m !== 'custom';
      $$('.seg button', app).forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
    };
    setMode(mode);
    $$('.seg button', app).forEach((b) => (b.onclick = () => setMode(b.dataset.mode)));
    $$('.num', app).forEach((i) => numbersOnly(i));
    $$('[data-guide]', app).forEach((b) => (b.onclick = openGuide));
    $$('.thumbs button', app).forEach((b) => (b.onclick = () => { $('#mainImg').src = b.dataset.u; $$('.thumbs button', app).forEach((x) => x.classList.toggle('on', x === b)); }));
    $$('.size', app).forEach((b) => (b.onclick = () => { size = b.dataset.s; $$('.size', app).forEach((x) => x.classList.toggle('on', x === b)); }));
    $$('.qty button', app).forEach((b) => (b.onclick = () => { qty = Math.max(1, Math.min(20, qty + Number(b.dataset.d))); $('#q').textContent = qty; }));
    const buildItem = () => {
      const note = $('#note').value.trim();
      if (mode === 'custom') {
        const m = readMeasures(app);
        const bad = MKEYS.filter((k) => !(Number(m[k]) > 0 && Number(m[k]) < 200));
        $$('.num', app).forEach((i) => i.classList.toggle('err', bad.includes(i.name.slice(2))));
        if (bad.length) { toast(t('err_measurements_invalid'), true); return null; }
        localStorage.setItem('gz_meas', JSON.stringify(m));
        return { productId: p.id, size: 'custom', measurements: m, qty, note };
      }
      if (p.sizes.length && !size) { toast(t('err_invalid_size'), true); $('.sizes').classList.add('shake'); setTimeout(() => $('.sizes') && $('.sizes').classList.remove('shake'), 500); return null; }
      return { productId: p.id, size: size || '', qty, note };
    };
    if ($('#add')) $('#add').onclick = () => {
      const item = buildItem(); if (!item) return;
      const key = (i) => JSON.stringify([i.productId, i.size, i.measurements || null, i.note]);
      const ex = state.cart.find((i) => key(i) === key(item));
      if (ex) ex.qty = Math.min(20, ex.qty + item.qty); else state.cart.push(item);
      saveCart(); toast(t('added'), false, { href: '#/cart', label: t('view_cart') });
    };
    if ($('#buyNow')) $('#buyNow').onclick = () => { const item = buildItem(); if (!item) return; setBuyNow(item); go('#/checkout/now'); };
  }

  // ======================= السلة =======================
  const lineHtml = (l, idx, editable) => `
    <div class="line">
      <img src="${esc(l.image || '/img/seed-1.svg')}" alt="">
      <div class="line-info"><b>${esc(state.lang === 'en' ? l.name_en : l.name_ar)}</b><span>${sizeLabel(l)}</span>${l.note ? `<span class="muted">${esc(l.note)}</span>` : ''}
        ${editable ? `<div class="line-ctl"><div class="qty sm"><button data-i="${idx}" data-d="-1" aria-label="-">−</button><span>${l.qty}</span><button data-i="${idx}" data-d="1" aria-label="+">+</button></div>
        <button class="link sm" data-rm="${idx}">${t('remove')}</button></div>` : `<span class="muted">× ${l.qty}</span>`}</div>
      <b class="line-price">${money(l.price * l.qty)}</b>
    </div>`;

  async function cart() {
    state.cart = state.cart.filter((i) => state.catalog.products.some((p) => p.id === i.productId));
    saveCart();
    if (!state.cart.length) {
      app.innerHTML = `<div class="empty-state"><h1>${t('cart')}</h1><p>${t('empty_cart')}</p><a class="btn" href="#/">${t('continue_shopping')}</a></div>`;
      return;
    }
    app.innerHTML = `${head(t('cart'))}<div class="two-col"><div id="lines" class="panel"><div class="spinner"></div></div><aside class="panel summary" id="sum"></aside></div>`;
    const draw = async () => {
      let q;
      try { q = await api('/api/cart/quote', { items: state.cart }); } catch (e) { toast(errMsg(e), true); return; }
      $('#lines').innerHTML = q.lines.map((l, i) => lineHtml(l, i, true)).join('');
      const n = state.cart.reduce((a, i) => a + i.qty, 0);
      $('#sum').innerHTML = `<div class="tr"><span>${t('subtotal')} (${n} ${t('items')})</span><b>${money(q.subtotal)}</b></div>
        <p class="muted">${t('delivery_later')}</p>
        ${S().store_open === '0' ? closedBanner() : `<a class="btn full" href="#/checkout" id="toCheckout">${t('checkout')}</a>`}
        <a class="link center-block" href="#/">${t('continue_shopping')}</a>`;
      if ($('#toCheckout')) $('#toCheckout').onclick = () => sessionStorage.setItem('gz_mode', 'cart');
      $$('[data-d]', app).forEach((b) => (b.onclick = () => { const it = state.cart[b.dataset.i]; it.qty = Math.max(1, Math.min(20, it.qty + Number(b.dataset.d))); saveCart(); draw(); }));
      $$('[data-rm]', app).forEach((b) => (b.onclick = () => { state.cart.splice(Number(b.dataset.rm), 1); saveCart(); state.cart.length ? draw() : cart(); }));
    };
    draw();
  }

  // ======================= إتمام الطلب والدفع =======================
  // حقول البطاقة: في الوضع الحقيقي حقول Tap الآمنة (iframe) — وفي الوضع التجريبي حقول محاكاة لا ترسل الرقم لأي مكان
  const luhn = (n) => { let s = 0; for (let i = 0; i < n.length; i++) { let d = +n[n.length - 1 - i]; if (i % 2) { d *= 2; if (d > 9) d -= 9; } s += d; } return s % 10 === 0; };
  const brandOf = (n) => (/^4/.test(n) ? 'visa' : /^(5[1-5]|2[2-7])/.test(n) ? 'mastercard' : '');
  function mockCard(box) {
    box.innerHTML = `<div class="cardform">
      <label class="fld"><span>${t('card_number')}</span><span class="cin"><input id="ccNum" inputmode="numeric" autocomplete="cc-number" dir="ltr" placeholder="0000 0000 0000 0000"><i id="ccBrand"></i></span></label>
      <div class="row2"><label class="fld"><span>${t('card_expiry')}</span><input id="ccExp" inputmode="numeric" autocomplete="cc-exp" dir="ltr" placeholder="MM/YY"></label>
      <label class="fld"><span>${t('card_cvc')}</span><input id="ccCvc" type="password" inputmode="numeric" autocomplete="cc-csc" dir="ltr" placeholder="•••" maxlength="4"></label></div>
      <label class="fld"><span>${t('card_name')}</span><input id="ccName" autocomplete="cc-name" dir="ltr" value="${esc(state.me ? state.me.name : '')}"></label>
      <p class="hint">🧪 ${t('card_test')}</p></div>`;
    const num = $('#ccNum', box), exp = $('#ccExp', box), cvc = $('#ccCvc', box);
    num.oninput = () => { const d = toLatin(num.value).replace(/\D/g, '').slice(0, 16); num.value = d.replace(/(\d{4})(?=\d)/g, '$1 '); $('#ccBrand', box).className = brandOf(d); $('#ccBrand', box).textContent = brandOf(d) === 'visa' ? 'VISA' : brandOf(d) ? 'MC' : ''; };
    exp.oninput = () => { const d = toLatin(exp.value).replace(/\D/g, '').slice(0, 4); exp.value = d.length > 2 ? d.slice(0, 2) + '/' + d.slice(2) : d; };
    cvc.oninput = () => { cvc.value = toLatin(cvc.value).replace(/\D/g, '').slice(0, 4); };
    return {
      async tokenize() {
        const n = num.value.replace(/\D/g, '');
        const fail = (k, el) => { el.classList.add('err'); el.focus(); throw { error: k }; };
        $$('.err', box).forEach((e) => e.classList.remove('err'));
        if (n.length < 13 || !luhn(n)) fail('card_number', num);
        if (!brandOf(n)) fail('card_brand', num);
        const [mm, yy] = exp.value.split('/').map(Number);
        const now = new Date(), y = 2000 + (yy || 0);
        if (!(mm >= 1 && mm <= 12) || y < now.getFullYear() || (y === now.getFullYear() && mm < now.getMonth() + 1) || y > now.getFullYear() + 20) fail('card_expiry', exp);
        if (!/^\d{3,4}$/.test(cvc.value)) fail('card_cvc', cvc);
        if ($('#ccName', box).value.trim().length < 2) fail('card_name', $('#ccName', box));
        return 'mock_tok_' + n.slice(-4); // الرقم الكامل لا يُرسل أبداً
      },
    };
  }
  const loadTapSdk = () => new Promise((res, rej) => {
    if (window.CardSDK) return res(window.CardSDK);
    const s = document.createElement('script'); s.src = TAP_SDK; s.onload = () => res(window.CardSDK); s.onerror = () => rej({ error: 'payment_init_failed' });
    document.head.appendChild(s);
  });
  function tapCard(box, amountFils) {
    const cfg = state.catalog.payment.card;
    box.innerHTML = `<div id="tapCard" class="tapcard"><p class="muted">${t('card_loading')}</p></div>`;
    let pending = null, valid = false, sdk = null;
    const me = state.me || {};
    const [first, ...rest] = String(me.name || '').split(/\s+/);
    loadTapSdk().then((CardSDK) => {
      sdk = CardSDK;
      $('#tapCard', box).innerHTML = '';
      CardSDK.renderTapCard('tapCard', {
        publicKey: cfg.publicKey,
        ...(cfg.merchantId ? { merchant: { id: cfg.merchantId } } : {}),
        transaction: { amount: Number((amountFils / 1000).toFixed(3)), currency: CardSDK.Currencies.BHD },
        customer: { name: [{ lang: CardSDK.Locale.EN, first: first || '', last: rest.join(' ') || '', middle: '' }], nameOnCard: me.name || '', editable: true,
          contact: { email: me.email || '', phone: { countryCode: '973', number: me.phone || '' } } },
        acceptance: { supportedBrands: ['VISA', 'MASTERCARD'], supportedCards: ['CREDIT', 'DEBIT'] },
        fields: { cardHolder: true },
        addons: { displayPaymentBrands: true, loader: true, saveCard: false },
        interface: { locale: state.lang === 'ar' ? CardSDK.Locale.AR : CardSDK.Locale.EN, theme: CardSDK.Theme.LIGHT, edges: CardSDK.Edges.CURVED, direction: state.lang === 'ar' ? CardSDK.Direction.RTL : CardSDK.Direction.LTR },
        onValidInput: (v) => { valid = !!v; },
        onError: (e) => { if (pending) { pending.rej({ error: 'card_invalid', detail: e }); pending = null; } },
        onSuccess: (d) => { if (pending && d && /^tok_/.test(d.id || '')) { pending.res(d.id); pending = null; } },
      });
    }).catch(() => { $('#tapCard', box).innerHTML = `<p class="alert bad">${t('err_payment_init_failed')}</p>`; });
    return {
      tokenize() {
        if (!sdk) return Promise.reject({ error: 'payment_init_failed' });
        if (!valid) return Promise.reject({ error: 'card_invalid' });
        return new Promise((res, rej) => {
          pending = { res, rej };
          sdk.tokenize();
          setTimeout(() => { if (pending) { pending.rej({ error: 'card_invalid' }); pending = null; } }, 30000);
        });
      },
    };
  }

  async function checkout(flag) {
    let mode = flag === 'now' ? 'now' : sessionStorage.getItem('gz_mode') || 'cart';
    if (mode === 'now' && !state.buyNow) mode = 'cart';
    sessionStorage.setItem('gz_mode', mode);
    const items = mode === 'now' ? [state.buyNow] : state.cart;
    if (!items.length) return go('#/cart');
    if (!state.me) {
      app.innerHTML = `<div class="narrow">${flag === 'failed' ? `<div class="alert bad"><b>${t('pay_failed_title')}</b><p>${t('pay_failed_msg')}</p></div>` : ''}
        <div class="panel center gate"><h1>${t('login_to_order')}</h1><p class="muted">${t('login_to_order_sub')}</p>
        <a class="btn full" href="#/login/checkout">${t('login')}</a><a class="btn ghost full" href="#/register/checkout">${t('register')}</a></div></div>`;
      return;
    }
    const pay = state.catalog.payment, me = state.me;
    let method = pay.methods.includes(localStorage.getItem('gz_method')) ? localStorage.getItem('gz_method') : pay.methods[0];
    let quote = null, cardCtl = null;
    // طرق الدفع: بطاقة — أو BenefitPay (التطبيق بالبصمة / مسح QR / التحويل على رقم الحساب)
    const BP = ['benefit', 'qr', 'transfer'].filter((m) => pay.methods.includes(m));
    const group = (m) => (m === 'card' ? 'card' : 'bp');
    const groups = [...(pay.methods.includes('card') ? ['card'] : []), ...(BP.length ? ['bp'] : [])];
    const bpIcon = { benefit: '📱', qr: '▦', transfer: '🏦' };
    const methodsHtml = groups.map((g) => g === 'card' ? `
      <div class="method" data-g="card"><label class="mhead"><input type="radio" name="pg" value="card">
        <span class="mtext"><b>${t('m_card')}</b><small>${t('m_card_sub')}</small></span><span class="mbadges"><span class="cc-badge">VISA</span><span class="cc-badge mc">MC</span></span></label>
        <div class="mbody" id="cardBox"></div></div>` : `
      <div class="method" data-g="bp"><label class="mhead"><input type="radio" name="pg" value="bp">
        <span class="mtext"><b>BenefitPay</b><small>${t('m_bp_sub')}</small></span><span class="mbadges"><span class="bp-badge">BenefitPay</span></span></label>
        <div class="mbody">${BP.length > 1 ? `<div class="subopts">${BP.map((m) => `<button type="button" data-sub="${m}"><i>${bpIcon[m]}</i>${t('bp_' + m)}</button>`).join('')}</div>` : ''}
          <p class="bp-hint" id="bpHint"></p></div></div>`).join('');
    app.innerHTML = `
      ${flag === 'failed' ? `<div class="alert bad" id="failBox"><b>${t('pay_failed_title')}</b><p>${t('pay_failed_msg')}</p></div>` : ''}
      ${head(t('checkout_title'))}
      ${pay.test ? `<div class="alert warn">${t('test_mode')}</div>` : ''}
      ${S().store_open === '0' ? closedBanner() : ''}
      <div class="two-col">
        <div>
          <section class="panel step"><h2><span class="n">1</span>${t('step_address')}</h2>
            <p class="muted">${esc(me.name)}</p>
            <form id="addr" novalidate>${phoneField('phone', t('order_phone'), me.phone, t('order_phone_hint'))}${addressFields(me)}
            <label class="fld"><span>${t('order_notes')}</span><textarea name="notes" rows="2" maxlength="500"></textarea></label></form>
          </section>
          <section class="panel step"><h2><span class="n">2</span>${t('step_payment')}</h2>
            ${pay.methods.length ? `<div class="methods">${methodsHtml}</div>` : `<p class="alert bad">${t('no_methods')}</p>`}
            <p class="secure">🔒 ${t('secure_note')}</p>
          </section>
        </div>
        <aside class="panel summary"><h2>${t('summary')}</h2>
          <div id="mini"></div>
          <div class="disc"><input id="code" value="${esc(state.discountCode)}" dir="ltr" autocapitalize="characters" placeholder="${t('discount_code')}"><button class="btn ghost sm" id="applyCode">${t('apply')}</button></div>
          <div id="totals"></div>
          ${S().free_delivery_over ? `<p class="muted">${t('free_over')} ${money(S().free_delivery_over)}</p>` : ''}
          <button class="btn full" id="pay" ${S().store_open === '0' ? 'disabled' : ''}></button>
          <p class="muted center">${t('pay_note')}</p>
        </aside>
      </div>`;
    if (flag === 'failed') $('#failBox').scrollIntoView();
    $$('.int', app).forEach((i) => numbersOnly(i, { decimal: false, max: 6 }));
    phoneOnly($('#addr').phone);
    const manual = () => method === 'qr' || method === 'transfer';
    const payLabel = () => { $('#pay').textContent = manual() ? t('place_order') : quote ? `${t('pay')} ${money(quote.total)}` : t('pay'); $('#pay').disabled = !method || S().store_open === '0'; };
    const showMethod = () => {
      $$('.method', app).forEach((el) => el.classList.toggle('on', el.dataset.g === group(method)));
      $$('[name=pg]', app).forEach((r) => (r.checked = r.value === group(method)));
      $$('[data-sub]', app).forEach((b) => b.classList.toggle('on', b.dataset.sub === method));
      if ($('#bpHint') && group(method) === 'bp') $('#bpHint').innerHTML = t('hint_' + method);
      if (method === 'card' && !cardCtl && $('#cardBox')) cardCtl = pay.card.mode === 'tap' ? tapCard($('#cardBox'), quote ? quote.total : 0) : mockCard($('#cardBox'));
      payLabel();
    };
    const pick = (m) => { method = m; localStorage.setItem('gz_method', m); showMethod(); };
    $$('[name=pg]', app).forEach((r) => (r.onchange = () => pick(r.value === 'card' ? 'card' : BP.includes(localStorage.getItem('gz_bp')) ? localStorage.getItem('gz_bp') : BP[0])));
    $$('[data-sub]', app).forEach((b) => (b.onclick = () => { localStorage.setItem('gz_bp', b.dataset.sub); pick(b.dataset.sub); }));

    async function doQuote(showMsg) {
      const areaId = $('#addr').area_id.value;
      try {
        quote = await api('/api/cart/quote', { items, discountCode: state.discountCode, areaId });
        $('#mini').innerHTML = quote.lines.map((l, i) => lineHtml(l, i, false)).join('');
        $('#totals').innerHTML = `
          <div class="tr"><span>${t('subtotal')}</span><span>${money(quote.subtotal)}</span></div>
          ${quote.discount.amount ? `<div class="tr ok"><span>${t('discount')} (${esc(quote.discount.code)})</span><span>− ${money(quote.discount.amount)}</span></div>` : ''}
          <div class="tr"><span>${t('delivery')}</span><span>${!areaId ? `<small class="muted">${t('choose_area_first')}</small>` : quote.delivery_fee ? money(quote.delivery_fee) : t('free')}</span></div>
          <div class="tr total"><span>${t('total')}</span><span>${money(quote.total)}</span></div>`;
        if (showMsg && quote.discount.amount) toast(t('discount_applied'));
        payLabel();
      } catch (e) {
        if (e && String(e.error).startsWith('discount_')) {
          toast(errMsg(e), true); state.discountCode = ''; localStorage.removeItem('gz_discount'); $('#code').value = '';
          return doQuote();
        }
        toast(errMsg(e), true);
      }
    }
    $('#addr').area_id.onchange = () => doQuote();
    $('#applyCode').onclick = () => { state.discountCode = $('#code').value.trim().toUpperCase(); localStorage.setItem('gz_discount', state.discountCode); doQuote(true); };
    $('#code').onkeydown = (e) => { if (e.key === 'Enter') $('#applyCode').click(); };
    await doQuote();
    showMethod();

    $('#pay').onclick = async () => {
      const f = Object.fromEntries(new FormData($('#addr')));
      const missing = ['area_id', 'block', 'road', 'building'].filter((k) => !String(f[k] || '').trim());
      if (!validPhone(f.phone)) missing.unshift('phone');
      $$('#addr [name]').forEach((el) => el.classList.toggle('err', missing.includes(el.name)));
      if (missing.length) { toast(t(missing[0] === 'phone' ? 'err_phone_required' : 'err_address_required'), true); $('#addr').scrollIntoView({ behavior: 'smooth' }); return; }
      const btn = $('#pay');
      busy(btn, true, t('paying'));
      try {
        let cardToken;
        if (method === 'card') cardToken = await cardCtl.tokenize();
        const { notes, phone, ...address } = f;
        const r = await api('/api/orders', { items, discountCode: state.discountCode, address, notes, phone, paymentMethod: method, cardToken, lang: state.lang });
        localStorage.setItem('gz_last_order', JSON.stringify({ ref: r.ref, mode }));
        state.me = { ...state.me, ...address, phone: state.me.phone || phone, area_id: Number(address.area_id) };
        if (r.declined) { go('#/checkout/failed'); return; }
        if (r.benefitPay) { busy(btn, false); payLabel(); return benefitPaySheet(r); }
        if (r.redirectUrl.startsWith('/#')) location.hash = r.redirectUrl.slice(1); else location.href = r.redirectUrl;
      } catch (e) {
        toast(errMsg(e), true); busy(btn, false); payLabel();
        if (e && e.error === 'login_required') { state.me = null; go('#/login/checkout'); }
      }
    };
  }

  // ======================= تطبيق BenefitPay =======================
  // الزر الرسمي من Tap: في الجوال يفتح تطبيق BenefitPay (تأكيد بالبصمة / Face ID)، وفي الكمبيوتر يعرض QR للمسح.
  // بعدها السيرفر يتأكد من العملية من Tap مباشرة — ما نعتمد على المتصفح.
  const loadBpSdk = () => new Promise((res, rej) => {
    if (window.GhazlBenefitPay) return res(window.GhazlBenefitPay);
    const s = document.createElement('script'); s.src = '/vendor/benefitpay.js'; s.onload = () => res(window.GhazlBenefitPay); s.onerror = () => rej({ error: 'payment_init_failed' });
    document.head.appendChild(s);
  });
  function benefitPaySheet(r) {
    const amount = `${r.benefitPay.amount} BHD`;
    const d = document.createElement('dialog');
    d.className = 'sheet bpsheet';
    const report = (body) => api(`/api/orders/${encodeURIComponent(r.ref)}/benefitpay`, { t: r.token, ...body });
    const finish = (x) => { d.close(); d.remove(); if (window.GhazlBenefitPay) window.GhazlBenefitPay.unmount(); location.hash = x.redirectUrl.slice(1); };
    const cancel = async () => { try { finish(await report({ cancelled: true, result: 'no' })); } catch { d.close(); d.remove(); go('#/checkout/failed'); } };
    d.innerHTML = `<div class="bp-top"><span class="bp-badge">BenefitPay</span><button class="x" data-x aria-label="${t('close')}">×</button></div>
      <p class="muted">${t('order_ref')} <b dir="ltr">${esc(r.ref)}</b></p><div class="bp-amount" dir="ltr">${amount}</div><div id="bpArea"></div>`;
    document.body.appendChild(d); d.showModal();
    $('[data-x]', d).onclick = cancel; d.oncancel = (e) => { e.preventDefault(); cancel(); };
    const area = $('#bpArea', d);
    if (r.benefitPay.mode !== 'tap') { // تجريبي: محاكاة شاشة التطبيق
      area.innerHTML = `<div class="alert warn">${t('bp_test')}</div><div class="finger">👆</div><p>${t('bp_mock_msg')}</p>
        <button class="btn full" data-ok>${t('bp_confirm')}</button><button class="btn ghost full" data-no>${t('cancel')}</button>`;
      $('[data-ok]', d).onclick = async () => { try { finish(await report({ result: 'ok' })); } catch (e) { toast(errMsg(e), true); } };
      $('[data-no]', d).onclick = cancel;
      return;
    }
    const cfg = state.catalog.payment.card, me = state.me || {};
    const [first, ...rest] = String(me.name || '').split(/\s+/);
    area.innerHTML = `<p>${t('bp_tap_msg')}</p><div id="bpBtn" class="bp-btn"><div class="spinner"></div></div>`;
    loadBpSdk().then((BPay) => BPay.render({
      operator: { publicKey: cfg.publicKey },
      merchant: { id: cfg.merchantId || '' },
      transaction: { amount: r.benefitPay.amount, currency: 'BHD', metadata: { order_ref: r.ref } },
      reference: { transaction: r.ref, order: r.ref },
      customer: { names: [{ lang: 'en', first: first || 'Customer', last: rest.join(' ') || '-' }], contact: { email: me.email || '', phone: { countryCode: '973', number: me.phone || '' } } },
      interface: { locale: state.lang, edges: 'curved' },
      post: { url: location.origin + '/pay/webhook' },
      onReady: () => { const sp = $('#bpBtn .spinner', d); if (sp) sp.remove(); },
      onSuccess: async (x) => { try { finish(await report({ chargeId: x && x.id })); } catch { finish({ redirectUrl: `/#/order/${r.ref}/${r.token}` }); } },
      onError: () => toast(t('err_payment_init_failed'), true),
    }, 'bpBtn')).catch(() => { area.innerHTML = `<p class="alert bad">${t('err_payment_init_failed')}</p>`; });
  }

  // ======================= متابعة الطلب =======================
  function clearCartFor(ref) {
    const last = JSON.parse(localStorage.getItem('gz_last_order') || 'null');
    if (!last || last.ref !== ref) return;
    if (last.mode === 'now') setBuyNow(null);
    else { state.cart = []; saveCart(); }
    localStorage.removeItem('gz_discount'); state.discountCode = ''; localStorage.removeItem('gz_last_order');
  }
  const totalsHtml = (o) => `<div class="order-items">${o.items.map((l) => `<div class="tr"><span>${esc(state.lang === 'en' ? l.name_en : l.name_ar)} × ${l.qty}<br><small class="muted">${sizeLabel(l)}</small></span><span>${money(l.price * l.qty)}</span></div>`).join('')}
    ${o.discount_amount ? `<div class="tr ok"><span>${t('discount')}</span><span>− ${money(o.discount_amount)}</span></div>` : ''}
    <div class="tr"><span>${t('delivery')}</span><span>${o.delivery_fee ? money(o.delivery_fee) : t('free')}</span></div>
    <div class="tr total"><span>${t('total')}</span><span>${money(o.total)}</span></div></div>`;

  async function order(ref, token) {
    if (!$('.order-box', app)) app.innerHTML = `<div class="order-box"><div class="spinner"></div></div>`;
    let o;
    try { o = await api(`/api/orders/${encodeURIComponent(ref)}?t=${encodeURIComponent(token || '')}`); } catch { return home(); }
    if (location.hash.indexOf('#/order/' + ref) !== 0) return;
    if (o.payment_state === 'rejected') { go('#/checkout/failed'); return; } // مرفوض: لا نعرض صفحة إتمام الطلب
    const poll = (ms) => { clearTimeout(pollTimer); pollTimer = setTimeout(() => order(ref, token), ms); };
    const top = (cls, icon, title, msg) => `<div class="icon ${cls}">${icon}</div><h1>${title}</h1><p>${msg}</p><p class="muted">${t('order_ref')}: <b dir="ltr">${esc(o.ref)}</b></p>`;
    if (o.payment_state === 'received') {
      clearCartFor(o.ref);
      app.innerHTML = `<div class="order-box">${top('ok', '✓', t('done_title'), t('done_msg'))}
        <p><span class="pill">${t('st_' + o.status)}</span></p>${totalsHtml(o)}
        <div class="actions"><a class="btn" href="#/receipt/${esc(o.ref)}">${t('receipt')}</a><a class="btn ghost" href="#/">${t('continue_shopping')}</a></div></div>`;
      return;
    }
    if (o.payment_state === 'sent') {
      clearCartFor(o.ref);
      app.innerHTML = `<div class="order-box">${top('wait', '<div class="spinner"></div>', t('sent_title'), t('sent_msg'))}${totalsHtml(o)}
        <a class="btn ghost" href="#/account/orders">${t('sec_orders')}</a></div>`;
      return poll(8000);
    }
    if (o.payment_method === 'transfer' || o.payment_method === 'qr') {
      const tr = o.transfer || {}, qr = o.payment_method === 'qr';
      const row = (label, val) => (val ? `<div class="copyrow"><span><small>${label}</small><b dir="ltr">${esc(val)}</b></span><button class="btn ghost sm" data-copy="${esc(val)}">${t('copy')}</button></div>` : '');
      app.innerHTML = `<div class="order-box">
        <h1>${t(qr ? 'qr_title' : 'transfer_title')}</h1>
        <p class="muted">${t('order_ref')}: <b dir="ltr">${esc(o.ref)}</b></p>
        <div class="paybox"><small>${t('amount')}</small><b dir="ltr">${(o.total / 1000).toFixed(3)} BHD</b><button class="btn ghost sm" data-copy="${(o.total / 1000).toFixed(3)}">${t('copy')}</button></div>
        <ol class="steps">${(qr ? [t('qr_s1'), t('qr_s2'), t('qr_s3')] : [t('tr_s1'), t('tr_s2'), t('tr_s3')]).map((x) => `<li>${x}</li>`).join('')}</ol>
        ${qr && tr.qr ? `<div class="qrbox"><img src="${esc(tr.qr)}" alt="BenefitPay QR"><a class="btn ghost sm" href="${esc(tr.qr)}" download="benefitpay-qr.jpg">⬇ ${t('save_qr')}</a></div>` : ''}
        ${!qr || tr.name ? `<div class="transfer">${qr ? '' : row(t('transfer_iban'), tr.iban) + row(t('transfer_benefit'), tr.benefit)}${row(t('transfer_name'), tr.name)}</div>` : ''}
        <label class="fld"><span>${t('receipt_upload')}</span><input type="file" id="receipt" accept="image/*"></label>
        <button class="btn full" id="sent">${t('i_sent')}</button>${totalsHtml(o)}</div>`;
      $$('[data-copy]', app).forEach((b) => (b.onclick = async () => { try { await navigator.clipboard.writeText(b.dataset.copy); toast(t('copied')); } catch {} }));
      $('#sent').onclick = async () => {
        const btn = $('#sent'); btn.disabled = true;
        try {
          const f = $('#receipt').files[0];
          const receipt = f ? await resizeImage(f) : undefined;
          await api(`/api/orders/${encodeURIComponent(ref)}/sent`, { t: token, receipt });
          order(ref, token);
        } catch (e) { toast(errMsg(e), true); btn.disabled = false; }
      };
      return;
    }
    app.innerHTML = `<div class="order-box">${top('wait', '<div class="spinner"></div>', t('waiting_title'), t('waiting_msg'))}${totalsHtml(o)}</div>`;
    poll(4000);
  }

  function resizeImage(file, max = 1600) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src); res(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => rej({ error: 'invalid_image' }); img.src = URL.createObjectURL(file);
    });
  }

  // ======================= الدخول والتسجيل (برمز بالإيميل) =======================
  async function loadMe() {
    try { state.me = (await api('/api/account')).customer; } catch { state.me = null; }
    $('#accountBtn').classList.toggle('on', !!state.me);
    await mergeWish(); updateWish();
  }
  const nextHash = (next) => (next === 'checkout' ? '#/checkout' : next === 'cart' ? '#/cart' : '#/account');
  const afterLogin = (next) => { if (next === 'admin') location.href = '/admin'; else go(nextHash(next)); };

  // الدخول والتسجيل: بالإيميل + كلمة المرور ← رمز بالإيميل
  function authPage(kind, next) {
    if (state.me && kind !== 'forgot') return afterLogin(next);
    const nx = next ? '/' + next : '';
    const sub = { login: t('login_sub'), register: t('register_sub_email'), forgot: t('reset_sub2') };
    app.innerHTML = `<div class="narrow"><div class="panel auth">
      ${kind === 'forgot' ? `<h1>${t('reset_title')}</h1><p class="muted">${sub.forgot}</p>` : `<div class="seg"><a href="#/login${nx}" class="${kind === 'login' ? 'on' : ''}">${t('login')}</a><a href="#/register${nx}" class="${kind === 'register' ? 'on' : ''}">${t('register')}</a></div>
      <p class="muted center">${sub[kind]}</p>`}
      <form id="authForm" novalidate>
        ${kind === 'register' ? `<label class="fld"><span>${t('name')}</span><input name="name" autocomplete="name" required></label>` : ''}
        <label class="fld"><span>${t('email')}</span><input name="email" type="email" autocomplete="email" dir="ltr" placeholder="name@gmail.com" required></label>
        ${kind === 'login' ? `${pwField('password', t('password'), 'current-password')}<a class="link sm" href="#/forgot">${t('forgot')}</a>` : ''}
        ${kind === 'register' ? pwField('password', t('password'), 'new-password', t('password_hint')) : ''}
        <button class="btn full">${t('continue')}</button>
        ${kind === 'forgot' ? `<a class="link center-block" href="#/login">${t('back_login')}</a>` : ''}
      </form></div></div>`;
    wirePw(app);
    $('#authForm').onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      const body = { email: f.email.trim() };
      if (f.name != null) body.name = f.name;
      if (f.password != null) body.password = f.password;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) { toast(t('err_email_invalid'), true); $('[name=email]', app).classList.add('err'); return; }
      const btn = $('#authForm .btn'); busy(btn, true);
      try {
        const r = await api('/api/auth/' + kind, body);
        codeStep(r, kind, next);
      } catch (err) { toast(errMsg(err), true); busy(btn, false); }
    };
  }

  function codeStep(r, kind, next) {
    app.innerHTML = `<div class="narrow"><div class="panel auth center">
      <div class="icon-mail">✉️</div><h1>${t('code_title')}</h1>
      <p>${t('code_sent_email')} <b dir="ltr">${esc(r.to || r.email || '')}</b></p>
      ${r.devCode ? `<div class="alert warn">Preview · ${esc(r.devCode)}</div>` : ''}
      <form id="codeForm" novalidate>
        <input name="code" class="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" placeholder="••••••" required>
        ${kind === 'forgot' ? pwField('password', t('new_password'), 'new-password', t('password_hint')) : ''}
        <button class="btn full">${t('verify')}</button>
      </form>
      <button class="link sm" id="resend" disabled></button>
      <p class="muted small">${t('code_spam')}</p></div></div>`;
    wirePw(app);
    const code = $('[name=code]', app);
    numbersOnly(code, { decimal: false, max: 6 });
    code.focus();
    let wait = 60;
    const tick = () => { const b = $('#resend'); if (!b) return clearInterval(timer); b.disabled = wait > 0; b.textContent = wait > 0 ? `${t('resend_in')} ${wait}` : t('resend'); wait--; };
    const timer = setInterval(tick, 1000); tick();
    cleanup = () => clearInterval(timer);
    $('#resend').onclick = async () => {
      try { const x = await api('/api/auth/resend', { ticket: r.ticket }); toast(t('code_resent')); if (x.devCode) r.devCode = x.devCode, codeStep(r, kind, next); wait = 60; tick(); } catch (e) { toast(errMsg(e), true); }
    };
    $('#codeForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = $('#codeForm .btn'); busy(btn, true);
      try {
        await api('/api/auth/verify', { ticket: r.ticket, code: code.value, password: kind === 'forgot' ? $('[name=password]', app).value : undefined });
        await loadMe();
        toast(kind === 'register' ? t('account_created') : kind === 'forgot' ? t('password_changed') : `${t('welcome_back')} ${state.me ? state.me.name.split(' ')[0] : ''}`);
        afterLogin(next);
      } catch (err) {
        toast(errMsg(err), true); busy(btn, false);
        if (err && err.error === 'code_expired') setTimeout(() => go(kind === 'forgot' ? '#/forgot' : `#/${kind}${next ? '/' + next : ''}`), 1200);
      }
    };
  }

  // ======================= حسابي =======================
  const SECTIONS = ['info', 'address', 'sizes', 'orders', 'receipts', 'wishlist'];
  const ICONS = { info: '👤', address: '📍', sizes: '📏', orders: '🛍️', receipts: '🧾', wishlist: '♡' };
  async function account(sec) {
    if (!SECTIONS.includes(sec)) sec = 'info';
    let data;
    try { data = await api('/api/account'); } catch { state.me = null; $('#accountBtn').classList.remove('on'); return go('#/login/account'); }
    state.me = data.customer; state.wish = new Set(state.me.wishlist || []); updateWish();
    const me = state.me, orders = data.orders;
    app.innerHTML = `
      <div class="acc-head"><div><h1>${t('hello')} ${esc(me.name.split(' ')[0])}</h1><p class="muted" dir="ltr">${esc(me.email || (me.phone ? '+973 ' + me.phone : ''))}</p></div>
        <button class="btn ghost sm" id="logout">${t('logout')}</button></div>
      ${me.is_admin ? `<a class="admin-link" href="/admin"><span>⚙️ ${t('admin_panel')}</span><span>${state.lang === 'ar' ? '←' : '→'}</span></a>` : ''}
      <div class="acc">
        <nav class="acc-nav">${SECTIONS.map((s) => `<a href="#/account/${s}" class="${s === sec ? 'on' : ''}"><span>${ICONS[s]}</span>${t('sec_' + s)}</a>`).join('')}</nav>
        <div class="acc-main" id="accMain"></div>
      </div>`;
    $('#logout').onclick = async () => { await api('/api/auth/logout', {}); state.me = null; state.wish = new Set(); updateWish(); $('#accountBtn').classList.remove('on'); go('#/'); };
    const main = $('#accMain');
    const saveForm = (form, url, body, after) => {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const btn = $('button.btn', form); busy(btn, true);
        try { await api(url, body(), 'PUT'); toast(t('saved')); if (after) after(); else await loadMe(); } catch (err) { toast(errMsg(err), true); }
        busy(btn, false);
      };
    };

    if (sec === 'info') {
      main.innerHTML = `
        <form class="panel" id="infoF"><h2>${t('sec_info')}</h2>
          <label class="fld"><span>${t('name')}</span><input name="name" value="${esc(me.name)}" autocomplete="name"></label>
          ${me.email ? `<label class="fld"><span>${t('email')}</span><input value="${esc(me.email)}" dir="ltr" disabled><small class="muted">${t('email_locked')}</small></label>` : ''}
          ${phoneField('phone', t('phone'), me.phone)}
          <button class="btn">${t('save')}</button></form>
        <form class="panel" id="pwF"><h2>${t('change_password')}</h2>
          ${pwField('current', t('current_password'), 'current-password')}${pwField('password', t('new_password'), 'new-password', t('password_hint'))}
          <button class="btn">${t('save')}</button></form>`;
      wirePw(main);
      phoneOnly($('#infoF').phone);
      saveForm($('#infoF'), '/api/account/info', () => Object.fromEntries(new FormData($('#infoF'))));
      saveForm($('#pwF'), '/api/account/password', () => Object.fromEntries(new FormData($('#pwF'))), () => { $('#pwF').reset(); toast(t('password_changed')); });
    }
    if (sec === 'address') {
      main.innerHTML = `<form class="panel" id="adF"><h2>${t('sec_address')}</h2>${addressFields(me)}<button class="btn">${t('save')}</button></form>`;
      $$('.int', main).forEach((i) => numbersOnly(i, { decimal: false, max: 6 }));
      saveForm($('#adF'), '/api/account/address', () => Object.fromEntries(new FormData($('#adF'))));
    }
    if (sec === 'sizes') {
      const all = [...new Set(state.catalog.products.flatMap((p) => p.sizes))].sort((a, b) => Number(a) - Number(b) || a.localeCompare(b));
      main.innerHTML = `<form class="panel" id="szF"><h2>${t('sec_sizes')}</h2>
        <label class="fld"><span>${t('pref_size')}</span><select name="pref_size"><option value="">${t('none')}</option>${all.map((s) => `<option ${me.pref_size === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label>
        <div class="row-between"><h3>${t('my_measurements')}</h3><button type="button" class="link sm" data-guide>${t('size_guide')}</button></div>
        <p class="muted">${t('measure_hint')}</p>${measureFields(me.measurements || {})}
        <button class="btn">${t('save')}</button></form>`;
      $$('.num', main).forEach((i) => numbersOnly(i));
      $('[data-guide]', main).onclick = openGuide;
      saveForm($('#szF'), '/api/account/sizes', () => ({ pref_size: $('#szF').pref_size.value, measurements: readMeasures($('#szF')) }));
    }
    if (sec === 'orders') {
      main.innerHTML = `<div class="panel"><h2>${t('sec_orders')}</h2>${orders.length ? `<div class="olist">${orders.map((o) => `
        <a class="orow" href="#/order/${esc(o.ref)}/${esc(o.token)}">
          <span class="othumbs">${o.items.slice(0, 3).map((i) => `<img src="${esc(i.image || '/img/seed-1.svg')}" alt="">`).join('')}</span>
          <span class="oinfo"><b dir="ltr">${esc(o.ref)}</b><small class="muted">${esc(date(o.created_at))} · ${esc(o.items.map((i) => nm(i) + ' × ' + i.qty).join('، '))}</small>
            <span class="ostate"><span class="pill ps-${esc(o.payment_state)}">${t('ps_' + o.payment_state)}</span>${o.payment_state === 'received' ? `<span class="pill">${t('st_' + o.status)}</span>` : ''}</span></span>
          <b class="ototal">${money(o.total)}</b></a>`).join('')}</div>` : `<p class="muted">${t('no_orders')}</p><a class="btn" href="#/">${t('continue_shopping')}</a>`}</div>`;
    }
    if (sec === 'wishlist') {
      const list = wishProducts();
      main.innerHTML = `<div class="panel"><h2>${t('sec_wishlist')} ${list.length ? `<small class="muted">(${list.length})</small>` : ''}</h2>${wishGrid(list)}</div>`;
    }
    if (sec === 'receipts') {
      const paid = orders.filter((o) => o.payment_state === 'received');
      const sentReceipts = orders.filter((o) => o.has_receipt);
      main.innerHTML = `<div class="panel"><h2>${t('sec_receipts')}</h2>${paid.length ? `<div class="olist">${paid.map((o) => `
        <a class="orow" href="#/receipt/${esc(o.ref)}"><span class="ricon">🧾</span>
          <span class="oinfo"><b>${t('receipt')} <span dir="ltr">${esc(o.ref)}</span></b><small class="muted">${t('paid_on')} ${esc(date(o.paid_at || o.created_at))}</small></span>
          <b class="ototal">${money(o.total)}</b></a>`).join('')}</div>` : `<p class="muted">${t('no_receipts')}</p>`}
        ${sentReceipts.length ? `<h3>${t('transfer_receipt')}</h3><div class="olist">${sentReceipts.map((o) => `<a class="orow" target="_blank" rel="noopener" href="/api/account/receipt-file/${esc(o.ref)}"><span class="ricon">📎</span><span class="oinfo"><b dir="ltr">${esc(o.ref)}</b><small class="muted">${esc(date(o.created_at))}</small></span><span class="pill ps-${esc(o.payment_state)}">${t('ps_' + o.payment_state)}</span></a>`).join('')}</div>` : ''}</div>`;
    }
  }

  // فاتورة قابلة للطباعة
  async function receipt(ref) {
    app.innerHTML = '<div class="spinner"></div>';
    let o;
    try { o = await api(`/api/orders/${encodeURIComponent(ref)}`); } catch { return go(state.me ? '#/account/receipts' : '#/login/account'); }
    if (o.payment_state !== 'received') return go('#/account/orders');
    const s = S(), a = o.address;
    const method = t('m_' + o.payment_method) + (o.card && o.card.last4 ? ` •••• ${esc(o.card.last4)}` : '');
    app.innerHTML = `
      <div class="no-print row-between receipt-bar"><a class="link" href="#/account/receipts">${state.lang === 'ar' ? '→' : '←'} ${t('sec_receipts')}</a><button class="btn sm" id="print">${t('print')}</button></div>
      <article class="invoice">
        <header><div class="logo small">${logoHtml()}</div><div class="inv-title"><h1>${t('receipt')}</h1><b dir="ltr">${esc(o.ref)}</b></div></header>
        <div class="inv-meta">
          <div><small>${t('bill_to')}</small><b>${esc(o.customer_name)}</b><span dir="ltr">+973 ${esc(o.phone)}</span>${o.email ? `<span dir="ltr">${esc(o.email)}</span>` : ''}</div>
          <div><small>${t('deliver_to')}</small><span>${esc(a.area)}</span><span>${t('block')} ${esc(a.block)} · ${t('road')} ${esc(a.road)} · ${t('building')} ${esc(a.building)}${a.flat ? ' · ' + esc(a.flat) : ''}</span></div>
          <div><small>${t('order_date')}</small><span>${esc(date(o.created_at, true))}</span><small>${t('paid_on')}</small><span>${esc(date(o.paid_at, true))}</span></div>
        </div>
        <table><thead><tr><th>${t('item')}</th><th>${t('qty')}</th><th>${t('price')}</th></tr></thead><tbody>
          ${o.items.map((l) => `<tr><td>${esc(state.lang === 'en' ? l.name_en : l.name_ar)}<br><small>${sizeLabel(l)}</small>${l.note ? `<br><small>${esc(l.note)}</small>` : ''}</td><td>${l.qty}</td><td>${money(l.price * l.qty)}</td></tr>`).join('')}
        </tbody></table>
        <div class="inv-totals">
          <div class="tr"><span>${t('subtotal')}</span><span>${money(o.subtotal)}</span></div>
          ${o.discount_amount ? `<div class="tr"><span>${t('discount')}${o.discount_code ? ` (${esc(o.discount_code)})` : ''}</span><span>− ${money(o.discount_amount)}</span></div>` : ''}
          <div class="tr"><span>${t('delivery')}</span><span>${o.delivery_fee ? money(o.delivery_fee) : t('free')}</span></div>
          <div class="tr total"><span>${t('total')}</span><span>${money(o.total)}</span></div>
        </div>
        <p class="inv-pay"><b>${t('paid_by')}:</b> ${method}${o.payment_id ? ` · ${t('ref_no')}: <span dir="ltr">${esc(o.payment_id)}</span>` : ''}</p>
        <footer>${esc(st('footer'))}${s.instagram ? ` · ${esc(s.instagram.replace(/^https:\/\/(www\.)?/, ''))}` : ''}</footer>
      </article>`;
    $('#print').onclick = () => window.print();
  }

  // صفحات المعلومات
  function page(name) {
    if (!['about', 'shipping', 'privacy'].includes(name)) return home();
    app.innerHTML = `<div class="narrow wide"><div class="panel prose">${head(t(name))}${paras(st('page_' + name))}</div></div>`;
  }

  // ======================= التوجيه =======================
  function route() {
    clearTimeout(pollTimer);
    if (cleanup) { cleanup(); cleanup = null; }
    const h = location.hash.replace(/^#\/?/, '');
    if (h === 'all') return;
    const [a, b, c] = h.split('/').map((x) => decodeURIComponent(x || ''));
    window.scrollTo(0, 0);
    document.body.dataset.page = a || 'home';
    if (a === 'c') return home(b);
    if (a === 'p') return product(b);
    if (a === 'cart') return cart();
    if (a === 'wishlist') return wishlistPage();
    if (a === 'checkout') return checkout(b);
    if (a === 'order') { app.innerHTML = ''; return order(b, c); }
    if (a === 'login' || a === 'register') return authPage(a, b);
    if (a === 'forgot') return authPage('forgot');
    if (a === 'account') return account(b);
    if (a === 'receipt') return receipt(b);
    if (a === 'page') return page(b);
    return home();
  }
  window.addEventListener('hashchange', route);

  (async () => {
    try { [state.catalog] = await Promise.all([api('/api/catalog'), loadMe()]); } catch { app.innerHTML = `<p class="empty">${t('err_generic')}</p>`; return; }
    applyTheme(); applyLang(); updateCount(); updateWish(); route();
  })();
})();

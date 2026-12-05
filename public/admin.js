(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const view = $('#view');
  // ---------- اللغة: عربي / English ----------
  let LANG = localStorage.getItem('gz_admin_lang') === 'en' ? 'en' : 'ar';
  const L = (ar, en) => (LANG === 'en' ? en : ar);
  const tr = (pair) => (pair ? L(pair[0], pair[1]) : '');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const bhd = (f) => (Number(f || 0) / 1000).toFixed(3);
  const BD = () => L('د.ب', 'BD');
  const money = (f) => bhd(f) + ' ' + BD();
  const nm = (o) => (o ? (LANG === 'en' ? o.name_en || o.name_ar : o.name_ar || o.name_en) : '');
  const bhTime = (s) => { try { return new Date(String(s).replace(' ', 'T') + 'Z').toLocaleString(L('ar-BH', 'en-GB'), { timeZone: 'Asia/Bahrain', dateStyle: 'medium', timeStyle: 'short' }); } catch { return s; } };
  const phoneTxt = (p) => (p ? '+973 ' + p : '');
  const ERR = {
    missing_fields: ['الرجاء تعبئة الحقول المطلوبة', 'Please fill in the required fields'], duplicate: ['القيمة موجودة مسبقاً (مكررة)', 'This already exists (duplicate)'],
    too_many_attempts: ['محاولات كثيرة، حاولي بعد 15 دقيقة', 'Too many attempts — try again in 15 minutes'],
    invalid_image: ['صيغة الصورة غير مدعومة (PNG / JPG / WEBP)', 'Image type not supported (PNG / JPG / WEBP)'], image_too_large: ['حجم الصورة كبير', 'Image is too large'],
    password_weak: ['كلمة المرور ضعيفة (8 أحرف على الأقل مع حروف وأرقام)', 'Weak password (at least 8 characters with letters and numbers)'],
    email_invalid: ['الإيميل غير صحيح', 'Invalid email'], phone_invalid: ['رقم الهاتف غير صحيح (8 أرقام)', 'Invalid phone number (8 digits)'],
    mail_not_configured: ['أكملي إعدادات الإيميل أولاً واحفظيها', 'Fill in the email settings and save first'],
    email_failed: ['فشل إرسال الإيميل — تأكدي من الإعدادات', 'Email failed — check the settings'],
    network: ['تعذر الاتصال بالسيرفر', 'Could not reach the server'],
  };
  const errText = (d) => (ERR[d.error] ? tr(ERR[d.error]) : L('حدث خطأ: ', 'Error: ') + (d.error || '')) + (d.detail ? ` (${d.detail})` : '');
  const STATUS = { new: ['جديد', 'New'], processing: ['قيد التجهيز', 'Preparing'], shipped: ['تم الشحن', 'Shipped'], delivered: ['تم التوصيل', 'Delivered'], cancelled: ['ملغي', 'Cancelled'] };
  const PAY = { awaiting: ['بانتظار الدفع', 'Waiting for payment'], sent: ['أكدي الاستلام', 'Confirm payment'], received: ['مدفوع', 'Paid'], rejected: ['لم يكتمل الدفع', 'Payment not completed'] };
  const METHOD = { card: ['💳 بطاقة', '💳 Card'], benefit: ['📱 تطبيق BenefitPay', '📱 BenefitPay app'], qr: ['▦ BenefitPay QR', '▦ BenefitPay QR'], transfer: ['🏦 تحويل على الحساب', '🏦 Bank transfer'] };
  const MEAS = { length: ['الطول', 'Length'], shoulder: ['الكتف', 'Shoulder'], sleeve: ['الكم من الرقبة', 'Sleeve (from neck)'], arm: ['عرض الذراع', 'Arm width'],
    sleeve_width: ['عرض الكم', 'Sleeve width'], bust: ['الصدر', 'Bust'], waist: ['الخصر', 'Waist'], hip: ['الحوض', 'Hip'] };
  const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const rcptUrl = (o) => '/api/admin/receipts/' + encodeURIComponent(o.receipt);
  const initial = (n) => esc(String(n || '?').trim().charAt(0));

  function toast(m, bad) { const t = $('#toast'); t.textContent = m; t.className = 'toast show' + (bad ? ' bad' : ''); clearTimeout(toast.x); toast.x = setTimeout(() => (t.className = 'toast'), 2800); }
  async function api(url, method = 'GET', body) {
    let r;
    try { r = await fetch('/api/admin' + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); } catch { toast(tr(ERR.network), true); throw { error: 'network' }; }
    const d = await r.json().catch(() => ({}));
    if (r.status === 401) { showLogin(d.error); throw d; }
    if (!r.ok) { toast(errText(d), true); throw d; }
    return d;
  }
  // نافذة تأكيد بسيطة
  function ask(msg, yes, danger) {
    return new Promise((res) => {
      const d = document.createElement('dialog');
      d.innerHTML = `<div style="padding:22px;display:grid;gap:16px;text-align:center"><p style="margin:0;font-size:16px">${esc(msg)}</p>
        <div style="display:flex;gap:8px;justify-content:center"><button class="btn sec" data-a="0">${L('إلغاء', 'Cancel')}</button><button class="btn ${danger ? 'danger' : 'ok'}" data-a="1">${esc(yes || L('نعم', 'Yes'))}</button></div></div>`;
      d.style.width = 'min(380px, 92vw)'; d.style.margin = 'auto'; d.style.borderRadius = '20px';
      document.body.appendChild(d);
      d.onclick = (e) => { const b = e.target.closest('[data-a]'); if (b) { d.close(); d.remove(); res(b.dataset.a === '1'); } };
      d.oncancel = () => { d.remove(); res(false); };
      d.showModal();
    });
  }

  // ---------- النصوص الثابتة في الصفحة ----------
  const STATIC = {
    panel: ['لوحة التحكم', 'Admin panel'], brand: ['غزل', 'Ghazl'], home: ['الرئيسية', 'Home'], orders: ['الطلبات', 'Orders'], products: ['المنتجات', 'Products'],
    customers: ['العملاء', 'Customers'], settings: ['الإعدادات', 'Settings'], view_store: ['↗ عرض المتجر', '↗ View store'], store: ['المتجر ↗', 'Store ↗'],
    logout: ['تسجيل الخروج', 'Log out'], back: ['رجوع', 'Back'],
  };
  function applyLang() {
    document.documentElement.lang = LANG;
    document.documentElement.dir = LANG === 'ar' ? 'rtl' : 'ltr';
    document.title = tr(STATIC.panel);
    $$('[data-t]').forEach((el) => (el.textContent = tr(STATIC[el.dataset.t])));
    $$('.langbtn').forEach((b) => (b.textContent = LANG === 'ar' ? 'English' : 'العربية'));
    $('#backBtn').textContent = LANG === 'ar' ? '→' : '←';
  }
  const switchLang = () => {
    LANG = LANG === 'ar' ? 'en' : 'ar'; localStorage.setItem('gz_admin_lang', LANG); applyLang();
    if (!$('#dash').hidden) { banner(); show(current); } else showLogin(loginReason);
  };
  $$('.langbtn').forEach((b) => (b.onclick = switchLang));

  // ---------- الدخول: بحساب المتجر (الإيميل المسموح فقط) ----------
  let loginReason = '';
  function showLogin(reason) {
    loginReason = reason || '';
    $('#login').hidden = false; $('#dash').hidden = true;
    const notAdmin = reason === 'not_admin';
    $('#loginMsg').innerHTML = notAdmin
      ? L('هذا الحساب ما عنده صلاحية لوحة التحكم.<br>سجلي خروج، ثم ادخلي بإيميل صاحبة المتجر.', 'This account can’t open the admin panel.<br>Log out, then log in with the store owner’s email.')
      : L('ادخلي بحسابك في المتجر (إيميل صاحبة المتجر). بعد الدخول ترجعين هنا تلقائياً.', 'Log in with your store account (the owner’s email). You’ll come back here automatically.');
    $('#loginBtns').innerHTML = notAdmin
      ? `<button class="btn" id="switchAcc">${L('تسجيل الخروج وتبديل الحساب', 'Log out & switch account')}</button><a class="link" href="/">${L('رجوع للمتجر', 'Back to store')}</a>`
      : `<a class="btn" href="/#/login/admin">${L('تسجيل الدخول', 'Log in')}</a><a class="link" href="/">${L('رجوع للمتجر', 'Back to store')}</a>`;
    const sw = $('#switchAcc'); if (sw) sw.onclick = async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.href = '/#/login/admin'; };
  }
  const logout = async () => { await fetch('/api/auth/logout', { method: 'POST' }); location.href = '/'; };
  $('#logout').onclick = logout;

  // ---------- التنقل: 5 أقسام فقط ----------
  const VIEWS = { home, orders, products, categories, discounts, customers, settings, appearance, delivery, payments, pages, messages };
  const TITLES = { home: STATIC.home, orders: STATIC.orders, products: STATIC.products, categories: STATIC.products, discounts: STATIC.products, customers: STATIC.customers,
    settings: STATIC.settings, appearance: ['المظهر والتصميم', 'Look & design'], delivery: ['التوصيل والمناطق', 'Delivery & areas'], payments: ['الدفع', 'Payments'],
    pages: ['الصفحات والتواصل', 'Pages & contact'], messages: ['رموز التحقق (الإيميل)', 'Login codes (email)'] };
  const PARENT = { categories: 'products', discounts: 'products', appearance: 'settings', delivery: 'settings', payments: 'settings', pages: 'settings', messages: 'settings' };
  let current = 'home';
  function show(v) {
    current = VIEWS[v] ? v : 'home';
    const top = PARENT[current] || current;
    $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.v === top));
    $('#title').textContent = tr(TITLES[current]);
    $('#backBtn').hidden = PARENT[current] !== 'settings';
    window.scrollTo(0, 0);
    view.innerHTML = '<p class="empty">…</p>';
    VIEWS[current]().catch(() => {});
  }
  $('#nav').onclick = (e) => { const a = e.target.closest('a[data-v]'); if (a) show(a.dataset.v); };
  $('#backBtn').onclick = () => show('settings');

  let ME = {};
  const banner = () => {
    const b = $('#modeBanner');
    b.hidden = !ME.test;
    b.innerHTML = L('⚠️ الدفع بالبطاقة وتطبيق BenefitPay <b>تجريبي</b> (وهمي) لين تربطين Tap. <a href="#" data-go="payments">الإعدادات ← الدفع</a>',
      '⚠️ Card and BenefitPay app payments are in <b>test mode</b> (not real) until you connect Tap. <a href="#" data-go="payments">Settings → Payments</a>');
  };
  async function start() {
    applyLang();
    try { ME = await api('/me'); } catch { return; }
    $('#login').hidden = true; $('#dash').hidden = false;
    banner();
    show(current);
    refreshBadge();
  }
  async function refreshBadge() {
    try { const d = await api('/dashboard'); const n = d.stats.to_confirm + d.stats.new_orders; $('#nOrders').hidden = !n; $('#nOrders').textContent = n; return d; } catch { return null; }
  }
  document.addEventListener('click', (e) => { const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); if (g.dataset.view) ordersState.view = g.dataset.view; show(g.dataset.go); } });

  // ---------- النوافذ ----------
  function openDialog(html, onSave, saveLabel) {
    const dlg = $('#dlg'), f = $('#dlgForm');
    f.innerHTML = html + `<div class="acts"><button type="button" class="btn sec" id="dlgCancel">${L('إلغاء', 'Cancel')}</button><button class="btn" id="dlgSave">${saveLabel || L('حفظ', 'Save')}</button></div>`;
    $('#dlgCancel').onclick = () => dlg.close();
    f.onsubmit = async (e) => {
      e.preventDefault();
      $('#dlgSave').disabled = true;
      try { await onSave(new FormData(f), f); dlg.close(); toast(L('تم الحفظ ✓', 'Saved ✓')); show(current); } catch {}
      if ($('#dlgSave')) $('#dlgSave').disabled = false;
    };
    dlg.showModal();
    return f;
  }
  function openSheet(html) {
    const dlg = $('#dlg'), f = $('#dlgForm');
    f.innerHTML = html; f.onsubmit = (e) => e.preventDefault();
    $$('[data-close]', f).forEach((b) => (b.onclick = () => dlg.close()));
    if (!dlg.open) dlg.showModal();
    return f;
  }

  // تصغير الصورة ثم رفعها
  function resize(file, max = 1600) {
    return new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
        const ctx = c.getContext('2d');
        const png = file.type === 'image/png';
        if (!png) { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
        ctx.drawImage(img, 0, 0, c.width, c.height);
        res(png ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.86)); URL.revokeObjectURL(img.src);
      };
      img.onerror = () => rej({ error: 'invalid_image' }); img.src = URL.createObjectURL(file);
    });
  }
  async function upload(file, max) { const dataUrl = await resize(file, max); return (await api('/upload', 'POST', { dataUrl })).url; }

  // ======================= الرئيسية =======================
  const CHECK = {
    payment: ['تجهيز الدفع الحقيقي (ربط Tap، أو إطفاء وضع التجربة واستخدام QR والتحويل)', 'Set up real payments (connect Tap, or turn off test mode and use QR / transfer)'],
    email: ['ربط الإيميل — عشان توصل رموز الدخول للعملاء بالإيميل', 'Connect email — so customers get their login codes by email'],
    products: ['رفع صور ومنتجات المتجر الحقيقية', 'Add your real products and photos'],
  };
  async function home() {
    const d = await refreshBadge(); if (!d) return;
    const s = d.stats;
    const todo = d.checklist.filter((c) => !c.done).length;
    const first = String(ME.name || '').split(' ')[0];
    view.innerHTML = `
      <div class="hello"><h2>${L('أهلاً', 'Hi')} ${esc(first)} 👋</h2><span class="muted">${L('هذا ملخص متجرك', 'Here’s your store at a glance')}</span></div>
      ${s.to_confirm ? `<div class="alertcard"><span style="font-size:22px">💰</span><b>${s.to_confirm} ${L(s.to_confirm === 1 ? 'طلب ينتظر تأكيد استلام المبلغ' : 'طلبات تنتظر تأكيد استلام المبلغ', s.to_confirm === 1 ? 'order waiting for you to confirm the payment' : 'orders waiting for you to confirm the payment')}</b><button class="btn sm" data-go="orders" data-view="action">${L('راجعي الآن', 'Review now')}</button></div>` : ''}
      <div class="stats">
        <a class="stat" href="#" data-go="orders" data-view="action"><small>${L('طلبات للتجهيز', 'Orders to prepare')}</small><b>${s.to_ship}</b></a>
        <div class="stat"><small>${L('مبيعات آخر 30 يوم', 'Sales, last 30 days')}</small><b>${money(s.revenue_30)}</b></div>
        <div class="stat"><small>${L('إجمالي المبيعات', 'Total sales')}</small><b>${money(s.revenue)}</b></div>
        <a class="stat" href="#" data-go="customers"><small>${L('العملاء', 'Customers')}</small><b>${s.customers}</b></a>
      </div>
      <div class="card"><div class="bar" style="margin-bottom:6px"><h3 style="margin:0">${L('يحتاج متابعة', 'Needs attention')}</h3><a href="#" data-go="orders" data-view="action">${L('كل الطلبات', 'All orders')}</a></div>
        ${d.recent.length ? `<div class="list" style="box-shadow:none;margin:0 -16px -16px">${d.recent.map(orderRow).join('')}</div>` : `<p class="muted" style="margin:0">${L('لا يوجد شيء الآن 🎉', 'Nothing right now 🎉')}</p>`}
      </div>
      <div class="card"><h3>${L('اختصارات', 'Shortcuts')}</h3><div class="quick">
        <button data-q="product"><i>👗</i>${L('منتج جديد', 'New product')}</button><button data-q="discount"><i>🏷️</i>${L('كود خصم', 'Discount code')}</button>
        <button data-go="appearance"><i>🎨</i>${L('الألوان والتصميم', 'Colours & design')}</button><button data-go="delivery"><i>🚚</i>${L('رسوم التوصيل', 'Delivery fees')}</button></div></div>
      ${todo ? `<div class="card"><h3>${L('تجهيز المتجر', 'Store setup')} <small class="muted">(${d.checklist.length - todo} ${L('من', 'of')} ${d.checklist.length})</small></h3>
        <div class="progress"><i style="width:${Math.round(((d.checklist.length - todo) / d.checklist.length) * 100)}%"></i></div>
        ${d.checklist.map((c) => `<div class="check ${c.done ? 'done' : ''}"><span class="ic">${c.done ? '✓' : '!'}</span><span>${tr(CHECK[c.key])}</span>${c.done ? '' : `<button class="btn sm sec" data-go="${c.go === 'security' ? 'messages' : c.go}">${L('إعداد', 'Set up')}</button>`}</div>`).join('')}
      </div>` : ''}`;
    wireOrderRows(d.recent);
    $('[data-q=product]').onclick = async () => productForm(null, await api('/categories'));
    $('[data-q=discount]').onclick = () => discountForm();
  }

  // ======================= الطلبات =======================
  const ordersState = { view: 'action', q: '' };
  const orderChip = (o) => o.payment_state === 'received' ? `<span class="pill s-${o.status}">${tr(STATUS[o.status])}</span>` : `<span class="pill p-${o.payment_state}">${tr(PAY[o.payment_state])}</span>`;
  const orderRow = (o) => `<a class="row ${o.payment_state === 'sent' ? 'sent' : ''}" href="#" data-oid="${o.id}">
      <span class="av">${initial(o.customer_name)}</span>
      <span class="grow"><b>${esc(o.customer_name)}</b><small class="muted"><span dir="ltr">${esc(o.ref)}</span> · ${esc(bhTime(o.created_at))}</small></span>
      <span class="end"><b>${money(o.total)}</b>${orderChip(o)}</span></a>`;
  function wireOrderRows(list) {
    $$('[data-oid]', view).forEach((a) => (a.onclick = async (e) => {
      e.preventDefault();
      let o = list.find((x) => x.id === Number(a.dataset.oid));
      if (!o || !o.items) o = (await api('/orders?view=all&q=' + encodeURIComponent(o ? o.ref : ''))).find((x) => x.id === Number(a.dataset.oid));
      if (o) openOrder(o);
    }));
  }
  async function orders() {
    const f = ordersState;
    const list = await api('/orders?' + new URLSearchParams({ view: f.view, q: f.q }));
    view.innerHTML = `
      <div class="bar"><div class="tabs">${[['action', L('يحتاج إجراء', 'To do')], ['paid', L('المدفوعة', 'Paid')], ['unpaid', L('غير مكتملة', 'Unpaid')], ['all', L('الكل', 'All')]]
        .map(([k, l]) => `<button data-t="${k}" class="${f.view === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <input class="search" id="q" type="search" placeholder="🔎 ${L('رقم الطلب، الاسم، الهاتف', 'Order no., name, phone')}" value="${esc(f.q)}"></div>
      ${f.view === 'action' ? `<p class="muted" style="margin-top:0">${L('مبالغ تحتاج تأكيد استلامها، وطلبات مدفوعة ما انشحنت بعد.', 'Payments you need to confirm, and paid orders that haven’t shipped yet.')}</p>` : ''}
      ${list.length ? `<div class="list">${list.map(orderRow).join('')}</div>` : `<p class="empty">${L('لا توجد طلبات هنا', 'No orders here')}</p>`}`;
    $$('.tabs button', view).forEach((b) => (b.onclick = () => { f.view = b.dataset.t; orders(); }));
    let tm; $('#q').oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { f.q = e.target.value.trim(); orders().then(() => { const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }); }, 350); };
    wireOrderRows(list);
  }
  function openOrder(o) {
    const steps = ['new', 'processing', 'shipped', 'delivered'];
    const si = steps.indexOf(o.status);
    const paid = o.payment_state === 'received';
    const items = o.items.map((i) => `<div class="it"><img class="thumb" src="${esc(i.image || BLANK)}" alt=""><div><b>${esc(LANG === 'en' ? i.name_en : i.name_ar)}</b> × ${i.qty}<br>
      ${i.size === 'custom' ? `<span class="pill s-processing">${L('تفصيل (إنش)', 'Made to measure (inch)')}</span><br><small>${Object.entries(i.measurements || {}).map(([k, v]) => `${tr(MEAS[k]) || k} <b>${esc(v)}</b>`).join(' · ')}</small>` : `<small>${L('المقاس', 'Size')} <b>${esc(i.size || '-')}</b></small>`}
      ${i.note ? `<br><small class="muted">${L('ملاحظة', 'Note')}: ${esc(i.note)}</small>` : ''}<br><small>${money(i.price * i.qty)}</small></div></div>`).join('');
    const f = openSheet(`<div class="od">
      <div class="od-head"><div><h2 dir="ltr" style="text-align:start">${esc(o.ref)}</h2><span class="muted">${esc(bhTime(o.created_at))}</span></div><button type="button" class="x" data-close>×</button></div>
      ${!paid ? `<div class="payact">
        <b>${o.payment_state === 'sent' ? L('💰 العميلة تقول إنها دفعت — شيكي إن المبلغ وصل حسابك، ثم اضغطي تأكيد', '💰 The customer says she paid — check the money is in your account, then tap confirm')
          : o.payment_state === 'rejected' ? L('الدفع لم يكتمل (مرفوض أو ملغي)', 'Payment not completed (declined or cancelled)') : L('بانتظار الدفع', 'Waiting for payment')}</b>
        ${o.receipt ? `<img src="${esc(rcptUrl(o))}" alt="receipt" data-rcpt="${esc(o.ref)}">` : o.payment_state === 'sent' ? `<span class="muted">${L('ما أرفقت صورة إيصال', 'No receipt photo attached')}</span>` : ''}
        <button type="button" class="btn ok full" data-confirm>✓ ${L('وصلني المبلغ', 'I received')} ${money(o.total)}</button></div>`
      : `<div><h4 style="margin:0 0 8px" class="muted">${L('حالة الطلب', 'Order status')} <small>(${L('اضغطي للتغيير', 'tap to change')})</small></h4><div class="stepper">${steps.map((k, i) => `<button type="button" data-st="${k}" class="${k === o.status ? 'on' : i < si ? 'done' : ''}">${tr(STATUS[k])}</button>`).join('')}</div>
        ${o.status === 'cancelled' ? `<p class="pill s-cancelled" style="margin-top:8px">${tr(STATUS.cancelled)}</p>` : ''}</div>`}
      <div class="grid2">
        <div class="blk"><h4>${L('العميلة', 'Customer')}</h4><p><b>${esc(o.customer_name)}</b>${o.phone ? `<br><a href="tel:+973${esc(o.phone)}" dir="ltr">+973 ${esc(o.phone)}</a> · <a href="https://wa.me/973${esc(o.phone)}" target="_blank" rel="noopener">${L('واتساب', 'WhatsApp')}</a>` : ''}${o.email ? `<br><span dir="ltr" style="font-size:13px">${esc(o.email)}</span>` : ''}</p></div>
        <div class="blk"><h4>${L('العنوان', 'Address')}</h4><p>${esc(o.area)}<br>${L('مجمع', 'Block')} ${esc(o.block)} · ${L('طريق', 'Road')} ${esc(o.road)} · ${L('مبنى', 'Building')} ${esc(o.building)}${o.flat ? ' · ' + L('شقة', 'Flat') + ' ' + esc(o.flat) : ''}</p>${o.notes ? `<p class="muted" style="margin-top:6px">📝 ${esc(o.notes)}</p>` : ''}</div>
      </div>
      <div class="blk"><h4>${L('القطع', 'Items')}</h4><div class="items">${items}</div>
        <div style="margin-top:10px"><div class="tr"><span>${L('المجموع', 'Subtotal')}</span><span>${money(o.subtotal)}</span></div>
        ${o.discount_amount ? `<div class="tr"><span>${L('خصم', 'Discount')} (${esc(o.discount_code)})</span><span>− ${money(o.discount_amount)}</span></div>` : ''}
        <div class="tr"><span>${L('التوصيل', 'Delivery')}</span><span>${money(o.delivery_fee)}</span></div><div class="tr total"><span>${L('الإجمالي', 'Total')}</span><span>${money(o.total)}</span></div></div></div>
      <div class="blk"><h4>${L('الدفع', 'Payment')}</h4><p>${tr(METHOD[o.payment_method])}${o.card_info && o.card_info.last4 ? ' •••• ' + esc(o.card_info.last4) : ''} · <span class="pill p-${o.payment_state}">${tr(PAY[o.payment_state])}</span></p>
        ${o.payment_id ? `<p class="muted" style="margin-top:4px">${L('رقم العملية', 'Transaction')}: <span dir="ltr">${esc(o.payment_id)}</span>${o.gateway_status ? ' · ' + esc(o.gateway_status) : ''}</p>` : ''}
        ${paid && o.receipt ? `<p style="margin-top:6px"><a href="${esc(rcptUrl(o))}" target="_blank" rel="noopener" data-rcpt="${esc(o.ref)}">📎 ${L('صورة الإيصال', 'Receipt photo')}</a></p>` : ''}</div>
      <details><summary class="muted" style="cursor:pointer">${L('خيارات أخرى', 'More options')}</summary><div class="fields" style="margin-top:10px">
        <label class="f">${L('تغيير حالة الدفع يدوياً', 'Change payment status manually')}<select data-pay>${Object.entries({ awaiting: L('بانتظار الدفع', 'Waiting for payment'), sent: L('العميلة دفعت (بانتظار تأكيدك)', 'Customer paid (waiting for you)'), received: L('وصل المبلغ', 'Payment received'), rejected: L('مرفوض / لم يكتمل', 'Declined / not completed') }).map(([k, v]) => `<option value="${k}" ${o.payment_state === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        ${paid && o.status !== 'cancelled' ? `<button type="button" class="link danger" data-st="cancelled" style="justify-self:start">${L('إلغاء الطلب', 'Cancel order')}</button>` : ''}</div></details>
    </div>`);
    const reload = async () => { const n = (await api('/orders?view=all&q=' + encodeURIComponent(o.ref))).find((x) => x.id === o.id); if (n) openOrder(n); if (current === 'orders') orders(); else if (current === 'home') home(); refreshBadge(); };
    const setPay = async (state) => { await api(`/orders/${o.id}/payment`, 'PUT', { state }); toast(state === 'received' ? L('تم ✓ — صفحة العميلة تتحدث تلقائياً لـ "تم الطلب"', 'Done ✓ — the customer’s page updates to “Order confirmed” by itself') : L('تم تحديث حالة الدفع', 'Payment status updated')); reload(); };
    const c = $('[data-confirm]', f); if (c) c.onclick = async () => { if (await ask(L(`تأكيد وصول ${money(o.total)} من ${o.customer_name}؟`, `Confirm you received ${money(o.total)} from ${o.customer_name}?`), L('نعم، وصل المبلغ', 'Yes, received'))) setPay('received'); };
    $('[data-pay]', f).onchange = (e) => setPay(e.target.value);
    $$('[data-st]', f).forEach((b) => (b.onclick = async () => {
      if (b.dataset.st === 'cancelled' && !(await ask(L('إلغاء هذا الطلب؟', 'Cancel this order?'), L('إلغاء الطلب', 'Cancel order'), true))) return;
      await api(`/orders/${o.id}/status`, 'PUT', { status: b.dataset.st }); toast(L('تم — تظهر الحالة للعميلة في حسابها', 'Done — the customer sees the new status in her account')); reload();
    }));
  }

  // ======================= العملاء =======================
  let custQ = '';
  async function customers() {
    const list = await api('/customers?q=' + encodeURIComponent(custQ));
    view.innerHTML = `
      <div class="bar"><span class="muted">${list.length} ${L('عميلة مسجلة', 'registered customers')}</span><input class="search" id="q" type="search" placeholder="🔎 ${L('الاسم، الإيميل، الهاتف', 'Name, email, phone')}" value="${esc(custQ)}"></div>
      ${list.length ? `<div class="list">${list.map((c) => `<a class="row" href="#" data-c="${c.id}" style="${c.disabled ? 'opacity:.5' : ''}">
        <span class="av">${initial(c.name)}</span>
        <span class="grow"><b>${esc(c.name)}${c.disabled ? ` <span class="pill off">${L('موقوف', 'Blocked')}</span>` : ''}</b><small class="muted" dir="ltr" style="text-align:start">${esc(phoneTxt(c.phone) || c.email || '')}</small></span>
        <span class="end"><b>${money(c.spent)}</b><small class="muted">${c.orders} ${L('طلب', 'orders')}</small></span></a>`).join('')}</div>` : `<p class="empty">${L('لا يوجد عملاء بعد', 'No customers yet')}</p>`}`;
    let tm; $('#q').oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { custQ = e.target.value.trim(); customers().then(() => { const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }); }, 350); };
    $$('[data-c]', view).forEach((a) => (a.onclick = (e) => { e.preventDefault(); openCustomer(list.find((x) => x.id === Number(a.dataset.c))); }));
  }
  async function openCustomer(c) {
    const m = c.measurements || {};
    const wl = (c.wishlist || []).length ? (await api('/products')).filter((p) => c.wishlist.includes(p.id)) : [];
    const has = Object.keys(m).length;
    const f = openSheet(`<div class="od">
      <div class="od-head"><div style="display:flex;gap:12px;align-items:center"><span class="av" style="width:48px;height:48px;border-radius:50%;background:var(--soft);display:grid;place-items:center;font-weight:700;color:var(--ink)">${initial(c.name)}</span><div><h2>${esc(c.name)}</h2><span class="muted">${L('منذ', 'Since')} ${esc(bhTime(c.created_at))}</span></div></div><button type="button" class="x" data-close>×</button></div>
      <div class="grid2"><div class="blk"><h4>${L('التواصل', 'Contact')}</h4><p>${c.phone ? `<a href="tel:+973${esc(c.phone)}" dir="ltr">+973 ${esc(c.phone)}</a> · <a href="https://wa.me/973${esc(c.phone)}" target="_blank" rel="noopener">${L('واتساب', 'WhatsApp')}</a><br>` : ''}<span dir="ltr" style="font-size:13px">${esc(c.email || '')}</span></p></div>
        <div class="blk"><h4>${L('المشتريات', 'Purchases')}</h4><p><b>${money(c.spent)}</b> · ${c.orders} ${L('طلب مدفوع', 'paid orders')}<br><span class="muted">${esc(c.area || '')}</span></p></div></div>
      <div class="blk"><h4>${L('المقاسات', 'Measurements')} ${c.pref_size ? `· ${L('المقاس الجاهز', 'Standard size')} <b>${esc(c.pref_size)}</b>` : ''}</h4>
        ${has ? `<div class="grid2" style="gap:4px 12px">${Object.keys(MEAS).filter((k) => m[k] != null).map((k) => `<div class="tr"><span>${tr(MEAS[k])}</span><b>${esc(m[k])} ${L('إنش', 'in')}</b></div>`).join('')}</div>` : `<p class="muted">${L('لا توجد مقاسات محفوظة', 'No saved measurements')}</p>`}</div>
      <div class="blk"><h4>♥ ${L('المفضلة', 'Wishlist')} ${wl.length ? `(${wl.length})` : ''}</h4>
        ${wl.length ? `<div class="items">${wl.map((p) => `<div class="it"><img class="thumb" src="${esc(p.images[0] || BLANK)}" alt=""><div><b>${esc(nm(p))}</b><br><small>${money(p.sale_price || p.price)}</small></div></div>`).join('')}</div>` : `<p class="muted">${L('ما حفظت شي بعد', 'Nothing saved yet')}</p>`}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn sec sm" data-pw>${L('تعيين كلمة مرور جديدة', 'Set a new password')}</button>
        <button type="button" class="btn sm ${c.disabled ? 'ok' : 'danger'}" data-dis>${c.disabled ? L('تفعيل الحساب', 'Unblock account') : L('إيقاف الحساب', 'Block account')}</button></div>
      <p class="muted" style="margin:0">${L('العميلة تقدر تغيّر كلمة المرور بنفسها من "نسيتي كلمة المرور؟" (رمز على هاتفها أو إيميلها).', 'Customers can reset their own password with “Forgot password?” (a code to their phone or email).')}</p></div>`);
    $('[data-pw]', f).onclick = () => openDialog(`<h2>${L('كلمة مرور جديدة لـ', 'New password for')} ${esc(c.name)}</h2><label class="f">${L('كلمة المرور', 'Password')} <small>(${L('8 أحرف على الأقل، حروف وأرقام — تسجل خروجها من كل الأجهزة', 'at least 8 characters, letters and numbers — logs her out everywhere')})</small><input name="password" minlength="8" required autocomplete="off" dir="ltr"></label>`,
      async (fd) => { await api(`/customers/${c.id}/password`, 'PUT', { password: fd.get('password') }); });
    $('[data-dis]', f).onclick = async () => {
      if (!c.disabled && !(await ask(L(`إيقاف حساب ${c.name}؟ ما تقدر تسجل دخول أو تطلب.`, `Block ${c.name}? She won’t be able to log in or order.`), L('إيقاف', 'Block'), true))) return;
      await api(`/customers/${c.id}/disabled`, 'PUT', { disabled: !c.disabled }); toast(L('تم', 'Done')); $('#dlg').close(); customers();
    };
  }

  // ======================= المنتجات (المنتجات · الأقسام · أكواد الخصم) =======================
  const subtabs = (on) => `<div class="bar"><div class="tabs">${[['products', L('المنتجات', 'Products')], ['categories', L('الأقسام', 'Categories')], ['discounts', L('أكواد الخصم', 'Discount codes')]]
    .map(([k, l]) => `<button data-go="${k}" class="${on === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
  let prodFilter = { q: '', cat: '' };
  async function products() {
    const [list, cats] = await Promise.all([api('/products'), api('/categories')]);
    const catName = (id) => nm(cats.find((c) => c.id === id)) || L('بدون قسم', 'No category');
    const shown = list.filter((p) => (!prodFilter.cat || String(p.category_id) === prodFilter.cat) && (!prodFilter.q || (p.name_ar + ' ' + p.name_en).toLowerCase().includes(prodFilter.q.toLowerCase())));
    view.innerHTML = `${subtabs('products')}
      <div class="bar"><input class="search" id="q" type="search" placeholder="🔎 ${L('بحث', 'Search')}" value="${esc(prodFilter.q)}">
        <select id="cat" style="max-width:200px"><option value="">${L('كل الأقسام', 'All categories')}</option>${cats.map((c) => `<option value="${c.id}" ${String(c.id) === prodFilter.cat ? 'selected' : ''}>${esc(nm(c))}</option>`).join('')}</select>
        <button class="btn" id="add">+ ${L('منتج جديد', 'New product')}</button></div>
      <div class="pgrid">${shown.map((p) => `
        <div class="pcard ${p.active ? '' : 'off'}">
          <img src="${esc(p.images[0] || BLANK)}" alt="" data-e="${p.id}">
          <div class="pb"><b>${esc(nm(p))}</b><span class="muted">${esc(catName(p.category_id))}</span>
            <span>${p.sale_price ? `<s class="muted">${bhd(p.price)}</s> <b>${bhd(p.sale_price)}</b>` : `<b>${bhd(p.price)}</b>`} ${BD()} ${p.featured ? `<span class="pill warn">⭐ ${L('مميز', 'Featured')}</span>` : ''}${p.wishes ? ` <span class="pill" title="${L('عدد العملاء اللي حفظوها في المفضلة', 'Customers who saved it to their wishlist')}">♥ ${p.wishes}</span>` : ''}</span></div>
          <div class="pa"><label class="toggle"><input type="checkbox" data-act="${p.id}" ${p.active ? 'checked' : ''}> ${L('معروض', 'Visible')}</label>
            <button class="btn sec sm" data-e="${p.id}">${L('تعديل', 'Edit')}</button></div>
        </div>`).join('') || `<p class="empty">${L('لا توجد منتجات', 'No products')}</p>`}</div>`;
    $('#add').onclick = () => productForm(null, cats);
    $('#q').oninput = (e) => { prodFilter.q = e.target.value; clearTimeout(products.t); products.t = setTimeout(() => products().then(() => { const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }), 300); };
    $('#cat').onchange = (e) => { prodFilter.cat = e.target.value; products(); };
    $$('[data-act]', view).forEach((c) => (c.onchange = async () => { await api('/products/' + c.dataset.act, 'PATCH', { active: c.checked }); toast(c.checked ? L('المنتج ظاهر في المتجر', 'Product is visible in the store') : L('تم إخفاء المنتج', 'Product hidden')); c.closest('.pcard').classList.toggle('off', !c.checked); }));
    $$('[data-e]', view).forEach((b) => (b.onclick = () => productForm(list.find((p) => p.id === Number(b.dataset.e)), cats)));
  }

  async function productForm(p, cats) {
    const s = SET || (await loadSettings());
    p = p || { name_ar: '', name_en: '', desc_ar: '', desc_en: '', price: '', sale_price: null, sizes: String(s.default_sizes || '').split(/[,،\s]+/).filter(Boolean), images: [], active: true, featured: false, sort: 0, allow_custom: true, category_id: cats[0] && cats[0].id };
    let images = [...p.images];
    const f = openDialog(`
      <h2>${p.id ? L('تعديل منتج', 'Edit product') : L('منتج جديد', 'New product')}</h2>
      <fieldset><legend>${L('الصور', 'Photos')}</legend>
        <div class="imgs" id="imgs"></div>
        <label class="btn sec sm" style="justify-self:start;cursor:pointer">📷 ${L('إضافة صور', 'Add photos')}<input type="file" id="up" accept="image/png,image/jpeg,image/webp" multiple hidden></label>
        <small class="muted">${L('اضغطي على صورة لجعلها الرئيسية', 'Tap a photo to make it the main one')}</small>
      </fieldset>
      <fieldset><legend>${L('الاسم والسعر', 'Name & price')}</legend>
        <div class="grid2"><label class="f">${L('الاسم بالعربي', 'Name (Arabic)')} *<input name="name_ar" value="${esc(p.name_ar)}" dir="rtl" required></label>
        <label class="f">${L('الاسم بالإنجليزي', 'Name (English)')} *<input name="name_en" value="${esc(p.name_en)}" dir="ltr" required></label></div>
        <div class="grid2"><label class="f">${L('السعر', 'Price')} (${BD()}) *<input name="price" type="number" step="0.001" min="0.001" inputmode="decimal" value="${p.price ? bhd(p.price) : ''}" required></label>
        <label class="f">${L('سعر التخفيض', 'Sale price')} <small>(${L('اختياري', 'optional')})</small><input name="sale_price" type="number" step="0.001" min="0" inputmode="decimal" value="${p.sale_price ? bhd(p.sale_price) : ''}"></label></div>
        <label class="f">${L('القسم', 'Category')}<select name="category_id"><option value="">${L('بدون قسم', 'No category')}</option>${cats.map((c) => `<option value="${c.id}" ${c.id === p.category_id ? 'selected' : ''}>${esc(nm(c))}</option>`).join('')}</select></label>
      </fieldset>
      <fieldset><legend>${L('المقاسات', 'Sizes')}</legend>
        <label class="f">${L('المقاسات الجاهزة', 'Ready sizes')} <small>(${L('افصلي بفاصلة — فارغ إذا تفصيل فقط', 'separate with commas — empty if made-to-measure only')})</small><input name="sizes" value="${esc(p.sizes.join(', '))}" dir="ltr"></label>
        <label class="toggle"><input type="checkbox" name="allow_custom" ${p.allow_custom !== false ? 'checked' : ''}> ${L('يقبل التفصيل حسب مقاس العميلة', 'Can be made to the customer’s measurements')}</label>
      </fieldset>
      <fieldset><legend>${L('الوصف', 'Description')}</legend>
        <label class="f">${L('بالعربي', 'Arabic')}<textarea name="desc_ar" rows="3" dir="rtl">${esc(p.desc_ar)}</textarea></label>
        <label class="f">${L('بالإنجليزي', 'English')}<textarea name="desc_en" rows="3" dir="ltr">${esc(p.desc_en)}</textarea></label>
      </fieldset>
      <fieldset><legend>${L('الظهور', 'Visibility')}</legend>
        <label class="toggle"><input type="checkbox" name="active" ${p.active ? 'checked' : ''}> ${L('معروض في المتجر', 'Visible in the store')}</label>
        <label class="toggle"><input type="checkbox" name="featured" ${p.featured ? 'checked' : ''}> ${L('مميز (يظهر أول الصفحة الرئيسية)', 'Featured (shown first on the home page)')}</label>
        <label class="f">${L('الترتيب', 'Order')} <small>(${L('الأصغر يظهر أول', 'smaller shows first')})</small><input name="sort" type="number" value="${p.sort || 0}" style="max-width:140px"></label>
        ${p.id ? `<button type="button" class="link danger" id="delP" style="justify-self:start">${L('حذف المنتج نهائياً', 'Delete product')}</button>` : ''}
      </fieldset>`,
    async (fd) => {
      const body = { ...Object.fromEntries(fd), images, active: fd.has('active'), featured: fd.has('featured'), allow_custom: fd.has('allow_custom') };
      await api(p.id ? '/products/' + p.id : '/products', p.id ? 'PUT' : 'POST', body);
    });
    const drawImgs = () => {
      $('#imgs', f).innerHTML = images.map((u, i) => `<div class="${i ? '' : 'first'}"><img src="${esc(u)}" data-main="${i}" style="cursor:pointer"><button type="button" data-i="${i}">×</button></div>`).join('') || `<span class="muted">${L('لا توجد صور', 'No photos')}</span>`;
      $$('#imgs button', f).forEach((b) => (b.onclick = () => { images.splice(Number(b.dataset.i), 1); drawImgs(); }));
      $$('[data-main]', f).forEach((im) => (im.onclick = () => { const i = Number(im.dataset.main); images.unshift(images.splice(i, 1)[0]); drawImgs(); }));
    };
    drawImgs();
    $('#up', f).onchange = async (e) => {
      for (const file of e.target.files) { try { images.push(await upload(file)); drawImgs(); } catch {} }
      e.target.value = '';
    };
    if ($('#delP', f)) $('#delP', f).onclick = async () => { if (!(await ask(L('حذف المنتج نهائياً؟ (لإخفائه مؤقتاً أطفئي زر "معروض")', 'Delete this product? (To hide it for now, just turn off “Visible”)'), L('حذف', 'Delete'), true))) return; await api('/products/' + p.id, 'DELETE'); $('#dlg').close(); toast(L('تم الحذف', 'Deleted')); show('products'); };
  }

  async function categories() {
    const list = await api('/categories');
    view.innerHTML = `${subtabs('categories')}
      <div class="bar"><span class="muted">${L('الأقسام تظهر في قائمة ☰ وأعلى المتجر', 'Categories show in the ☰ menu and at the top of the store')}</span><button class="btn" id="add">+ ${L('قسم جديد', 'New category')}</button></div>
      <div class="list">${list.map((c) => `<a class="row" href="#" data-e="${c.id}"><span class="grow"><b>${esc(nm(c))}</b><small class="muted">${esc(LANG === 'en' ? c.name_ar : c.name_en)} · ${c.products} ${L('منتج', 'products')}</small></span>
        <span class="pill ${c.active ? 'on' : 'off'}">${c.active ? L('ظاهر', 'Visible') : L('مخفي', 'Hidden')}</span></a>`).join('') || `<p class="empty">${L('لا توجد أقسام', 'No categories')}</p>`}</div>`;
    const form = (c) => {
      c = c || { name_ar: '', name_en: '', slug: '', sort: list.length, active: 1 };
      const f = openDialog(`<h2>${c.id ? L('تعديل قسم', 'Edit category') : L('قسم جديد', 'New category')}</h2>
        <div class="grid2"><label class="f">${L('الاسم بالعربي', 'Name (Arabic)')} *<input name="name_ar" value="${esc(c.name_ar)}" dir="rtl" required></label>
        <label class="f">${L('الاسم بالإنجليزي', 'Name (English)')} *<input name="name_en" value="${esc(c.name_en)}" dir="ltr" required></label></div>
        <label class="f">${L('الترتيب', 'Order')} <small>(${L('الأصغر يظهر أول', 'smaller shows first')})</small><input name="sort" type="number" value="${c.sort}" style="max-width:140px"></label>
        <input type="hidden" name="slug" value="${esc(c.slug)}">
        <label class="toggle"><input type="checkbox" name="active" ${c.active ? 'checked' : ''}> ${L('ظاهر في المتجر', 'Visible in the store')}</label>
        ${c.id ? `<button type="button" class="link danger" id="delC" style="justify-self:start">${L('حذف القسم', 'Delete category')}</button>` : ''}`,
      async (fd) => {
        const b = { ...Object.fromEntries(fd), active: fd.has('active') };
        if (!b.slug) b.slug = String(b.name_en || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
        await api(c.id ? '/categories/' + c.id : '/categories', c.id ? 'PUT' : 'POST', b);
      });
      if ($('#delC', f)) $('#delC', f).onclick = async () => { if (!(await ask(L('حذف القسم؟ المنتجات التابعة له تبقى بدون قسم.', 'Delete this category? Its products stay, without a category.'), L('حذف', 'Delete'), true))) return; await api('/categories/' + c.id, 'DELETE'); $('#dlg').close(); toast(L('تم الحذف', 'Deleted')); categories(); };
    };
    $('#add').onclick = () => form();
    $$('[data-e]', view).forEach((b) => (b.onclick = (e) => { e.preventDefault(); form(list.find((c) => c.id === Number(b.dataset.e))); }));
  }

  function discountForm(d) {
    d = d || { code: '', type: 'percent', value: '', min_total: 0, max_uses: null, expires_at: '', active: 1 };
    const f = openDialog(`<h2>${d.id ? L('تعديل كود', 'Edit code') : L('كود خصم جديد', 'New discount code')}</h2>
      <div class="grid2"><label class="f">${L('الكود', 'Code')} * <small>(${L('حروف إنجليزية وأرقام', 'English letters and numbers')})</small><input name="code" value="${esc(d.code)}" dir="ltr" required style="text-transform:uppercase" placeholder="EID20"></label>
      <label class="f">${L('نوع الخصم', 'Type')}<select name="type"><option value="percent" ${d.type === 'percent' ? 'selected' : ''}>${L('نسبة مئوية %', 'Percentage %')}</option><option value="fixed" ${d.type === 'fixed' ? 'selected' : ''}>${L('مبلغ ثابت', 'Fixed amount')} (${BD()})</option></select></label></div>
      <div class="grid2"><label class="f">${L('القيمة', 'Value')} *<input name="value" type="number" step="0.001" min="0.001" value="${d.value === '' ? '' : d.type === 'fixed' ? bhd(d.value) : d.value}" required></label>
      <label class="f">${L('الحد الأدنى للطلب', 'Minimum order')} (${BD()})<input name="min_total" type="number" step="0.001" min="0" value="${bhd(d.min_total)}"></label></div>
      <div class="grid2"><label class="f">${L('أقصى عدد استخدام', 'Max uses')} <small>(${L('فارغ = بلا حد', 'empty = no limit')})</small><input name="max_uses" type="number" min="0" value="${d.max_uses ?? ''}"></label>
      <label class="f">${L('تاريخ الانتهاء', 'Expires on')} <small>(${L('اختياري', 'optional')})</small><input name="expires_at" type="date" value="${esc(d.expires_at || '')}"></label></div>
      <label class="toggle"><input type="checkbox" name="active" ${d.active ? 'checked' : ''}> ${L('فعّال', 'Active')}</label>
      ${d.id ? `<button type="button" class="link danger" id="delD" style="justify-self:start">${L('حذف الكود', 'Delete code')}</button>` : ''}`,
    async (fd) => { await api(d.id ? '/discounts/' + d.id : '/discounts', d.id ? 'PUT' : 'POST', { ...Object.fromEntries(fd), active: fd.has('active') }); });
    if ($('#delD', f)) $('#delD', f).onclick = async () => { if (!(await ask(L('حذف الكود؟', 'Delete this code?'), L('حذف', 'Delete'), true))) return; await api('/discounts/' + d.id, 'DELETE'); $('#dlg').close(); toast(L('تم الحذف', 'Deleted')); show('discounts'); };
  }
  async function discounts() {
    const list = await api('/discounts');
    view.innerHTML = `${subtabs('discounts')}
      <div class="bar"><span class="muted">${L('يُحسب استخدام الكود بعد نجاح الدفع فقط', 'A use is counted only after payment succeeds')}</span><button class="btn" id="add">+ ${L('كود جديد', 'New code')}</button></div>
      <div class="list">${list.map((d) => `<a class="row" href="#" data-e="${d.id}"><span class="av" style="border-radius:12px">🏷️</span>
        <span class="grow"><b dir="ltr" style="text-align:start">${esc(d.code)}</b><small class="muted">${L('خصم', 'Discount')} ${d.type === 'percent' ? d.value + '%' : money(d.value)}${d.min_total ? ' · ' + L('للطلبات فوق', 'orders over') + ' ' + money(d.min_total) : ''}${d.expires_at ? ' · ' + L('ينتهي', 'ends') + ' ' + esc(d.expires_at) : ''}</small></span>
        <span class="end"><span class="pill ${d.active ? 'on' : 'off'}">${d.active ? L('فعال', 'Active') : L('متوقف', 'Off')}</span><small class="muted">${L('استُخدم', 'Used')} ${d.used}${d.max_uses != null ? ' / ' + d.max_uses : ''}</small></span></a>`).join('') || `<p class="empty">${L('لا توجد أكواد', 'No codes')}</p>`}</div>`;
    $('#add').onclick = () => discountForm();
    $$('[data-e]', view).forEach((b) => (b.onclick = (e) => { e.preventDefault(); discountForm(list.find((x) => x.id === Number(b.dataset.e))); }));
  }

  // ======================= الإعدادات =======================
  async function settings() {
    await loadSettings();
    const chev = LANG === 'ar' ? '‹' : '›';
    const tile = (v, icon, title, sub, out) => `<button class="tile ${out ? 'out' : ''}" data-go="${v}"><i>${icon}</i><span><b>${title}</b><small>${sub}</small></span><span class="muted">${chev}</span></button>`;
    view.innerHTML = `<div class="tiles">
      ${tile('appearance', '🎨', L('المظهر والتصميم', 'Look & design'), L('الاسم، الشعار، الألوان، البانر، فتح/إغلاق المتجر', 'Name, logo, colours, banner, open/close the store'))}
      ${tile('delivery', '🚚', L('التوصيل والمناطق', 'Delivery & areas'), L(`الرسوم ${bhd(SET.delivery_default_fee)} د.ب · رسوم خاصة لكل منطقة`, `Fee ${bhd(SET.delivery_default_fee)} BD · special fees per area`))}
      ${tile('payments', '💳', L('الدفع', 'Payments'), ME.test ? L('⚠️ وضع تجريبي — البطاقة، BenefitPay، QR', '⚠️ Test mode — card, BenefitPay, QR') : L('البطاقة، تطبيق BenefitPay، QR، التحويل', 'Card, BenefitPay app, QR, transfer'), ME.test)}
      ${tile('messages', '✉️', L('رموز التحقق (الإيميل)', 'Login codes (email)'), ME.mail ? L('الإيميل يعمل ✓', 'Email is working ✓') : L('⚠️ الإيميل غير مربوط', '⚠️ Email not connected'), !ME.mail)}
      ${tile('pages', '📄', L('الصفحات والتواصل', 'Pages & contact'), L('من نحن، التوصيل والاستبدال، إنستغرام، واتساب', 'About, shipping & exchange, Instagram, WhatsApp'))}
    </div>
    <div class="card" style="margin-top:14px"><h3>${L('حسابك', 'Your account')}</h3>
      <p class="muted" style="margin:0 0 12px">${L('أنتِ داخلة بـ', 'Logged in as')} <b dir="ltr">${esc(ME.email)}</b>. ${L('لوحة التحكم تفتح لهذا الإيميل فقط.', 'Only this email can open the admin panel.')}</p>
      <span style="display:flex;gap:8px;flex-wrap:wrap"><a class="btn sec sm" href="/" target="_blank" rel="noopener">${tr(STATIC.view_store)}</a><button class="btn sec sm" id="out2">${tr(STATIC.logout)}</button></span></div>`;
    $('#out2').onclick = logout;
  }

  let SET = null;
  const loadSettings = async () => (SET = await api('/settings'));
  function fld(k, label, type = 'text', hint = '') {
    const v = SET[k] ?? '';
    const h = hint ? ` <small>${hint}</small>` : '';
    if (type === 'toggle') return `<label class="toggle"><input type="checkbox" data-k="${k}" data-type="toggle" ${v === '1' ? 'checked' : ''}> ${label}</label>`;
    if (type === 'textarea') return `<label class="f">${label}${h}<textarea data-k="${k}" rows="4" dir="${/_en$/.test(k) ? 'ltr' : 'rtl'}">${esc(v)}</textarea></label>`;
    if (type === 'money') return `<label class="f">${label}${h}<input data-k="${k}" data-type="money" type="number" step="0.001" min="0" inputmode="decimal" value="${bhd(v)}"></label>`;
    if (type === 'color') return `<label class="f">${label}<span class="color"><input type="color" data-k="${k}" value="${esc(v)}"><input data-hex="${k}" value="${esc(v)}" dir="ltr" maxlength="7"></span></label>`;
    if (type === 'image') return `<div class="f"><label class="f">${label}${h}</label><div class="imgpick" data-k="${k}" data-type="image" data-val="${esc(v)}">
      <img src="${esc(v || BLANK)}" alt=""><label class="btn sec sm" style="cursor:pointer">📷 ${v ? L('تغيير', 'Change') : L('رفع صورة', 'Upload')}<input type="file" accept="image/png,image/jpeg,image/webp" hidden></label>${v ? `<button type="button" class="link danger" data-clear>${L('إزالة', 'Remove')}</button>` : ''}</div></div>`;
    if (type === 'secret') return `<label class="f">${label}${h}<input data-k="${k}" data-type="secret" type="password" autocomplete="new-password" dir="ltr" placeholder="${SET['has_' + k] ? L('•••••••• (محفوظ — اكتبي قيمة جديدة لتغييره)', '•••••••• (saved — type a new one to change it)') : ''}"></label>`;
    const dir = /_ar$/.test(k) ? 'rtl' : /_en$|url|email|instagram|tiktok|snapchat|whatsapp|phone|smtp|mail|tap_|twilio|transfer_iban|transfer_benefit/.test(k + type) ? 'ltr' : 'auto';
    return `<label class="f">${label}${h}<input data-k="${k}" value="${esc(v)}" type="${type === 'number' ? 'number' : type === 'email' ? 'email' : 'text'}" dir="${dir}"></label>`;
  }
  const pair = (k, label, type = 'text', hint = '') => `<div class="grid2">${fld(k + '_ar', label + ` (${L('عربي', 'Arabic')})`, type, hint)}${fld(k + '_en', label + ' (English)', type, hint)}</div>`;
  const advanced = (title, html, open) => `<details class="adv" ${open ? 'open' : ''}><summary>${title}</summary><div class="fields">${html}</div></details>`;
  function readFields(root) {
    const out = {};
    $$('[data-k]', root).forEach((el) => {
      const k = el.dataset.k, type = el.dataset.type;
      if (type === 'toggle') out[k] = el.checked ? '1' : '0';
      else if (type === 'image') out[k] = el.dataset.val || '';
      else if (type === 'secret') { if (el.value) out[k] = el.value; }
      else out[k] = el.value;
    });
    return out;
  }
  function wireFields(root) {
    $$('.imgpick', root).forEach((box) => {
      $('input[type=file]', box).onchange = async (e) => {
        const file = e.target.files[0]; if (!file) return;
        try { const url = await upload(file, box.dataset.k === 'logo' ? 600 : 1800); box.dataset.val = url; $('img', box).src = url; toast(L('تم رفع الصورة — اضغطي حفظ', 'Uploaded — now tap Save')); } catch {}
      };
      const c = $('[data-clear]', box); if (c) c.onclick = () => { box.dataset.val = ''; $('img', box).src = BLANK; };
    });
    $$('input[type=color]', root).forEach((c) => {
      const hex = $(`[data-hex="${c.dataset.k}"]`, root);
      c.oninput = () => { hex.value = c.value; root.dispatchEvent(new Event('colors')); };
      hex.oninput = () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) { c.value = hex.value; root.dispatchEvent(new Event('colors')); } };
    });
  }
  async function settingsPage(html, after) {
    await loadSettings();
    view.innerHTML = `<form id="sf">${html()}<div class="save-bar"><button class="btn">💾 ${L('حفظ', 'Save')}</button><span class="muted">${L('تظهر في المتجر مباشرة بعد الحفظ', 'Changes show in the store right after saving')}</span></div></form>`;
    const f = $('#sf');
    wireFields(f);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const b = readFields(f);
      if (f.validate && !f.validate(b)) return;
      const btn = $('.save-bar .btn', f); btn.disabled = true;
      try { await api('/settings', 'PUT', b); toast(L('تم الحفظ ✓', 'Saved ✓')); ME = await api('/me'); banner(); await settingsPage(html, after); } catch {}
      btn.disabled = false;
    };
    if (after) after(f);
  }

  // ---------- التوصيل ----------
  async function delivery() {
    await loadSettings();
    const areas = await api('/areas');
    const def = bhd(SET.delivery_default_fee);
    view.innerHTML = `
      <form class="card" id="feeF"><h3>${L('الرسوم', 'Fees')}</h3>
        <div class="grid2">${fld('delivery_default_fee', L('رسوم التوصيل لكل المناطق', 'Delivery fee for all areas') + ` (${BD()})`, 'money')}${fld('free_delivery_over', L('توصيل مجاني للطلبات فوق', 'Free delivery for orders over') + ` (${BD()})`, 'money', L('0 = بدون', '0 = off'))}</div>
        <div style="margin-top:12px"><button class="btn">${L('حفظ', 'Save')}</button></div></form>
      <div class="card" style="padding:0;overflow:hidden"><div style="padding:16px 16px 0"><div class="bar"><h3 style="margin:0">${L('المناطق', 'Areas')} (${areas.length})</h3><input class="search" id="aq" type="search" placeholder="🔎 ${L('بحث عن منطقة', 'Find an area')}"></div>
        <p class="muted" style="margin-top:0">${L(`اكتبي رسوم خاصة للمناطق البعيدة فقط. الخانة الفارغة = ${def} د.ب. يُحفظ تلقائياً.`, `Only type a fee for far areas. Empty = ${def} BD. Saves automatically.`)}</p></div>
        <div id="at">${areas.map((a) => `<div class="arow" data-id="${a.id}" data-name="${esc(a.name_ar + ' ' + a.name_en).toLowerCase()}" style="${a.active ? '' : 'opacity:.5'}">
          <span class="nm"><b>${esc(nm(a))}</b><small class="muted" dir="${LANG === 'en' ? 'rtl' : 'ltr'}" style="text-align:start">${esc(LANG === 'en' ? a.name_ar : a.name_en)}</small></span>
          <input class="fee ${a.fee != null ? 'custom' : ''}" type="number" step="0.001" min="0" inputmode="decimal" value="${a.fee == null ? '' : bhd(a.fee)}" placeholder="${def}" aria-label="${L('الرسوم', 'Fee')}">
          <button type="button" class="link" data-edit>${L('تعديل', 'Edit')}</button></div>`).join('')}</div>
        <div style="padding:14px 16px"><button class="btn sec" id="addA">+ ${L('إضافة منطقة', 'Add area')}</button></div>
      </div>`;
    $('#feeF').onsubmit = async (e) => { e.preventDefault(); await api('/settings', 'PUT', readFields(e.target)); toast(L('تم الحفظ ✓', 'Saved ✓')); delivery(); };
    $('#aq').oninput = (e) => { const q = e.target.value.trim().toLowerCase(); $$('#at .arow').forEach((r) => (r.hidden = q && !r.dataset.name.includes(q))); };
    const areaForm = (a) => {
      a = a || { name_ar: '', name_en: '', fee: null, active: 1 };
      const f = openDialog(`<h2>${a.id ? L('تعديل منطقة', 'Edit area') : L('منطقة جديدة', 'New area')}</h2>
        <div class="grid2"><label class="f">${L('الاسم بالعربي', 'Name (Arabic)')} *<input name="name_ar" value="${esc(a.name_ar)}" dir="rtl" required></label><label class="f">${L('الاسم بالإنجليزي', 'Name (English)')} *<input name="name_en" value="${esc(a.name_en)}" dir="ltr" required></label></div>
        <label class="f">${L('رسوم خاصة', 'Special fee')} (${BD()}) <small>(${L('فارغ', 'empty')} = ${def})</small><input name="fee" type="number" step="0.001" min="0" value="${a.fee == null ? '' : bhd(a.fee)}" placeholder="${def}"></label>
        <label class="toggle"><input type="checkbox" name="active" ${a.active ? 'checked' : ''}> ${L('تظهر للعملاء', 'Shown to customers')}</label>
        ${a.id ? `<button type="button" class="link danger" id="delA" style="justify-self:start">${L('حذف المنطقة', 'Delete area')}</button>` : ''}`,
      async (fd) => { await api(a.id ? '/areas/' + a.id : '/areas', a.id ? 'PUT' : 'POST', { ...Object.fromEntries(fd), active: fd.has('active') }); });
      if ($('#delA', f)) $('#delA', f).onclick = async () => { if (!(await ask(L('حذف المنطقة؟', 'Delete this area?'), L('حذف', 'Delete'), true))) return; await api('/areas/' + a.id, 'DELETE'); $('#dlg').close(); toast(L('تم الحذف', 'Deleted')); delivery(); };
    };
    $('#addA').onclick = () => areaForm();
    $$('#at .arow').forEach((row) => {
      const a = areas.find((x) => x.id === Number(row.dataset.id));
      const fee = $('.fee', row);
      fee.onchange = async () => {
        await api('/areas/' + a.id, 'PUT', { name_ar: a.name_ar, name_en: a.name_en, fee: fee.value, active: !!a.active });
        a.fee = fee.value === '' ? null : Math.round(Number(fee.value) * 1000); fee.classList.toggle('custom', fee.value !== '');
        toast(`${L('تم', 'Saved')}: ${nm(a)} ${fee.value === '' ? def : Number(fee.value).toFixed(3)} ${BD()}`);
      };
      $('[data-edit]', row).onclick = () => areaForm(a);
    });
  }

  // ---------- المظهر ----------
  const PRESETS = [
    [['غزل (الحالي)', 'Ghazl (current)'], '#d7848e', '#5e1421', '#fbeff1'], [['وردي فاتح', 'Light pink'], '#f3d3d8', '#5e1421', '#fff8f9'], [['بيج', 'Beige'], '#e9dccb', '#4a3426', '#fbf6ef'],
    [['أسود أنيق', 'Elegant black'], '#1e1b1c', '#f5e9ea', '#2c2728'], [['أخضر زيتوني', 'Olive'], '#c9cdb3', '#2f3a24', '#f6f7ef'], [['أبيض', 'White'], '#f7f4f2', '#5e1421', '#ffffff'],
  ];
  function appearance() {
    return settingsPage(() => `
      <div class="card"><h3>${L('حالة المتجر', 'Store status')}</h3><div class="fields">
        ${fld('store_open', L('المتجر يستقبل طلبات', 'The store is taking orders'), 'toggle')}
        ${pair('closed_msg', L('رسالة عند إيقاف الطلبات', 'Message when orders are off'))}
      </div></div>
      <div class="card"><h3>${L('الاسم والشعار', 'Name & logo')}</h3><div class="fields">
        <div class="grid2">${fld('store_name_ar', L('اسم المتجر (عربي)', 'Store name (Arabic)'))}${fld('store_name_en', L('اسم المتجر (English)', 'Store name (English)'))}</div>
        ${fld('logo', L('الشعار (اختياري)', 'Logo (optional)'), 'image', L('يظهر بدل الاسم — PNG بخلفية شفافة', 'Shown instead of the name — PNG with a transparent background'))}
      </div></div>
      <div class="card"><h3>${L('الألوان', 'Colours')}</h3><div class="fields">
        <div class="presets">${PRESETS.map((p, i) => `<button type="button" class="preset" data-p="${i}"><i style="background:${p[1]}"></i><i style="background:${p[2]};margin-inline-start:-12px"></i>${tr(p[0])}</button>`).join('')}</div>
        <div class="colors">${fld('color_bg', L('الخلفية', 'Background'), 'color')}${fld('color_ink', L('النصوص والأزرار', 'Text & buttons'), 'color')}${fld('color_card', L('البطاقات', 'Cards'), 'color')}</div>
        <div class="preview" id="pv"><b>${L('معاينة', 'Preview')}</b><div class="pv-card"><span>${L('عباية كريب سادة', 'Plain Crepe Abaya')}<br><b>18.000 ${BD()}</b></span><span class="pv-btn">${L('أضيفي للسلة', 'Add to bag')}</span></div></div>
      </div></div>
      <div class="card"><h3>${L('البانر في الصفحة الرئيسية', 'Home page banner')}</h3><div class="fields">
        ${fld('hero_show', L('إظهار البانر', 'Show the banner'), 'toggle')}
        ${fld('hero_image', L('صورة البانر', 'Banner photo'), 'image', L('صورة عرضية بجودة عالية', 'A wide, high-quality photo'))}
        ${pair('hero_title', L('العنوان', 'Title'))}${pair('hero_sub', L('النص تحت العنوان', 'Text under the title'))}${pair('hero_btn', L('نص الزر', 'Button text'))}
        ${pair('featured_title', L('عنوان المنتجات المميزة', 'Featured products title'))}
      </div></div>
      <div class="card"><h3>${L('شريط الإعلان والفوتر', 'Announcement bar & footer')}</h3><div class="fields">
        ${pair('announcement', L('شريط الإعلان أعلى الموقع', 'Announcement bar at the top'), 'text', L('فارغ = مخفي', 'empty = hidden'))}${pair('footer', L('نص أسفل الموقع', 'Footer text'))}
      </div></div>
      <div class="card"><h3>${L('المقاسات', 'Sizes')}</h3><div class="fields">
        ${fld('size_guide_image', L('صورة "طريقة القياس"', '“How to measure” picture'), 'image')}
        ${fld('default_sizes', L('المقاسات الافتراضية للمنتجات الجديدة', 'Default sizes for new products'), 'text', L('افصلي بفاصلة', 'separate with commas'))}
      </div></div>`, (f) => {
      const pv = () => {
        const v = readFields(f), p = $('#pv');
        p.style.background = v.color_bg; p.style.color = v.color_ink;
        $('.pv-card', p).style.background = v.color_card; $('.pv-btn', p).style.cssText = `background:${v.color_ink};color:${v.color_card}`;
      };
      f.addEventListener('colors', pv); pv();
      $$('[data-p]', f).forEach((b) => (b.onclick = () => {
        const p = PRESETS[b.dataset.p];
        ['color_bg', 'color_ink', 'color_card'].forEach((k, i) => { $(`[data-k=${k}]`, f).value = p[i + 1]; $(`[data-hex=${k}]`, f).value = p[i + 1]; });
        pv();
      }));
    });
  }

  // ---------- الصفحات والتواصل ----------
  function pages() {
    return settingsPage(() => `
      <div class="card"><h3>${L('روابط التواصل', 'Social & contact links')} <small class="muted">(${L('فارغ = مخفي', 'empty = hidden')})</small></h3><div class="fields">
        <div class="grid2">${fld('instagram', L('إنستقرام', 'Instagram'), 'text', 'https://instagram.com/…')}${fld('whatsapp', L('واتساب (للتواصل فقط)', 'WhatsApp (contact only)'), 'text', L('رقم الهاتف', 'phone number'))}</div>
        <div class="grid2">${fld('tiktok', L('تيك توك', 'TikTok'), 'text', 'https://…')}${fld('snapchat', L('سناب شات', 'Snapchat'), 'text', 'https://…')}</div>
        <div class="grid2">${fld('contact_email', L('إيميل التواصل', 'Contact email'), 'email')}${fld('contact_phone', L('هاتف التواصل', 'Contact phone'))}</div>
      </div></div>
      <div class="card"><h3>${L('صفحات المعلومات', 'Info pages')} <small class="muted">(${L('روابطها في القائمة ☰ وأسفل الموقع', 'linked in the ☰ menu and the footer')})</small></h3><div class="fields">
        ${pair('page_about', L('من نحن', 'About us'), 'textarea')}${pair('page_shipping', L('التوصيل والاستبدال', 'Shipping & exchange'), 'textarea')}${pair('page_privacy', L('الخصوصية', 'Privacy'), 'textarea')}
      </div></div>`);
  }

  // ---------- الدفع ----------
  function payments() {
    return settingsPage(() => {
      const pm = (k, icon, title, sub) => `<div class="pm"><i>${icon}</i><span><b>${title}</b><small>${sub}</small></span>${fld(k, '', 'toggle')}</div>`;
      const tapOk = ME.gateway === 'tap';
      return `
      <div class="card"><h3>${L('طرق الدفع في المتجر', 'Payment options in the store')}</h3>
        ${pm('pay_card', '💳', L('بطاقة', 'Card'), L('Visa · Mastercard — يتأكد تلقائياً (يحتاج Tap)', 'Visa · Mastercard — confirmed automatically (needs Tap)'))}
        ${pm('pay_benefit', '📱', L('تطبيق BenefitPay (بصمة / Face ID)', 'BenefitPay app (fingerprint / Face ID)'), L('يفتح التطبيق في جوال العميلة — يتأكد تلقائياً (يحتاج Tap)', 'Opens the app on her phone — confirmed automatically (needs Tap)'))}
        ${pm('pay_qr', '▦', L('BenefitPay — مسح QR', 'BenefitPay — scan QR'), L('العميلة تمسح الرمز وتدفع، وأنتِ تأكدين الاستلام', 'She scans and pays, you confirm you received it'))}
        ${pm('pay_transfer', '🏦', L('BenefitPay — تحويل على الحساب', 'BenefitPay — transfer to account'), L('العميلة تحوّل على الآيبان، وأنتِ تأكدين الاستلام', 'She transfers to your IBAN, you confirm you received it'))}
      </div>
      <div class="card"><h3>${L('رمز QR ورقم الحساب', 'QR code & account number')}</h3><div class="fields">
        ${fld('benefit_qr', L('رمز QR من تطبيق BenefitPay', 'QR code from the BenefitPay app'), 'image', L('من التطبيق: استلام الأموال ← QR، ثم صورة الشاشة', 'In the app: Receive money → QR, then take a screenshot'))}
        ${fld('transfer_iban', L('رقم الحساب IBAN', 'IBAN'), 'text', L('يظهر للعميلة مع زر نسخ', 'shown to the customer with a copy button'))}
        <div class="grid2">${fld('transfer_benefit', L('رقم BenefitPay (اختياري)', 'BenefitPay number (optional)'), 'text', L('رقم الهاتف المسجل', 'registered phone number'))}${fld('transfer_name', L('اسم صاحب الحساب (اختياري)', 'Account holder name (optional)'))}</div>
      </div></div>
      <div class="card"><h3>${L('الدفع التلقائي (Tap)', 'Automatic payments (Tap)')} ${tapOk ? `<span class="pill on">${L('متصل ✓', 'Connected ✓')}</span>` : `<span class="pill warn">${L('غير مربوط', 'Not connected')}</span>`}</h3><div class="fields">
        <p class="note">${L('Tap شركة دفع بحرينية. تربطينها مرة وحدة، وبعدها البطاقة وتطبيق BenefitPay يتأكدون تلقائياً بدون ما تسوين شي.', 'Tap is a Bahraini payment company. Connect it once and card / BenefitPay app payments are confirmed automatically.')}</p>
        ${tapOk ? '' : `<div class="note warn">${L('قبل الربط: البطاقة والتطبيق <b>وهميين للتجربة فقط</b>. إذا بتفتحين قبل ربط Tap، أطفئي "وضع التجربة" — وقتها يظهر للعملاء QR والتحويل فقط.', 'Until connected, card and app payments are <b>fake, for testing only</b>. If you open before connecting Tap, turn off “Test mode” — customers will then see QR and transfer only.')}</div>
        ${fld('test_payments', L('وضع التجربة (دفع وهمي للبطاقة والتطبيق)', 'Test mode (fake card & app payments)'), 'toggle')}`}
        ${advanced(L('🔑 مفاتيح Tap (من حسابك في Tap)', '🔑 Tap keys (from your Tap account)'), `
          ${SET.env && SET.env.tap ? `<p class="note">${L('المفتاح السري مضبوط على السيرفر (له الأولوية).', 'The secret key is set on the server (it takes priority).')}</p>` : ''}
          ${fld('tap_secret_key', 'Secret Key', 'secret', 'sk_live_…')}
          <div class="grid2">${fld('tap_public_key', 'Public Key', 'text', 'pk_live_…')}${fld('tap_merchant_id', 'Merchant ID', 'text')}</div>
          <p class="note">${L('من حساب Tap: <b>goSell ← API Credentials</b>. اطلبي منهم تفعيل البطاقات و<b>BenefitPay</b>، وسجّلي دومين الموقع <b dir="ltr">ghazlabayas.com</b> عندهم.', 'In Tap: <b>goSell → API Credentials</b>. Ask them to enable cards and <b>BenefitPay</b>, and register the domain <b>ghazlabayas.com</b>.')}</p>
          ${SET.has_tap_secret_key ? `<button type="button" class="link danger" id="rmTap" style="justify-self:start">${L('حذف المفتاح السري المحفوظ', 'Remove the saved secret key')}</button>` : ''}`, !tapOk && SET.has_tap_secret_key)}
      </div></div>
      <div class="card"><h3>${L('كيف أعرف إن العميلة دفعت؟', 'How do I know a customer paid?')}</h3>
        <ol class="how"><li>${L('<b>البطاقة وتطبيق BenefitPay:</b> تلقائي. Tap تبلغ الموقع، والطلب يصير "مدفوع" لحاله.', '<b>Card & BenefitPay app:</b> automatic. Tap tells the site and the order becomes “Paid” by itself.')}</li>
        <li>${L('<b>QR والتحويل:</b> الفلوس تنزل في حسابك مباشرة. تشوفين المبلغ ← تفتحين الطلب ← "وصلني المبلغ". صفحة العميلة تتحدث تلقائياً.', '<b>QR & transfer:</b> the money goes straight to your account. When you see it → open the order → “I received”. Her page updates by itself.')}</li></ol></div>`;
    }, (f) => {
      f.validate = (b) => {
        if (!['pay_card', 'pay_benefit', 'pay_qr', 'pay_transfer'].some((k) => b[k] === '1')) { toast(L('فعّلي طريقة دفع واحدة على الأقل', 'Turn on at least one payment option'), true); return false; }
        if (b.pay_qr === '1' && !b.benefit_qr) { toast(L('ارفعي صورة رمز QR أو أطفئي خيار QR', 'Upload the QR picture or turn off QR'), true); return false; }
        if (b.pay_transfer === '1' && !b.transfer_iban && !b.transfer_benefit) { toast(L('اكتبي رقم الحساب أو أطفئي خيار التحويل', 'Enter the IBAN or turn off transfer'), true); return false; }
        return true;
      };
      if ($('#rmTap')) $('#rmTap').onclick = async () => { if (!(await ask(L('حذف المفتاح السري؟ البطاقة والتطبيق يرجعون للوضع التجريبي.', 'Remove the secret key? Card and app go back to test mode.'), L('حذف', 'Remove'), true))) return; await api('/settings/tap_secret_key', 'DELETE'); toast(L('تم الحذف', 'Removed')); start(); };
    });
  }

  // ---------- رموز التحقق: الإيميل ----------
  function messages() {
    return settingsPage(() => `
      <div class="card"><p class="note" style="margin:0">${L('لما العميلة تسجل أو تدخل، يوصلها <b>رمز من 6 أرقام</b> على <b>إيميلها</b>. هنا تربطين إيميل المتجر — مرة وحدة بس.', 'When a customer signs up or logs in she gets a <b>6-digit code</b> by <b>email</b>. Connect the store’s Gmail here — once.')}</p></div>
      <div class="card"><h3>✉️ ${L('الإيميل (Gmail)', 'Email (Gmail)')} ${ME.mail ? `<span class="pill on">${L('يعمل ✓', 'Working ✓')}</span>` : `<span class="pill off">${L('غير مربوط', 'Not connected')}</span>`}</h3>
        <ol class="how"><li>${L('في حساب Google: فعّلي <b>التحقق بخطوتين</b>.', 'In your Google account, turn on <b>2-Step Verification</b>.')}</li>
          <li>${L('افتحي <b dir="ltr">myaccount.google.com/apppasswords</b> وأنشئي كلمة مرور تطبيق (16 حرف).', 'Open <b>myaccount.google.com/apppasswords</b> and create an app password (16 letters).')}</li>
          <li>${L('اكتبي إيميلك وكلمة مرور التطبيق هنا، واحفظي، وجربي.', 'Type your Gmail and that app password here, save, then send a test.')}</li></ol>
        <div class="fields">
          ${SET.env && SET.env.smtp ? `<p class="note">${L('الإيميل مضبوط على السيرفر (له الأولوية).', 'Email is set on the server (it takes priority).')}</p>` : ''}
          <div class="grid2">${fld('smtp_user', L('إيميل Gmail', 'Gmail address'), 'email')}${fld('smtp_pass', L('كلمة مرور التطبيق', 'App password'), 'secret')}</div>
          ${advanced(L('إعدادات متقدمة (لغير Gmail)', 'Advanced (non-Gmail)'), `<div class="grid2">${fld('smtp_host', L('خادم SMTP', 'SMTP server'), 'text', 'smtp.gmail.com')}${fld('smtp_port', L('المنفذ', 'Port'), 'number', '465')}</div>
            ${fld('mail_from', L('إيميل المُرسل', 'From address'), 'text', L('اختياري', 'optional'))}`)}
          <div style="display:flex;gap:8px;flex-wrap:wrap"><input id="testTo" placeholder="${esc(ME.email || '')}" dir="ltr" style="max-width:260px"><button type="button" class="btn sec" id="testMail">${L('إرسال إيميل تجربة', 'Send a test email')}</button></div>
        </div></div>
      <p class="muted">${L('قبل الربط: الرموز ما توصل للعملاء (تنكتب في سجل السيرفر فقط).', 'Until connected, codes don’t reach customers (they only appear in the server log).')}</p>`, () => {
      $('#testMail').onclick = async () => { const b = $('#testMail'); b.disabled = true; try { await api('/test-email', 'POST', { to: $('#testTo').value }); toast(L('تم الإرسال ✓ — شيكي البريد', 'Sent ✓ — check your inbox')); } catch {} b.disabled = false; };
    });
  }

  start();
})();

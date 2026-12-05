const express = require('express');
const compression = require('compression');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const { db, getSettings, defaults } = require('./db');
const payment = require('./payment');
const mailer = require('./mailer');

const app = express();
app.use(compression());
// عدد البروكسيات أمام السيرفر (Render / Railway = 1). لا نثق بأي عنوان IP يرسله المتصفح غير ذلك
app.set('trust proxy', Number(process.env.TRUST_PROXY ?? 1));
app.disable('x-powered-by');

const PORT = process.env.PORT || 3000;
const PROD = process.env.NODE_ENV === 'production';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads');
const RECEIPT_DIR = path.join(DATA_DIR, 'receipts'); // إيصالات التحويل — خاصة
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(RECEIPT_DIR, { recursive: true });

// www.ghazlabayas.com ← يحوّل للدومين الرئيسي (PUBLIC_URL)
const CANON = (() => { try { return new URL(process.env.PUBLIC_URL || '').host; } catch { return ''; } })();
app.use((req, res, next) => (CANON && req.hostname === 'www.' + CANON ? res.redirect(301, `https://${CANON}${req.originalUrl}`) : next()));

// ---------- الحماية: ترويسات أمان ----------
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(self "https://sdk.tap.company")',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self' https://tap-sdks.b-cdn.net https://cdn.tap.company https://code.jquery.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https:",
      "frame-src https:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "object-src 'none'",
    ].join('; '),
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// ---------- الحماية: منع الطلبات من مواقع ثانية (CSRF) ----------
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || req.path === '/pay/webhook') return next();
  const origin = req.get('origin');
  if (origin) {
    let host = '';
    try { host = new URL(origin).host; } catch {}
    if (host !== req.get('host')) return res.status(403).json({ error: 'bad_origin' });
  }
  next();
});

// حجم الطلبات: كبير فقط لرفع الصور
const bigBody = express.json({ limit: '12mb' });
const smallBody = express.json({ limit: '100kb' });
app.use((req, res, next) => (/^\/api\/(admin\/upload|orders\/[^/]+\/sent)$/.test(req.path) ? bigBody : smallBody)(req, res, next));

// ---------- أدوات مساعدة ----------
const parseJSON = (s, d) => { try { return JSON.parse(s); } catch { return d; } };
const baseUrl = (req) => process.env.PUBLIC_URL?.replace(/\/$/, '') || `${req.protocol}://${req.get('host')}`;
const today = () => new Date().toISOString().slice(0, 10);
const str = (v, max = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');
const fils = (bhd) => Math.max(0, Math.round(Number(bhd) * 1000) || 0);
const latinDigits = (s) => String(s ?? '').replace(/[٠-٩]/g, (d) => d.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (d) => d.charCodeAt(0) - 0x6f0).replace(/[٫,]/g, '.');
const normPhone = (p) => latinDigits(str(p, 20)).replace(/[\s()-]/g, '').replace(/^(\+|00)?973/, '');
const validPhone = (p) => /^[1-9]\d{7}$/.test(p);
const normEmail = (e) => str(e, 120).toLowerCase();
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 120;
const randHex = (n) => crypto.randomBytes(n).toString('hex');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const maskEmail = (e) => { const [u, d] = e.split('@'); return (u.length <= 2 ? u[0] + '*' : u.slice(0, 2) + '***' + u.slice(-1)) + '@' + d; };
const eqSafe = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

function httpErr(status, code, extra) { const e = new Error(code); e.status = status; e.code = code; e.extra = extra; return e; }
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function productRow(p) {
  return { ...p, sizes: parseJSON(p.sizes, []), images: parseJSON(p.images, []), active: !!p.active, featured: !!p.featured, allow_custom: !!p.allow_custom };
}
const unitPrice = (p) => (p.sale_price != null && p.sale_price > 0 && p.sale_price < p.price ? p.sale_price : p.price);

// صور مرفوعة: نتحقق من نوع الملف الحقيقي (وليس الامتداد فقط)
function decodeImage(dataUrl, maxBytes = 8 * 1024 * 1024) {
  const m = /^data:image\/(png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw httpErr(400, 'invalid_image');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > maxBytes) throw httpErr(400, 'image_too_large');
  const isPng = buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isWebp = buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP';
  const ext = isPng ? 'png' : isJpg ? 'jpg' : isWebp ? 'webp' : null;
  if (!ext) throw httpErr(400, 'invalid_image');
  return { buf, ext };
}

// المقاسات (بالإنش)
const MEASURE_KEYS = ['length', 'shoulder', 'sleeve', 'arm', 'sleeve_width', 'bust', 'waist', 'hip'];
function parseMeasurements(m, required = true) {
  const out = {};
  for (const k of MEASURE_KEYS) {
    const raw = latinDigits(m?.[k]).trim();
    if (!raw) { if (required) throw httpErr(400, 'measurements_invalid', { field: k }); continue; }
    const v = Number(raw);
    if (!Number.isFinite(v) || v <= 0 || v >= 200) throw httpErr(400, 'measurements_invalid', { field: k });
    out[k] = Math.round(v * 10) / 10;
  }
  return out;
}

// ---------- حد المحاولات (ضد التخمين) ----------
const hits = new Map();
function limit(key, max, windowMs) {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now - h.t > windowMs) { hits.set(key, { n: 1, t: now }); return; }
  if (++h.n > max) throw httpErr(429, 'too_many_attempts');
}
// Cloudflare (globalThis.__CF) shuts the server down when idle, so there the memory is cleared by itself
if (!globalThis.__CF) setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (now - h.t > 3600e3) hits.delete(k); }, 600e3).unref();

// ---------- كلمات المرور (scrypt) ----------
// PW_COST: قوة التشفير (الافتراضي 16384). على Cloudflare أقل لأن وقت المعالجة لكل طلب محدود. تنحفظ مع كلمة المرور.
const PW_COST = [1024, 2048, 4096, 8192, 16384, 32768].includes(Number(process.env.PW_COST)) ? Number(process.env.PW_COST) : 16384;
function hashPassword(pw) {
  const salt = randHex(16), h = crypto.scryptSync(pw, salt, 64, { N: PW_COST }).toString('hex');
  return (PW_COST === 16384 ? '' : PW_COST + '$') + salt + ':' + h;
}
function checkPassword(pw, stored) {
  const m = /^(?:(\d+)\$)?([0-9a-f]+):([0-9a-f]+)$/.exec(String(stored || ''));
  if (!m) { crypto.scryptSync(String(pw), 'x', 64, { N: PW_COST }); return false; }
  const N = Number(m[1] || 16384);
  if (![1024, 2048, 4096, 8192, 16384, 32768].includes(N)) return false;
  const a = crypto.scryptSync(String(pw), m[2], 64, { N }), b = Buffer.from(m[3], 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function validPassword(pw) {
  if (typeof pw !== 'string' || pw.length < 8 || pw.length > 100) throw httpErr(400, 'password_weak');
  if (!/[A-Za-z؀-ۿ]/.test(pw) || !/\d/.test(latinDigits(pw))) throw httpErr(400, 'password_weak');
}

// ---------- الجلسات (مفتاح عشوائي في كوكي + بصمته في قاعدة البيانات) ----------
const COOKIE = { cust: 'gz_s' };
const TTL = { cust: 30 * 864e5 };
function getCookie(req, name) {
  const m = (req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}
function setCookie(req, res, kind, value, maxAgeMs) {
  res.append('Set-Cookie', `${COOKIE[kind]}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.floor(maxAgeMs / 1000)}${req.secure || PROD ? '; Secure' : ''}`);
}
function startSession(req, res, kind, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (id, kind, user_id, created_at, expires_at, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(sha(token), kind, userId, now, now + TTL[kind], str(req.ip, 60), str(req.get('user-agent'), 200));
  setCookie(req, res, kind, token, TTL[kind]);
}
function sessionOf(req, kind) {
  const t = getCookie(req, COOKIE[kind]);
  if (!t || t.length > 100) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE id = ? AND kind = ?').get(sha(t), kind);
  if (!s || s.expires_at < Date.now()) return null;
  return s;
}
function endSession(req, res, kind) {
  const t = getCookie(req, COOKIE[kind]);
  if (t) db.prepare('DELETE FROM sessions WHERE id = ?').run(sha(t));
  setCookie(req, res, kind, '', 0);
}
function cleanupExpired() {
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(Date.now());
  db.prepare('DELETE FROM otps WHERE expires_at < ?').run(Date.now() - 3600e3);
}
cleanupExpired();
if (!globalThis.__CF) setInterval(cleanupExpired, 3600e3).unref();

// ---------- رموز التحقق بالإيميل ----------
const OTP_TTL = 10 * 60e3, OTP_RESEND = 60e3;
async function deliverCode(dest, code, purpose) {
  try { await mailer.sendCode(dest, code, purpose); } catch (e) {
    console.error('[email] send failed', e.message);
    // صاحبة المتجر تشوف السبب التقني (عشان تصلح الإعدادات) — العملاء لا
    throw httpErr(502, 'email_failed', ADMIN_EMAILS.includes(dest) ? { detail: str(e.message, 200) } : undefined);
  }
}
async function createOtp(purpose, dest, payload, channel = 'email') {
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  const id = crypto.randomBytes(18).toString('base64url');
  const now = Date.now();
  db.prepare('INSERT INTO otps (id, purpose, email, channel, code_hash, payload, resend_at, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, purpose, dest, channel, sha(id + code), JSON.stringify(payload || {}), now + OTP_RESEND, now + OTP_TTL, now);
  try { await deliverCode(dest, code, purpose); } catch (e) { db.prepare('DELETE FROM otps WHERE id = ?').run(id); throw e; }
  return { ticket: id, to: maskEmail(dest), channel };
}
// يتحقق من الرمز ويرجع بيانات الطلب (ويحذف الرمز بعد النجاح)
function useOtp(ticket, code, purposes) {
  const o = db.prepare('SELECT * FROM otps WHERE id = ?').get(str(ticket, 60));
  if (!o || !purposes.includes(o.purpose) || o.expires_at < Date.now()) throw httpErr(400, 'code_expired');
  if (o.attempts >= 5) { db.prepare('DELETE FROM otps WHERE id = ?').run(o.id); throw httpErr(400, 'code_expired'); }
  const c = latinDigits(str(code, 10)).replace(/\D/g, '');
  if (!eqSafe(sha(o.id + c), o.code_hash)) {
    db.prepare('UPDATE otps SET attempts = attempts + 1 WHERE id = ?').run(o.id);
    throw httpErr(400, 'code_wrong', { left: Math.max(0, 4 - o.attempts) });
  }
  db.prepare('DELETE FROM otps WHERE id = ?').run(o.id);
  return { ...o, payload: parseJSON(o.payload, {}) };
}
async function resendOtp(ticket, purposes) {
  const o = db.prepare('SELECT * FROM otps WHERE id = ?').get(str(ticket, 60));
  if (!o || !purposes.includes(o.purpose) || o.expires_at < Date.now()) throw httpErr(400, 'code_expired');
  if (o.resend_at > Date.now()) throw httpErr(429, 'resend_wait', { wait: Math.ceil((o.resend_at - Date.now()) / 1000) });
  if (o.sends >= 5) throw httpErr(429, 'too_many_attempts');
  const code = String(crypto.randomInt(0, 1e6)).padStart(6, '0');
  const now = Date.now();
  db.prepare('UPDATE otps SET code_hash = ?, attempts = 0, sends = sends + 1, resend_at = ?, expires_at = ? WHERE id = ?')
    .run(sha(o.id + code), now + OTP_RESEND, now + OTP_TTL, o.id);
  await deliverCode(o.email, code, o.purpose);
  return { ok: true };
}

// ---------- السلة والخصم والتوصيل (كل الحسابات في السيرفر) ----------
function priceCart(items) {
  if (!Array.isArray(items) || items.length === 0) throw httpErr(400, 'empty_cart');
  if (items.length > 50) throw httpErr(400, 'too_many_items');
  const getP = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1');
  const lines = [];
  let subtotal = 0;
  for (const it of items) {
    const p = getP.get(Number(it?.productId) || 0);
    if (!p) throw httpErr(400, 'product_unavailable');
    const sizes = parseJSON(p.sizes, []);
    const size = str(it.size, 20);
    let measurements = null;
    if (size === 'custom') {
      if (!p.allow_custom) throw httpErr(400, 'invalid_size');
      measurements = parseMeasurements(it.measurements);
    } else if (sizes.length && !sizes.includes(size)) throw httpErr(400, 'invalid_size');
    const qty = Math.max(1, Math.min(20, parseInt(it.qty, 10) || 1));
    const price = unitPrice(p);
    subtotal += price * qty;
    lines.push({ productId: p.id, name_ar: p.name_ar, name_en: p.name_en, size, measurements, qty, price, note: str(it.note, 300), image: parseJSON(p.images, [])[0] || null });
  }
  return { lines, subtotal };
}

function applyDiscount(code, subtotal) {
  if (!code) return { amount: 0, code: null };
  const d = db.prepare('SELECT * FROM discounts WHERE code = ? COLLATE NOCASE').get(str(code, 40));
  if (!d || !d.active) throw httpErr(400, 'discount_invalid');
  if (d.expires_at && d.expires_at < today()) throw httpErr(400, 'discount_expired');
  if (d.max_uses != null && d.used >= d.max_uses) throw httpErr(400, 'discount_used_up');
  if (subtotal < (d.min_total || 0)) throw httpErr(400, 'discount_min_total', { min: d.min_total });
  const amount = d.type === 'percent' ? Math.round((subtotal * Math.min(d.value, 100)) / 100) : d.value;
  return { amount: Math.min(amount, subtotal), code: d.code, type: d.type, value: d.value };
}

const getArea = (id) => db.prepare('SELECT * FROM areas WHERE id = ? AND active = 1').get(Number(id) || 0);
function deliveryFee(area, afterDiscount) {
  const s = getSettings();
  const freeOver = parseInt(s.free_delivery_over, 10) || 0;
  if (freeOver > 0 && afterDiscount >= freeOver) return 0;
  if (area && area.fee != null) return area.fee;
  return parseInt(s.delivery_default_fee, 10) || 0;
}

// طرق الدفع المتاحة حسب الإعدادات
//  card / benefit: عبر Tap وتتأكد تلقائياً. قبل ربط Tap تعمل كدفع تجريبي فقط إذا "وضع التجربة" مفعّل.
//  qr / transfer: يدوي — العميلة تدفع من تطبيق BenefitPay وأنتِ تأكدين الاستلام.
const MANUAL = ['qr', 'transfer'];
const isManual = (m) => MANUAL.includes(m);
function paymentMethods() {
  const s = getSettings();
  const gw = payment.mode() === 'tap' ? !!payment.keys().publicKey : s.test_payments !== '0';
  const m = [];
  if (gw && s.pay_card !== '0') m.push('card');
  if (gw && s.pay_benefit !== '0') m.push('benefit');
  if (s.pay_qr !== '0' && s.benefit_qr) m.push('qr');
  if (s.pay_transfer !== '0' && (s.transfer_benefit || s.transfer_iban)) m.push('transfer');
  return m;
}
const paymentIsTest = () => payment.mode() === 'mock' && getSettings().test_payments !== '0';

function newRef() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (const b of crypto.randomBytes(8)) s += alphabet[b % alphabet.length];
  return 'GZ-' + s;
}

// ---------- حالة الدفع ----------
const getOrder = (ref) => db.prepare('SELECT * FROM orders WHERE ref = ?').get(ref);
function markReceived(id, paymentId, gatewayStatus) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!o || o.payment_state === 'received') return;
  db.prepare(`UPDATE orders SET payment_state = 'received', paid_at = datetime('now'), payment_id = COALESCE(?, payment_id), gateway_status = COALESCE(?, gateway_status) WHERE id = ?`)
    .run(paymentId || null, gatewayStatus || null, id);
  if (o.discount_code && !o.discount_counted) {
    db.prepare('UPDATE discounts SET used = used + 1 WHERE code = ? COLLATE NOCASE').run(o.discount_code);
    db.prepare('UPDATE orders SET discount_counted = 1 WHERE id = ?').run(id);
  }
  notifyCustomer(o);
  notifyAdmin(o, 'received');
}

// ---------- إيميلات الطلبات (تعمل فقط إذا البريد مضبوط) ----------
const bhdTxt = (f) => (f / 1000).toFixed(3) + ' BHD';
function notifyCustomer(o) {
  if (!o.email || !mailer.configured()) return;
  const s = getSettings();
  const items = parseJSON(o.items, []).map((i) => `• ${i.name_ar} / ${i.name_en} × ${i.qty}`).join('\n');
  const text = `تم استلام طلبك ✓ شكراً لك!\nYour order is confirmed ✓ Thank you!\n\n${o.ref}\n${items}\n\nالإجمالي / Total: ${bhdTxt(o.total)}\n\n${s.store_name_ar} · ${s.store_name_en}`;
  mailer.send(o.email, `${s.store_name_en} — Order ${o.ref} ✓`, text).catch((e) => console.error('[mail] customer', e.message));
}
function notifyAdmin(o, kind) {
  if (!ADMIN_EMAILS.length || !mailer.configured()) return;
  const subj = kind === 'sent' ? `💰 أكدي استلام المبلغ — ${o.ref}` : `🛍️ طلب جديد مدفوع — ${o.ref}`;
  const text = `${kind === 'sent' ? 'العميلة تقول إنها حوّلت المبلغ. افتحي لوحة التحكم ← الطلبات وأكدي الاستلام.' : 'وصل طلب جديد مدفوع.'}\n\n${o.ref} · ${o.customer_name} · +973 ${o.phone || ''}\n${bhdTxt(o.total)}`;
  mailer.send(ADMIN_EMAILS.join(', '), subj, text).catch((e) => console.error('[mail] admin', e.message));
}
function setPaymentState(id, state, gatewayStatus) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(id);
  if (!o) return;
  if (state === 'received') return markReceived(id, null, gatewayStatus);
  db.prepare(`UPDATE orders SET payment_state = ?, gateway_status = COALESCE(?, gateway_status), sent_at = CASE WHEN ? = 'sent' THEN COALESCE(sent_at, datetime('now')) ELSE sent_at END WHERE id = ?`)
    .run(state, gatewayStatus || null, state, id);
  if (o.discount_counted) {
    db.prepare('UPDATE discounts SET used = MAX(used - 1, 0) WHERE code = ? COLLATE NOCASE').run(o.discount_code);
    db.prepare('UPDATE orders SET discount_counted = 0 WHERE id = ?').run(id);
  }
}
// تطبيق نتيجة بوابة الدفع على الطلب (بعد جلبها من Tap مباشرة)
function applyCharge(order, ch) {
  if (!order || ch.orderRef !== order.ref) return;
  db.prepare('UPDATE orders SET checked_at = ?, gateway_status = ?, card_info = COALESCE(?, card_info) WHERE id = ?')
    .run(Date.now(), ch.status, ch.card ? JSON.stringify(ch.card) : null, order.id);
  if (order.payment_state === 'received') return;
  if (ch.state === 'received') {
    if (ch.currency === 'BHD' && ch.amountFils === order.total) markReceived(order.id, ch.id, ch.status);
    else { console.error('[payment] amount mismatch', order.ref, ch); db.prepare(`UPDATE orders SET gateway_status = 'AMOUNT_MISMATCH' WHERE id = ?`).run(order.id); }
  } else if (ch.state === 'rejected' && order.payment_state === 'awaiting') {
    setPaymentState(order.id, 'rejected', ch.status);
  }
}
async function refreshFromGateway(order) {
  if (payment.mode() !== 'tap' || !order.payment_id || isManual(order.payment_method)) return order;
  if (order.payment_state !== 'awaiting' || Date.now() - (order.checked_at || 0) < 8000) return order;
  try { applyCharge(order, await payment.fetchCharge(order.payment_id)); } catch (e) { console.error('[payment] refresh failed', e.message); }
  return getOrder(order.ref);
}

// ======================================================================
//                              حساب العميلة
// ======================================================================
const currentCustomer = (req) => {
  const s = sessionOf(req, 'cust');
  if (!s) return null;
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(s.user_id);
  return c && !c.disabled ? c : null;
};
const needCustomer = (req) => { const c = currentCustomer(req); if (!c) throw httpErr(401, 'login_required'); return c; };
// لوحة التحكم: فقط للحساب المسجل بهذا الإيميل (ممكن أكثر من إيميل مفصولة بفاصلة)
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').split(',').map(normEmail).filter(validEmail);
const isAdmin = (c) => !!c?.email && ADMIN_EMAILS.includes(c.email);
const publicCustomer = (c) => ({
  id: c.id, name: c.name, email: c.email || '', phone: c.phone || '', phone_verified: !!c.phone_verified, is_admin: isAdmin(c),
  area_id: c.area_id || null, area: c.area || '', block: c.block || '', road: c.road || '',
  building: c.building || '', flat: c.flat || '', address_note: c.address_note || '', pref_size: c.pref_size || '', measurements: parseJSON(c.measurements, {}),
  wishlist: parseJSON(c.wishlist, []).filter(Number.isInteger),
});
const authLimit = (req, key, max = 10) => { limit('ip:' + req.ip, 60, 15 * 60e3); if (key) limit(key, max, 15 * 60e3); };
// العميلة تكتب إيميلها أو رقم هاتفها
// الدخول والتسجيل بالإيميل فقط (رقم الهاتف يُطلب عند الطلب للتوصيل)
function readEmail(b) {
  const email = normEmail(str(b?.email, 120));
  if (!validEmail(email)) throw httpErr(400, 'email_invalid');
  return email;
}
// في الموقع الحقيقي ما نرسل رموز إذا الخدمة غير مضبوطة (إلا لإيميل صاحبة المتجر: يظهر الرمز في سجل السيرفر)
function channelReady(channel, dest) {
  if (!PROD) return;
  if (channel === 'email' && !mailer.configured() && !ADMIN_EMAILS.includes(dest)) throw httpErr(503, 'email_unavailable');
}
const authOptions = () => ({ email: !PROD || mailer.configured() });

// إنشاء حساب: الاسم + الإيميل + كلمة المرور ← رمز بالإيميل
app.post('/api/auth/register', wrap(async (req, res) => {
  const b = req.body || {};
  const name = str(b.name, 100);
  const email = readEmail(b);
  authLimit(req, 'reg:' + email, 5);
  if (name.length < 2) throw httpErr(400, 'name_required');
  validPassword(b.password);
  if (db.prepare('SELECT 1 FROM customers WHERE email = ?').get(email)) throw httpErr(409, 'email_taken');
  channelReady('email', email);
  res.json(await createOtp('register', email, { name, email, pass_hash: hashPassword(b.password) }, 'email'));
}));

// تسجيل الدخول: الإيميل + كلمة المرور ← رمز بالإيميل
app.post('/api/auth/login', wrap(async (req, res) => {
  const email = readEmail(req.body);
  authLimit(req, 'login:' + email);
  const c = db.prepare('SELECT * FROM customers WHERE email = ?').get(email);
  const ok = checkPassword(String(req.body?.password || ''), c?.pass_hash);
  if (!c || !ok || c.disabled) throw httpErr(401, 'wrong_login');
  channelReady('email', email);
  res.json(await createOtp('login', email, { customer_id: c.id }, 'email'));
}));

// نسيت كلمة المرور ← رمز (نفس الرد دائماً حتى لا نكشف الحسابات المسجلة)
app.post('/api/auth/forgot', wrap(async (req, res) => {
  const email = readEmail(req.body);
  authLimit(req, 'forgot:' + email, 5);
  const c = db.prepare('SELECT * FROM customers WHERE email = ? AND disabled = 0').get(email);
  if (!c) return res.json({ ticket: crypto.randomBytes(18).toString('base64url'), to: maskEmail(email), channel: 'email' });
  channelReady('email', email);
  res.json(await createOtp('reset', email, { customer_id: c.id }, 'email'));
}));

// إدخال الرمز
app.post('/api/auth/verify', wrap(async (req, res) => {
  authLimit(req);
  const pending = db.prepare('SELECT purpose FROM otps WHERE id = ?').get(str(req.body?.ticket, 60));
  if (pending?.purpose === 'reset') validPassword(req.body?.password); // نتحقق من كلمة المرور الجديدة قبل استهلاك الرمز
  const o = useOtp(req.body?.ticket, req.body?.code, ['register', 'login', 'reset']);
  let customerId;
  if (o.purpose === 'register') {
    const p = o.payload;
    if (db.prepare('SELECT 1 FROM customers WHERE email = ?').get(p.email)) throw httpErr(409, 'email_taken');
    customerId = Number(db.prepare('INSERT INTO customers (name, email, pass_hash) VALUES (?, ?, ?)').run(p.name, p.email, p.pass_hash).lastInsertRowid);
  } else if (o.purpose === 'login') {
    customerId = o.payload.customer_id;
  } else {
    customerId = o.payload.customer_id;
    db.prepare('UPDATE customers SET pass_hash = ? WHERE id = ?').run(hashPassword(req.body.password), customerId);
    db.prepare(`DELETE FROM sessions WHERE kind = 'cust' AND user_id = ?`).run(customerId); // خروج من كل الأجهزة
  }
  const c = db.prepare('SELECT * FROM customers WHERE id = ?').get(customerId);
  if (!c || c.disabled) throw httpErr(401, 'wrong_login');
  startSession(req, res, 'cust', c.id);
  res.json({ ok: true, is_admin: isAdmin(c) });
}));
app.post('/api/auth/resend', wrap(async (req, res) => { authLimit(req); res.json(await resendOtp(req.body?.ticket, ['register', 'login', 'reset'])); }));
app.post('/api/auth/logout', (req, res) => { endSession(req, res, 'cust'); res.json({ ok: true }); });

// بيانات الحساب
app.get('/api/account', (req, res) => {
  const c = currentCustomer(req);
  if (!c) return res.status(401).json({ error: 'login_required' });
  const orders = db.prepare(`SELECT ref, token, payment_method, payment_state, status, total, items, created_at, paid_at, receipt FROM orders WHERE customer_id = ? AND payment_state != 'rejected' ORDER BY id DESC LIMIT 200`).all(c.id)
    .map(({ receipt, ...o }) => ({ ...o, has_receipt: !!receipt, items: parseJSON(o.items, []).map((i) => ({ name_ar: i.name_ar, name_en: i.name_en, qty: i.qty, image: i.image })) }));
  res.json({ customer: publicCustomer(c), orders });
});
app.put('/api/account/info', (req, res) => {
  const c = needCustomer(req);
  const name = str(req.body?.name, 100), phone = normPhone(req.body?.phone);
  if (name.length < 2) throw httpErr(400, 'name_required');
  if (!validPhone(phone)) throw httpErr(400, 'phone_invalid');
  if (phone !== c.phone && db.prepare('SELECT 1 FROM customers WHERE phone = ? AND id != ?').get(phone, c.id)) throw httpErr(409, 'phone_taken');
  // الإيميل ما يتغير (هو اللي تأكدنا منه). تغيير الرقم يلغي تأكيده
  db.prepare('UPDATE customers SET name = ?, phone = ?, phone_verified = CASE WHEN phone = ? THEN phone_verified ELSE 0 END WHERE id = ?').run(name, phone, phone, c.id);
  res.json({ ok: true });
});
function readAddress(b) {
  const area = getArea(b?.area_id);
  const a = { area_id: area ? area.id : null, area: area ? area.name_ar : '', block: latinDigits(str(b?.block, 10)), road: latinDigits(str(b?.road, 10)), building: latinDigits(str(b?.building, 20)), flat: latinDigits(str(b?.flat, 20)), address_note: str(b?.address_note, 300) };
  return a;
}
app.put('/api/account/address', (req, res) => {
  const c = needCustomer(req);
  const a = readAddress(req.body);
  if (!a.area_id || !a.block || !a.road || !a.building) throw httpErr(400, 'address_required');
  db.prepare('UPDATE customers SET area_id=?, area=?, block=?, road=?, building=?, flat=?, address_note=? WHERE id=?').run(a.area_id, a.area, a.block, a.road, a.building, a.flat, a.address_note, c.id);
  res.json({ ok: true });
});
// المفضلة: القائمة كاملة (أرقام منتجات موجودة فقط)
app.put('/api/account/wishlist', (req, res) => {
  const c = needCustomer(req);
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
  const exist = new Set(db.prepare('SELECT id FROM products').all().map((r) => r.id));
  const list = ids.filter((id) => exist.has(id));
  db.prepare('UPDATE customers SET wishlist = ? WHERE id = ?').run(JSON.stringify(list), c.id);
  res.json({ ok: true, wishlist: list });
});
app.put('/api/account/sizes', (req, res) => {
  const c = needCustomer(req);
  const meas = parseMeasurements(req.body?.measurements || {}, false);
  db.prepare('UPDATE customers SET pref_size = ?, measurements = ? WHERE id = ?').run(latinDigits(str(req.body?.pref_size, 20)), JSON.stringify(meas), c.id);
  res.json({ ok: true });
});
app.put('/api/account/password', (req, res) => {
  const c = needCustomer(req);
  limit('pw:' + c.id, 5, 15 * 60e3);
  if (!checkPassword(String(req.body?.current || ''), c.pass_hash)) throw httpErr(400, 'wrong_password');
  validPassword(req.body?.password);
  db.prepare('UPDATE customers SET pass_hash = ? WHERE id = ?').run(hashPassword(req.body.password), c.id);
  // خروج من كل الأجهزة الثانية
  const mine = sha(getCookie(req, COOKIE.cust) || '');
  db.prepare(`DELETE FROM sessions WHERE kind = 'cust' AND user_id = ? AND id != ?`).run(c.id, mine);
  res.json({ ok: true });
});
// صورة إيصال التحويل التي رفعتها العميلة (لها فقط)
app.get('/api/account/receipt-file/:ref', (req, res) => {
  const c = needCustomer(req);
  const o = getOrder(str(req.params.ref, 20));
  if (!o || o.customer_id !== c.id || !o.receipt) return res.status(404).end();
  res.set('Cache-Control', 'private, no-store');
  res.sendFile(path.join(RECEIPT_DIR, path.basename(o.receipt)));
});

// ======================================================================
//                              واجهة المتجر
// ======================================================================
const PUBLIC_SETTINGS = ['store_name_ar', 'store_name_en', 'logo', 'color_bg', 'color_ink', 'color_card', 'announcement_ar', 'announcement_en',
  'hero_show', 'hero_image', 'hero_title_ar', 'hero_title_en', 'hero_sub_ar', 'hero_sub_en', 'hero_btn_ar', 'hero_btn_en', 'featured_title_ar', 'featured_title_en',
  'footer_ar', 'footer_en', 'size_guide_image', 'store_open', 'closed_msg_ar', 'closed_msg_en', 'page_about_ar', 'page_about_en', 'page_shipping_ar',
  'page_shipping_en', 'page_privacy_ar', 'page_privacy_en', 'instagram', 'whatsapp', 'tiktok', 'snapchat', 'contact_email', 'contact_phone'];
app.get('/api/catalog', (req, res) => {
  const s = getSettings();
  const pub = Object.fromEntries(PUBLIC_SETTINGS.map((k) => [k, s[k]]));
  res.set('Cache-Control', 'no-store');
  res.json({
    categories: db.prepare('SELECT id, slug, name_ar, name_en FROM categories WHERE active = 1 ORDER BY sort, id').all(),
    products: db.prepare('SELECT * FROM products WHERE active = 1 ORDER BY featured DESC, sort, id DESC').all().map(productRow),
    areas: db.prepare('SELECT id, name_ar, name_en, fee FROM areas WHERE active = 1').all(),
    settings: { ...pub, delivery_default_fee: parseInt(s.delivery_default_fee, 10) || 0, free_delivery_over: parseInt(s.free_delivery_over, 10) || 0 },
    payment: { methods: paymentMethods(), test: paymentIsTest(), card: payment.clientConfig() },
    auth: authOptions(),
  });
});

app.post('/api/cart/quote', (req, res) => {
  const { lines, subtotal } = priceCart(req.body?.items);
  const disc = applyDiscount(req.body?.discountCode, subtotal);
  const area = getArea(req.body?.areaId);
  const fee = deliveryFee(area, subtotal - disc.amount);
  res.json({ lines, subtotal, discount: disc, delivery_fee: fee, area_known: !!area, total: subtotal - disc.amount + fee });
});

// إنشاء الطلب — لازم تكون العميلة مسجلة دخول
app.post('/api/orders', wrap(async (req, res) => {
  const cust = needCustomer(req);
  limit('order:' + cust.id, 20, 15 * 60e3);
  const s = getSettings();
  if (s.store_open === '0') throw httpErr(400, 'store_closed');
  const b = req.body || {};
  const a = readAddress(b.address);
  if (!a.area_id || !a.block || !a.road || !a.building) throw httpErr(400, 'address_required');
  // رقم الهاتف إلزامي في كل طلب (للتوصيل والتواصل)
  const phone = normPhone(b.phone || cust.phone);
  if (!validPhone(phone)) throw httpErr(400, 'phone_required');
  const method = str(b.paymentMethod, 20);
  if (!paymentMethods().includes(method)) throw httpErr(400, 'payment_method_invalid');
  const cardToken = str(b.cardToken, 100);
  if (method === 'card' && !(payment.mode() === 'tap' ? /^tok_[A-Za-z0-9_]+$/.test(cardToken) : /^mock_tok_\d{4}$/.test(cardToken))) throw httpErr(400, 'card_invalid');

  const { lines, subtotal } = priceCart(b.items);
  const disc = applyDiscount(b.discountCode, subtotal);
  const fee = deliveryFee(getArea(a.area_id), subtotal - disc.amount);
  const total = subtotal - disc.amount + fee;
  if (total <= 0) throw httpErr(400, 'invalid_total');

  const ref = newRef(), token = randHex(12);
  db.prepare(`INSERT INTO orders (ref, token, customer_id, email, payment_method, customer_name, phone, area_id, area, block, road, building, flat, notes, items, subtotal, discount_code, discount_amount, delivery_fee, total, lang)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    ref, token, cust.id, cust.email || null, method, cust.name, phone, a.area_id, a.area, a.block, a.road, a.building, a.flat,
    [a.address_note, str(b.notes, 500)].filter(Boolean).join(' — '), JSON.stringify(lines), subtotal, disc.code, disc.amount, fee, total, b.lang === 'en' ? 'en' : 'ar');

  // حفظ العنوان والمقاسات في الحساب للطلب القادم
  const custom = lines.find((l) => l.measurements);
  db.prepare('UPDATE customers SET area_id=?, area=?, block=?, road=?, building=?, flat=?, address_note=?, measurements = COALESCE(?, measurements) WHERE id=?')
    .run(a.area_id, a.area, a.block, a.road, a.building, a.flat, a.address_note, custom ? JSON.stringify(custom.measurements) : null, cust.id);
  if (!cust.phone && !db.prepare('SELECT 1 FROM customers WHERE phone = ?').get(phone)) db.prepare('UPDATE customers SET phone = ? WHERE id = ?').run(phone, cust.id);

  const order = getOrder(ref);
  const orderPage = `/#/order/${ref}/${token}`;
  if (isManual(method)) return res.json({ ref, token, redirectUrl: orderPage });
  // تطبيق BenefitPay: الزر الرسمي يفتح التطبيق في الجوال (أو QR في الكمبيوتر) — المبلغ يأتي من السيرفر
  if (method === 'benefit') return res.json({ ref, token, benefitPay: { amount: (total / 1000).toFixed(3), currency: 'BHD', mode: payment.mode() } });
  try {
    const pay = await payment.createPayment(order, baseUrl(req), cardToken);
    db.prepare('UPDATE orders SET payment_id = ? WHERE ref = ?').run(pay.id, ref);
    if (pay.mockResult) { // بطاقة تجريبية
      if (pay.mockResult === 'CAPTURED') { markReceived(order.id, pay.id, 'CAPTURED'); db.prepare('UPDATE orders SET card_info = ? WHERE id = ?').run(JSON.stringify({ brand: 'TEST', last4: cardToken.slice(-4) }), order.id); }
      else setPaymentState(order.id, 'rejected', pay.mockResult);
    } else if (pay.charge) applyCharge(getOrder(ref), pay.charge);
    if (pay.url) return res.json({ ref, token, redirectUrl: pay.url });
    const o = getOrder(ref);
    if (o.payment_state === 'rejected') return res.json({ ref, token, declined: true, redirectUrl: '/#/checkout/failed' });
    res.json({ ref, token, redirectUrl: orderPage });
  } catch (e) {
    console.error('[payment] create failed', e.message);
    setPaymentState(order.id, 'rejected', 'INIT_ERROR');
    throw httpErr(502, 'payment_init_failed');
  }
}));

// صفحة متابعة الطلب: صاحبة الطلب فقط (أو الرابط السري بعد الرجوع من الدفع)
function orderAccess(req) {
  const o = getOrder(str(req.params.ref, 20));
  if (!o) throw httpErr(404, 'not_found');
  const t = str(req.query.t || req.body?.t, 40);
  const cust = currentCustomer(req);
  if (!(t && eqSafe(t, o.token)) && !(cust && cust.id === o.customer_id)) throw httpErr(404, 'not_found');
  return o;
}
app.get('/api/orders/:ref', wrap(async (req, res) => {
  const o = await refreshFromGateway(orderAccess(req));
  const s = getSettings();
  res.set('Cache-Control', 'no-store');
  res.json({
    ref: o.ref, payment_method: o.payment_method, payment_state: o.payment_state, status: o.status, customer_name: o.customer_name, phone: o.phone, email: o.email,
    address: { area: o.area, block: o.block, road: o.road, building: o.building, flat: o.flat }, notes: o.notes,
    items: parseJSON(o.items, []), subtotal: o.subtotal, discount_code: o.discount_code, discount_amount: o.discount_amount, delivery_fee: o.delivery_fee, total: o.total,
    created_at: o.created_at, paid_at: o.paid_at, has_receipt: !!o.receipt, card: parseJSON(o.card_info, null), payment_id: o.payment_state === 'received' ? o.payment_id : null,
    transfer: isManual(o.payment_method) ? { benefit: s.transfer_benefit, iban: s.transfer_iban, name: s.transfer_name, qr: o.payment_method === 'qr' ? s.benefit_qr : '' } : null,
  });
}));
// الزبونة تبلغ إنها حوّلت المبلغ (الدفع اليدوي) — مع صورة الإيصال (اختياري)
app.post('/api/orders/:ref/sent', (req, res) => {
  const o = orderAccess(req);
  if (!isManual(o.payment_method)) throw httpErr(400, 'not_transfer');
  if (o.payment_state === 'received') return res.json({ ok: true });
  let receipt = o.receipt;
  if (req.body?.receipt) {
    const { buf, ext } = decodeImage(req.body.receipt);
    receipt = `${o.ref}-${randHex(4)}.${ext}`;
    fs.writeFileSync(path.join(RECEIPT_DIR, receipt), buf);
  }
  db.prepare('UPDATE orders SET receipt = ? WHERE id = ?').run(receipt, o.id);
  setPaymentState(o.id, 'sent');
  notifyAdmin(o, 'sent');
  res.json({ ok: true });
});

// نتيجة تطبيق BenefitPay — لا نثق بالمتصفح: نجلب العملية من Tap ونتأكد من رقم الطلب والمبلغ
app.post('/api/orders/:ref/benefitpay', wrap(async (req, res) => {
  const o = orderAccess(req);
  if (o.payment_method !== 'benefit') throw httpErr(400, 'not_benefit');
  limit('bp:' + o.ref, 30, 15 * 60e3);
  if (payment.mode() === 'tap') {
    const id = str(req.body?.chargeId, 80);
    if (/^chg_/.test(id)) {
      if (!o.payment_id) db.prepare('UPDATE orders SET payment_id = ? WHERE id = ?').run(id, o.id);
      applyCharge(getOrder(o.ref), await payment.fetchCharge(id));
    } else if (req.body?.cancelled && o.payment_state === 'awaiting' && !o.payment_id) setPaymentState(o.id, 'rejected', 'CANCELLED');
  } else if (paymentIsTest() && o.payment_state === 'awaiting') { // تجريبي
    if (req.body?.result === 'ok') markReceived(o.id, 'mock_' + o.ref, 'CAPTURED');
    else setPaymentState(o.id, 'rejected', 'CANCELLED');
  }
  const n = getOrder(o.ref);
  res.json({ state: n.payment_state, redirectUrl: n.payment_state === 'rejected' ? '/#/checkout/failed' : `/#/order/${n.ref}/${n.token}` });
}));

// ---------- بوابة الدفع ----------
function afterPaymentRedirect(res, ref) {
  const o = getOrder(ref);
  if (!o) return res.redirect('/#/cart');
  if (o.payment_state === 'rejected') return res.redirect('/#/checkout/failed'); // مرفوض: يرجع للدفع وليس لصفحة إتمام الطلب
  res.redirect(`/#/order/${o.ref}/${o.token}`);
}
app.get('/pay/return', wrap(async (req, res) => {
  const ref = str(req.query.ref, 20);
  const order = getOrder(ref);
  const chargeId = str(req.query.tap_id, 80) || order?.payment_id;
  if (order && chargeId && payment.mode() === 'tap') {
    try { applyCharge(order, await payment.fetchCharge(chargeId)); } catch (e) { console.error('[payment] verify failed', e.message); }
  }
  afterPaymentRedirect(res, ref);
}));
// إشعار Tap من السيرفر — نتحقق دائماً بجلب العملية من Tap مباشرة
app.post('/pay/webhook', wrap(async (req, res) => {
  const id = str(req.body?.id, 80);
  if (/^chg_/.test(id) && payment.mode() === 'tap') {
    const ch = await payment.fetchCharge(id);
    if (ch.orderRef) applyCharge(getOrder(ch.orderRef), ch);
  }
  res.json({ ok: true });
}));

// صفحات دفع تجريبية (تعمل فقط قبل ربط حساب Tap)
const mockPage = (o) => `<div class="b card">3D Secure</div><p>رمز التحقق من البنك · Bank verification</p><h2>${(o.total / 1000).toFixed(3)} BHD</h2>
    <input inputmode="numeric" placeholder="OTP" maxlength="6" value="123456" dir="ltr">
    <button class="ok" name="r" value="ok">تأكيد · Confirm</button><button class="no" name="r" value="no">فشل التحقق · Fail</button>`;
app.get('/pay/mock/:ref', (req, res) => {
  if (payment.mode() !== 'mock') return res.status(404).end();
  const o = getOrder(str(req.params.ref, 20));
  if (!o) return res.status(404).send('Order not found');
  res.send(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Test payment</title>
<style>body{font-family:system-ui,Tahoma;background:#eef0f3;display:grid;place-items:center;min-height:100vh;margin:0}.c{background:#fff;padding:26px;border-radius:16px;box-shadow:0 10px 30px #0001;width:min(390px,92vw)}
.b{background:#c8102e;color:#fff;font-weight:700;padding:10px;border-radius:10px;margin-bottom:12px;text-align:center}.b.card{background:#1a1f71}.w{background:#fff7d6;color:#7a5b00;padding:8px;border-radius:8px;font-size:13px;margin-bottom:12px;text-align:center}
h2{text-align:center}label{display:block;font-size:13px;color:#555;margin-top:10px}input{display:block;width:100%;box-sizing:border-box;padding:11px;border:1px solid #ccc;border-radius:9px;font-size:16px;margin-top:4px}
.row{display:grid;grid-template-columns:1fr 1fr;gap:10px}button{width:100%;padding:14px;border:0;border-radius:10px;font-size:16px;margin-top:10px;cursor:pointer}.ok{background:#2f7d4f;color:#fff}.no{background:#b3261e;color:#fff}.later{background:#e5e7eb;font-size:14px}</style></head>
<body><form class="c" method="post" action="/pay/mock/${o.ref}"><div class="w">صفحة دفع تجريبية — لا يتم خصم أي مبلغ<br>Test page — no real money is charged</div>${mockPage(o)}</form></body></html>`);
});
app.post('/pay/mock/:ref', express.urlencoded({ extended: false, limit: '10kb' }), (req, res) => {
  if (payment.mode() !== 'mock') return res.status(404).end();
  const o = getOrder(str(req.params.ref, 20));
  if (!o) return res.redirect('/#/cart');
  if (o.payment_state === 'awaiting') {
    if (req.body.r === 'ok') markReceived(o.id, 'mock_' + o.ref, 'CAPTURED');
    else if (req.body.r === 'no') setPaymentState(o.id, 'rejected', 'DECLINED');
    else db.prepare(`UPDATE orders SET gateway_status = 'IN_PROGRESS' WHERE id = ?`).run(o.id);
  }
  afterPaymentRedirect(res, o.ref);
});

// ======================================================================
//                              لوحة التحكم
// ======================================================================
const admin = express.Router();
admin.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const c = currentCustomer(req);
  if (!isAdmin(c)) return res.status(401).json({ error: c ? 'not_admin' : 'login_required' });
  req.admin = c;
  next();
});
app.use('/api/admin', admin);

admin.get('/me', (req, res) => res.json({ ok: true, name: req.admin.name, email: req.admin.email, gateway: payment.mode(), test: paymentIsTest(), methods: paymentMethods(), mail: mailer.configured() }));

// الرئيسية: أرقام + ما يحتاج متابعة + قائمة تجهيز المتجر
admin.get('/dashboard', (req, res) => {
  const s = getSettings();
  const stats = db.prepare(`SELECT
    COUNT(*) FILTER (WHERE payment_state = 'sent') AS to_confirm,
    COUNT(*) FILTER (WHERE payment_state = 'received' AND status = 'new') AS new_orders,
    COUNT(*) FILTER (WHERE payment_state = 'received' AND status IN ('new','processing')) AS to_ship,
    COUNT(*) FILTER (WHERE payment_state = 'received' AND status != 'cancelled') AS paid_orders,
    COALESCE(SUM(total) FILTER (WHERE payment_state = 'received' AND status != 'cancelled'), 0) AS revenue,
    COALESCE(SUM(total) FILTER (WHERE payment_state = 'received' AND status != 'cancelled' AND paid_at >= datetime('now', '-30 days')), 0) AS revenue_30
    FROM orders`).get();
  stats.customers = db.prepare('SELECT COUNT(*) c FROM customers').get().c;
  stats.products = db.prepare('SELECT COUNT(*) c FROM products WHERE active = 1').get().c;
  const recent = db.prepare(`SELECT id, ref, customer_name, total, payment_state, status, payment_method, created_at FROM orders
    WHERE payment_state = 'sent' OR (payment_state = 'received' AND status IN ('new','processing')) ORDER BY id DESC LIMIT 8`).all();
  const checklist = [
    { key: 'payment', done: payment.mode() === 'tap' || (s.test_payments === '0' && paymentMethods().length > 0), go: 'payments' },
    { key: 'email', done: mailer.configured(), go: 'security' },
    { key: 'products', done: db.prepare(`SELECT COUNT(*) c FROM products WHERE images NOT LIKE '%/img/seed-%'`).get().c > 0, go: 'products' },
  ];
  res.json({ stats, recent, checklist });
});

// الأقسام
admin.get('/categories', (req, res) => res.json(db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS products FROM categories c ORDER BY sort, id`).all()));
function catBody(b) {
  const slug = (str(b.slug, 40).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '')) || 'cat-' + randHex(3);
  if (!str(b.name_ar) || !str(b.name_en)) throw httpErr(400, 'missing_fields');
  return [slug, str(b.name_ar), str(b.name_en), parseInt(b.sort, 10) || 0, b.active === false ? 0 : 1];
}
admin.post('/categories', (req, res) => res.json({ id: Number(db.prepare('INSERT INTO categories (slug, name_ar, name_en, sort, active) VALUES (?, ?, ?, ?, ?)').run(...catBody(req.body)).lastInsertRowid) }));
admin.put('/categories/:id', (req, res) => { db.prepare('UPDATE categories SET slug=?, name_ar=?, name_en=?, sort=?, active=? WHERE id=?').run(...catBody(req.body), Number(req.params.id)); res.json({ ok: true }); });
admin.delete('/categories/:id', (req, res) => { db.prepare('DELETE FROM categories WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

// المنتجات
admin.get('/products', (req, res) => {
  // كم عميلة حافظة المنتج في المفضلة
  const wishes = Object.fromEntries(db.prepare(`SELECT CAST(j.value AS INTEGER) pid, COUNT(*) n FROM customers c, json_each(CASE WHEN json_valid(c.wishlist) THEN c.wishlist ELSE '[]' END) j GROUP BY pid`).all().map((r) => [r.pid, r.n]));
  res.json(db.prepare('SELECT * FROM products ORDER BY sort, id DESC').all().map((p) => ({ ...productRow(p), wishes: wishes[p.id] || 0 })));
});
const imgUrl = (s) => { s = str(String(s ?? ''), 300); return s.startsWith('/') && !s.startsWith('//') ? s : s.startsWith('https://') ? s : ''; };
function prodBody(b) {
  if (!str(b.name_ar) || !str(b.name_en) || !(Number(b.price) > 0)) throw httpErr(400, 'missing_fields');
  const sizes = (Array.isArray(b.sizes) ? b.sizes : String(b.sizes || '').split(/[,،\s]+/)).map((s) => str(latinDigits(s), 20)).filter(Boolean).slice(0, 30);
  const images = (Array.isArray(b.images) ? b.images : []).map(imgUrl).filter(Boolean).slice(0, 12);
  const sale = b.sale_price === '' || b.sale_price == null ? null : fils(b.sale_price) || null;
  return [b.category_id ? Number(b.category_id) : null, str(b.name_ar), str(b.name_en), str(b.desc_ar, 3000), str(b.desc_en, 3000),
    fils(b.price), sale, JSON.stringify(sizes), JSON.stringify(images), b.active === false ? 0 : 1, b.featured ? 1 : 0, parseInt(b.sort, 10) || 0, b.allow_custom === false ? 0 : 1];
}
admin.post('/products', (req, res) => {
  const r = db.prepare(`INSERT INTO products (category_id, name_ar, name_en, desc_ar, desc_en, price, sale_price, sizes, images, active, featured, sort, allow_custom)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(...prodBody(req.body));
  res.json({ id: Number(r.lastInsertRowid) });
});
admin.put('/products/:id', (req, res) => {
  db.prepare(`UPDATE products SET category_id=?, name_ar=?, name_en=?, desc_ar=?, desc_en=?, price=?, sale_price=?, sizes=?, images=?, active=?, featured=?, sort=?, allow_custom=? WHERE id=?`)
    .run(...prodBody(req.body), Number(req.params.id));
  res.json({ ok: true });
});
admin.patch('/products/:id', (req, res) => { // تشغيل/إيقاف سريع
  const b = req.body || {};
  if ('active' in b) db.prepare('UPDATE products SET active = ? WHERE id = ?').run(b.active ? 1 : 0, Number(req.params.id));
  if ('featured' in b) db.prepare('UPDATE products SET featured = ? WHERE id = ?').run(b.featured ? 1 : 0, Number(req.params.id));
  res.json({ ok: true });
});
admin.delete('/products/:id', (req, res) => { db.prepare('DELETE FROM products WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

// رفع الصور
admin.post('/upload', (req, res) => {
  const { buf, ext } = decodeImage(req.body?.dataUrl);
  const name = Date.now() + '-' + randHex(4) + '.' + ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
  res.json({ url: '/uploads/' + name });
});

// أكواد الخصم
admin.get('/discounts', (req, res) => res.json(db.prepare('SELECT * FROM discounts ORDER BY id DESC').all()));
function discBody(b) {
  const code = str(b.code, 40).toUpperCase().replace(/\s+/g, '');
  const type = b.type === 'fixed' ? 'fixed' : 'percent';
  const value = type === 'fixed' ? fils(b.value) : Math.round(Number(b.value));
  if (!/^[A-Z0-9_-]{2,40}$/.test(code) || !(value > 0) || (type === 'percent' && value > 100)) throw httpErr(400, 'missing_fields');
  const expires = /^\d{4}-\d{2}-\d{2}$/.test(b.expires_at || '') ? b.expires_at : null;
  const maxUses = b.max_uses === '' || b.max_uses == null ? null : Math.max(0, parseInt(b.max_uses, 10) || 0);
  return [code, type, value, fils(b.min_total || 0), maxUses, expires, b.active === false ? 0 : 1];
}
admin.post('/discounts', (req, res) => res.json({ id: Number(db.prepare('INSERT INTO discounts (code, type, value, min_total, max_uses, expires_at, active) VALUES (?, ?, ?, ?, ?, ?, ?)').run(...discBody(req.body)).lastInsertRowid) }));
admin.put('/discounts/:id', (req, res) => { db.prepare('UPDATE discounts SET code=?, type=?, value=?, min_total=?, max_uses=?, expires_at=?, active=? WHERE id=?').run(...discBody(req.body), Number(req.params.id)); res.json({ ok: true }); });
admin.delete('/discounts/:id', (req, res) => { db.prepare('DELETE FROM discounts WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

// الطلبات
const PAY_STATES = ['awaiting', 'sent', 'received', 'rejected'];
const ORDER_STATUSES = ['new', 'processing', 'shipped', 'delivered', 'cancelled'];
admin.get('/orders', (req, res) => {
  const view = str(req.query.view, 20), q = str(req.query.q, 60);
  const where = [], args = [];
  if (view === 'action') where.push(`(payment_state = 'sent' OR (payment_state = 'received' AND status IN ('new','processing')))`);
  else if (view === 'paid') where.push(`payment_state = 'received'`);
  else if (view === 'unpaid') where.push(`payment_state IN ('awaiting','rejected')`);
  else if (view !== 'all') where.push(`payment_state IN ('sent','received')`);
  if (q) { where.push('(ref LIKE ? OR customer_name LIKE ? OR phone LIKE ? OR email LIKE ?)'); const l = '%' + q.replace(/[%_]/g, '') + '%'; args.push(l, l, l, l); }
  const rows = db.prepare(`SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 300`).all(...args);
  res.json(rows.map(({ token, ...o }) => ({ ...o, items: parseJSON(o.items, []), card_info: parseJSON(o.card_info, null) })));
});
admin.put('/orders/:id/status', (req, res) => {
  const s = str(req.body?.status, 30);
  if (!ORDER_STATUSES.includes(s)) throw httpErr(400, 'invalid_status');
  db.prepare('UPDATE orders SET status = ? WHERE id = ?').run(s, Number(req.params.id));
  res.json({ ok: true });
});
admin.put('/orders/:id/payment', (req, res) => {
  const s = str(req.body?.state, 20);
  if (!PAY_STATES.includes(s)) throw httpErr(400, 'invalid_status');
  setPaymentState(Number(req.params.id), s, 'MANUAL');
  res.json({ ok: true });
});
admin.get('/receipts/:name', (req, res) => {
  const file = path.join(RECEIPT_DIR, path.basename(str(req.params.name, 80)));
  if (!fs.existsSync(file)) return res.status(404).end();
  res.sendFile(file);
});

// العملاء
admin.get('/customers', (req, res) => {
  const q = str(req.query.q, 60);
  const l = '%' + q.replace(/[%_]/g, '') + '%';
  res.json(db.prepare(`SELECT c.id, c.name, c.email, c.phone, c.area, c.disabled, c.created_at, c.measurements, c.pref_size, c.wishlist,
      COUNT(o.id) FILTER (WHERE o.payment_state = 'received') AS orders,
      COALESCE(SUM(o.total) FILTER (WHERE o.payment_state = 'received' AND o.status != 'cancelled'), 0) AS spent
    FROM customers c LEFT JOIN orders o ON o.customer_id = c.id
    ${q ? 'WHERE c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?' : ''} GROUP BY c.id ORDER BY c.id DESC LIMIT 1000`).all(...(q ? [l, l, l] : []))
    .map((c) => ({ ...c, measurements: parseJSON(c.measurements, {}), wishlist: parseJSON(c.wishlist, []) })));
});
admin.put('/customers/:id/password', (req, res) => {
  validPassword(req.body?.password);
  const id = Number(req.params.id);
  db.prepare('UPDATE customers SET pass_hash = ? WHERE id = ?').run(hashPassword(req.body.password), id);
  db.prepare(`DELETE FROM sessions WHERE kind = 'cust' AND user_id = ?`).run(id);
  res.json({ ok: true });
});
admin.put('/customers/:id/disabled', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('UPDATE customers SET disabled = ? WHERE id = ?').run(req.body?.disabled ? 1 : 0, id);
  if (req.body?.disabled) db.prepare(`DELETE FROM sessions WHERE kind = 'cust' AND user_id = ?`).run(id);
  res.json({ ok: true });
});

// مناطق التوصيل
admin.get('/areas', (req, res) => res.json(db.prepare('SELECT * FROM areas ORDER BY name_ar').all()));
function areaBody(b) {
  if (!str(b.name_ar, 60) || !str(b.name_en, 60)) throw httpErr(400, 'missing_fields');
  const fee = b.fee === '' || b.fee == null ? null : fils(b.fee);
  return [str(b.name_ar, 60), str(b.name_en, 60), fee, b.active === false ? 0 : 1];
}
admin.post('/areas', (req, res) => res.json({ id: Number(db.prepare('INSERT INTO areas (name_ar, name_en, fee, active) VALUES (?, ?, ?, ?)').run(...areaBody(req.body)).lastInsertRowid) }));
admin.put('/areas/:id', (req, res) => { db.prepare('UPDATE areas SET name_ar=?, name_en=?, fee=?, active=? WHERE id=?').run(...areaBody(req.body), Number(req.params.id)); res.json({ ok: true }); });
admin.delete('/areas/:id', (req, res) => { db.prepare('DELETE FROM areas WHERE id=?').run(Number(req.params.id)); res.json({ ok: true }); });

// الإعدادات — الأسرار (المفاتيح وكلمات المرور) ما ترجع للمتصفح أبداً
const SECRET_KEYS = ['tap_secret_key', 'smtp_pass'];
const MONEY_KEYS = ['delivery_default_fee', 'free_delivery_over'];
const BOOL_KEYS = ['hero_show', 'store_open', 'pay_card', 'pay_benefit', 'pay_qr', 'pay_transfer', 'test_payments'];
const COLOR_KEYS = ['color_bg', 'color_ink', 'color_card'];
const IMAGE_KEYS = ['logo', 'hero_image', 'size_guide_image', 'benefit_qr'];
const LONG_KEYS = ['page_about_ar', 'page_about_en', 'page_shipping_ar', 'page_shipping_en', 'page_privacy_ar', 'page_privacy_en'];
admin.get('/settings', (req, res) => {
  const s = getSettings();
  for (const k of SECRET_KEYS) { s['has_' + k] = !!s[k]; delete s[k]; }
  s.env = { tap: !!process.env.TAP_SECRET_KEY, smtp: !!(process.env.SMTP_HOST || process.env.SMTP_USER) };
  s.admin_emails = ADMIN_EMAILS;
  res.json(s);
});
admin.put('/settings', (req, res) => {
  const b = req.body || {};
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  for (const [k, v] of Object.entries(b)) {
    if (!(k in defaults)) continue;
    let val;
    if (MONEY_KEYS.includes(k)) val = String(fils(v || 0));
    else if (BOOL_KEYS.includes(k)) val = v === true || v === '1' || v === 'on' ? '1' : '0';
    else if (COLOR_KEYS.includes(k)) { if (!/^#[0-9a-fA-F]{6}$/.test(String(v))) continue; val = String(v).toLowerCase(); }
    else if (IMAGE_KEYS.includes(k)) val = imgUrl(v);
    else if (['instagram', 'tiktok', 'snapchat'].includes(k)) { val = str(v, 300); if (val && !/^https:\/\//.test(val)) continue; }
    else if (k === 'contact_email') { val = normEmail(v); if (val && !validEmail(val)) throw httpErr(400, 'email_invalid'); }
    else if (k === 'smtp_port') val = String(Math.max(1, Math.min(65535, parseInt(v, 10) || 465)));
    else if (SECRET_KEYS.includes(k)) { val = str(v, 300); if (!val) continue; } // فارغ = لا تغيير
    else val = str(v, LONG_KEYS.includes(k) ? 5000 : 300);
    up.run(k, val);
  }
  res.json({ ok: true });
});
admin.delete('/settings/:key', (req, res) => { // حذف مفتاح سري محفوظ
  if (SECRET_KEYS.includes(req.params.key)) db.prepare(`UPDATE settings SET value = '' WHERE key = ?`).run(req.params.key);
  res.json({ ok: true });
});
admin.post('/test-email', wrap(async (req, res) => {
  const s = getSettings();
  const to = normEmail(req.body?.to) || req.admin.email;
  if (!validEmail(to)) throw httpErr(400, 'email_invalid');
  if (!mailer.configured()) throw httpErr(400, 'mail_not_configured');
  try { await mailer.send(to, 'Test email ✓', 'Email is working. البريد يعمل بنجاح.'); } catch (e) { throw httpErr(400, 'email_failed', { detail: str(e.message, 200) }); }
  res.json({ ok: true });
}));

// ---------- ملفات ثابتة ----------
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d', setHeaders: (res) => res.set('Content-Disposition', 'inline') }));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.use(express.static(path.join(__dirname, 'public'), { setHeaders: (res, p) => { if (/\.(js|css|html)$/.test(p)) res.set('Cache-Control', 'no-cache'); } }));

// معالجة الأخطاء
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'image_too_large' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'bad_request' });
  const dupe = err.code === 'ERR_SQLITE_ERROR' && /UNIQUE/.test(err.message);
  const status = err.status || (dupe ? 409 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: dupe ? 'duplicate' : status === 500 ? 'server_error' : err.code, ...(err.extra || {}) });
});

app.listen(PORT, () => console.log(`Store running on http://localhost:${PORT}  (gateway: ${payment.mode()}, methods: ${paymentMethods().join(', ') || 'none'}, email: ${mailer.configured() ? 'on' : 'console'}, admin: ${ADMIN_EMAILS.join(', ') || 'none'})`));

module.exports = app; // used by the Cloudflare version (cloudflare/worker.js)

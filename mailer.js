// إرسال الإيميلات (رموز التحقق) — الإعدادات من لوحة التحكم أو من ملف .env
const nodemailer = require('nodemailer');
const { getSettings } = require('./db');

function config() {
  const s = getSettings();
  const user = (process.env.SMTP_USER || s.smtp_user || '').trim();
  const host = process.env.SMTP_HOST || s.smtp_host || (/@(gmail|googlemail)\.com$/i.test(user || '') ? 'smtp.gmail.com' : '');
  let pass = process.env.SMTP_PASS || s.smtp_pass;
  // Gmail shows app passwords as "abcd efgh ijkl mnop" — the spaces aren't part of it
  if (pass && /gmail\.com$/i.test(host)) pass = pass.replace(/\s+/g, '');
  if (!host || !user || !pass) return null;
  const port = Number(process.env.SMTP_PORT || s.smtp_port) || 465;
  return { host, port, secure: port === 465, auth: { user, pass }, from: process.env.MAIL_FROM || s.mail_from || user };
}
const configured = () => !!config();

let cache = { key: '', tr: null };
function transport(c) {
  const key = JSON.stringify(c);
  if (cache.key !== key) cache = { key, tr: nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure, auth: c.auth, connectionTimeout: 15000 }) };
  return cache.tr;
}

async function send(to, subject, text, html) {
  const c = config();
  if (!c) {
    // البريد غير مضبوط: نطبع الرسالة في سجل السيرفر (للتجربة فقط)
    console.log(`\n[mail not configured] to ${to}: ${subject}\n${text}\n`);
    return { dev: true };
  }
  const s = getSettings();
  const fromName = `${s.store_name_en || 'Store'}`.replace(/["<>]/g, '');
  await transport(c).sendMail({ from: `"${fromName}" <${c.from}>`, to, subject, text, html });
  return { sent: true };
}

const escHtml = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

// رسالة رمز التحقق (عربي + إنجليزي)
function sendCode(to, code, purpose) {
  const s = getSettings();
  const name = s.store_name_en || 'Store';
  const why = {
    register: ['لتأكيد إنشاء حسابك', 'to confirm your new account'],
    login: ['لتسجيل الدخول إلى حسابك', 'to log in to your account'],
    reset: ['لتغيير كلمة المرور', 'to reset your password'],
  }[purpose] || ['', ''];
  const subject = `${code} — ${name} verification code / رمز التحقق`;
  const text = `رمز التحقق ${why[0]}: ${code}\nصالح لمدة 10 دقائق. إذا لم تطلبي هذا الرمز تجاهلي الرسالة.\n\nYour code ${why[1]}: ${code}\nValid for 10 minutes. If you didn't request it, ignore this email.`;
  const ink = /^#[0-9a-f]{6}$/i.test(s.color_ink) ? s.color_ink : '#5e1421';
  const html = `<div style="font-family:Tahoma,Arial,sans-serif;max-width:460px;margin:auto;padding:24px;color:${ink}">
<h2 style="margin:0 0 12px">${escHtml(s.store_name_ar || '')} · ${escHtml(name)}</h2>
<p dir="rtl" style="text-align:right">رمز التحقق ${escHtml(why[0])}:</p>
<p style="font-size:32px;letter-spacing:8px;font-weight:bold;text-align:center;background:#f6e7ea;border-radius:12px;padding:14px">${escHtml(code)}</p>
<p dir="rtl" style="text-align:right;font-size:13px">صالح لمدة 10 دقائق. إذا لم تطلبي هذا الرمز تجاهلي الرسالة.</p>
<p style="font-size:13px">Your code ${escHtml(why[1])}. Valid for 10 minutes. If you didn't request it, ignore this email.</p></div>`;
  return send(to, subject, text, html);
}

module.exports = { send, sendCode, configured };

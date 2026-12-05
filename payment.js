// الدفع الإلكتروني عبر بوابة Tap Payments
//  - البطاقات (Visa / Mastercard، ائتمان أو خصم): الزبونة تكتب رقم البطاقة داخل حقول Tap الآمنة في صفحتنا،
//    وTap ترجع لنا "رمز" (token) فقط — أرقام البطاقة لا تمر على سيرفرنا ولا تنحفظ أبداً.
//  - تطبيق BenefitPay: زر BenefitPay الرسمي (public/vendor/benefitpay.js) يفتح التطبيق في الجوال
//    (بصمة / Face ID) أو يعرض QR في الكمبيوتر، ثم نتأكد من العملية من Tap في السيرفر.
// إذا لم يُضبط المفتاح السري يعمل الموقع بوضع تجريبي (دفع وهمي) للاختبار فقط.
const { getSettings } = require('./db');
const TAP_API = 'https://api.tap.company/v2';

const keys = () => {
  const s = getSettings();
  return {
    secret: process.env.TAP_SECRET_KEY || s.tap_secret_key || '',
    publicKey: process.env.TAP_PUBLIC_KEY || s.tap_public_key || '',
    merchantId: process.env.TAP_MERCHANT_ID || s.tap_merchant_id || '',
  };
};
const mode = () => (keys().secret ? 'tap' : 'mock');
const toBhd = (fils) => Number((fils / 1000).toFixed(3));

// تحويل حالة Tap إلى حالة الدفع عندنا
function mapStatus(s) {
  if (s === 'CAPTURED') return 'received';
  if (['INITIATED', 'IN_PROGRESS', 'PENDING', 'AUTHORIZED'].includes(s)) return 'pending';
  return 'rejected'; // DECLINED, FAILED, CANCELLED, ABANDONED, TIMEDOUT, RESTRICTED, VOID, UNKNOWN ...
}

async function tapRequest(method, path, body) {
  const res = await fetch(TAP_API + path, {
    method,
    headers: { Authorization: 'Bearer ' + keys().secret, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('Tap error: ' + (data?.errors?.[0]?.description || data?.message || res.statusText));
  return data;
}

// إنشاء عملية دفع
//  ترجع { id, url } — url = صفحة التحقق (3D Secure / BENEFIT) أو null إذا تم الدفع مباشرة
async function createPayment(order, baseUrl, cardToken) {
  const returnUrl = `${baseUrl}/pay/return?ref=${encodeURIComponent(order.ref)}`;
  if (mode() === 'mock') {
    if (order.payment_method === 'card') {
      // بطاقات تجريبية: آخر 4 أرقام 0002 = مرفوض، 3220 = يحتاج تحقق 3D Secure، غير ذلك = ناجح
      const last4 = String(cardToken || '').slice(-4);
      if (last4 === '3220') return { id: 'mock_' + order.ref, url: `${baseUrl}/pay/mock/${order.ref}?step=3ds` };
      return { id: 'mock_' + order.ref, url: null, mockResult: last4 === '0002' ? 'DECLINED' : 'CAPTURED' };
    }
    throw new Error('unsupported method');
  }
  const [first, ...rest] = order.customer_name.trim().split(/\s+/);
  const source = cardToken;
  if (order.payment_method !== 'card' || !source) throw new Error('missing card token');
  const charge = await tapRequest('POST', '/charges', {
    amount: toBhd(order.total),
    currency: 'BHD',
    customer_initiated: true,
    threeDSecure: true,
    save_card: false,
    description: `Order ${order.ref}`,
    reference: { transaction: order.ref, order: order.ref },
    metadata: { order_ref: order.ref },
    receipt: { email: false, sms: false },
    customer: { first_name: first || 'Customer', last_name: rest.join(' ') || '-', email: order.email || undefined, phone: { country_code: '973', number: order.phone } },
    source: { id: source },
    post: { url: `${baseUrl}/pay/webhook` },
    redirect: { url: returnUrl },
  });
  const url = charge?.transaction?.url || null;
  if (!url && mapStatus(charge.status) === 'pending') throw new Error('Tap did not return a payment URL');
  return { id: charge.id, url, status: charge.status, charge: summarize(charge) };
}

function summarize(c) {
  return {
    id: c.id,
    status: c.status,
    state: mapStatus(c.status),
    amountFils: Math.round(Number(c.amount) * 1000),
    currency: c.currency,
    orderRef: c?.reference?.order || c?.metadata?.order_ref,
    card: c?.card ? { brand: c.card.brand || c.card.scheme || '', last4: c.card.last_four || '' } : null,
  };
}

// التحقق من حالة الدفع مباشرة من Tap (لا نثق بأي بيانات قادمة من المتصفح)
async function fetchCharge(chargeId) {
  return summarize(await tapRequest('GET', '/charges/' + encodeURIComponent(chargeId)));
}

// معلومات للمتجر: هل حقول البطاقة حقيقية (Tap) أو تجريبية
function clientConfig() {
  const k = keys();
  return { mode: mode(), publicKey: mode() === 'tap' ? k.publicKey : '', merchantId: mode() === 'tap' ? k.merchantId : '' };
}

module.exports = { mode, createPayment, fetchCharge, clientConfig, keys };

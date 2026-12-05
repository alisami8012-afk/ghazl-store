// قاعدة البيانات (SQLite مدمجة في Node 22)
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(path.join(DATA_DIR, 'store.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

const cols = (t) => db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
// ترقية قواعد البيانات القديمة (من النسخة الأولى)
if (cols('orders').length && !cols('orders').includes('payment_state')) db.exec('ALTER TABLE orders RENAME TO orders_v1');

db.exec(`
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  sort INTEGER DEFAULT 0,
  active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  desc_ar TEXT DEFAULT '',
  desc_en TEXT DEFAULT '',
  price INTEGER NOT NULL,          -- بالفلس (1 د.ب = 1000 فلس)
  sale_price INTEGER,
  sizes TEXT DEFAULT '[]',
  images TEXT DEFAULT '[]',
  active INTEGER DEFAULT 1,
  featured INTEGER DEFAULT 0,
  sort INTEGER DEFAULT 0,
  allow_custom INTEGER DEFAULT 1,  -- يقبل التفصيل حسب المقاس
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS discounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT UNIQUE NOT NULL COLLATE NOCASE,
  type TEXT NOT NULL CHECK (type IN ('percent','fixed')),
  value INTEGER NOT NULL,
  min_total INTEGER DEFAULT 0,
  max_uses INTEGER,
  used INTEGER DEFAULT 0,
  expires_at TEXT,
  active INTEGER DEFAULT 1
);
-- مناطق التوصيل: fee = NULL يعني الرسوم الافتراضية
CREATE TABLE IF NOT EXISTS areas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  fee INTEGER,
  active INTEGER DEFAULT 1
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT UNIQUE,
  pass_hash TEXT NOT NULL,
  area TEXT, block TEXT, road TEXT, building TEXT, flat TEXT,
  measurements TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT UNIQUE NOT NULL,
  token TEXT NOT NULL,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  payment_method TEXT NOT NULL,              -- benefit | card | transfer
  payment_state TEXT NOT NULL DEFAULT 'awaiting', -- awaiting | sent | received | rejected
  status TEXT NOT NULL DEFAULT 'new',        -- new | processing | shipped | delivered | cancelled
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  area TEXT, block TEXT, road TEXT, building TEXT, flat TEXT,
  notes TEXT,
  items TEXT NOT NULL,
  subtotal INTEGER NOT NULL,
  discount_code TEXT,
  discount_amount INTEGER DEFAULT 0,
  delivery_fee INTEGER DEFAULT 0,
  total INTEGER NOT NULL,
  payment_id TEXT,
  gateway_status TEXT,
  receipt TEXT,
  discount_counted INTEGER DEFAULT 0,
  lang TEXT DEFAULT 'ar',
  created_at TEXT DEFAULT (datetime('now')),
  sent_at TEXT,
  paid_at TEXT,
  checked_at INTEGER DEFAULT 0
);
-- جلسات الدخول (نحفظ بصمة المفتاح فقط، وليس المفتاح نفسه)
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,            -- cust | admin
  user_id INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ip TEXT, ua TEXT
);
-- رموز التحقق المرسلة بالإيميل
CREATE TABLE IF NOT EXISTS otps (
  id TEXT PRIMARY KEY,
  purpose TEXT NOT NULL,         -- register | login | reset | admin
  email TEXT NOT NULL,           -- الإيميل أو رقم الهاتف (حسب channel)
  code_hash TEXT NOT NULL,
  payload TEXT,
  attempts INTEGER DEFAULT 0,
  sends INTEGER DEFAULT 1,
  resend_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
`);

// أعمدة جديدة للجداول القديمة
const addCol = (t, c, def) => { if (!cols(t).includes(c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
addCol('products', 'allow_custom', 'INTEGER DEFAULT 1');
addCol('customers', 'email', 'TEXT');
addCol('customers', 'area_id', 'INTEGER');
addCol('customers', 'address_note', 'TEXT');
addCol('customers', 'pref_size', 'TEXT');
addCol('customers', 'disabled', 'INTEGER DEFAULT 0');
addCol('customers', 'phone_verified', 'INTEGER DEFAULT 0');
addCol('customers', 'wishlist', "TEXT DEFAULT '[]'"); // المفضلة: أرقام المنتجات
addCol('otps', 'channel', "TEXT DEFAULT 'email'");
// الحساب ممكن يكون بالإيميل أو بالهاتف ← رقم الهاتف صار اختياري (إعادة بناء الجدول القديم مرة وحدة)
if (db.prepare(`SELECT "notnull" FROM pragma_table_info('customers') WHERE name = 'phone'`).get()?.notnull) {
  const c = cols('customers').join(', ');
  db.exec(`PRAGMA foreign_keys = OFF; BEGIN;
    CREATE TABLE customers_new (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, phone TEXT UNIQUE, pass_hash TEXT NOT NULL,
      area TEXT, block TEXT, road TEXT, building TEXT, flat TEXT, measurements TEXT DEFAULT '{}', created_at TEXT DEFAULT (datetime('now')),
      email TEXT, area_id INTEGER, address_note TEXT, pref_size TEXT, disabled INTEGER DEFAULT 0, phone_verified INTEGER DEFAULT 0);
    INSERT INTO customers_new (${c}) SELECT ${c} FROM customers;
    DROP TABLE customers; ALTER TABLE customers_new RENAME TO customers;
    COMMIT; PRAGMA foreign_keys = ON;`);
}
addCol('orders', 'email', 'TEXT');
addCol('orders', 'area_id', 'INTEGER');
addCol('orders', 'card_info', 'TEXT');
db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS customers_email ON customers(email) WHERE email IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer_id);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(kind, user_id);`);

// ---------- الإعدادات الافتراضية (كلها تتعدل من لوحة التحكم) ----------
const defaults = {
  // الهوية والمظهر
  store_name_ar: 'غَزَل', store_name_en: 'GHAZL', logo: '',
  color_bg: '#d7848e', color_ink: '#5e1421', color_card: '#fbeff1',
  announcement_ar: 'توصيل لجميع مناطق البحرين', announcement_en: 'Delivery across Bahrain',
  hero_show: '1', hero_image: '',
  hero_title_ar: 'أناقة بلمسة هادئة', hero_title_en: 'Quiet Elegance',
  hero_sub_ar: 'عبايات مصممة بعناية لكل يوم ولكل مناسبة', hero_sub_en: 'Abayas crafted with care for every day and every occasion',
  hero_btn_ar: 'تسوقي الآن', hero_btn_en: 'Shop now',
  featured_title_ar: 'مختارات غزل', featured_title_en: 'Ghazl Picks',
  footer_ar: 'عبايات غزل — صنعت بحب في البحرين', footer_en: 'Ghazl Abayas — made with love in Bahrain',
  size_guide_image: '/img/size-guide.jpg',
  default_sizes: '50, 52, 54, 56, 58, 60',
  store_open: '1',
  closed_msg_ar: 'المتجر متوقف مؤقتاً عن استقبال الطلبات، ونرجع قريباً', closed_msg_en: 'We are not taking orders at the moment — back soon',
  // الصفحات
  page_about_ar: 'غزل متجر بحريني للعبايات، نصمم كل قطعة بعناية لتناسب يومك ومناسباتك.',
  page_about_en: 'Ghazl is a Bahraini abaya label. Every piece is designed with care for your everyday and your occasions.',
  page_shipping_ar: 'التوصيل لجميع مناطق البحرين خلال 3–7 أيام عمل للمقاسات الجاهزة، وخلال 10–14 يوم للتفصيل.\nالاستبدال خلال 3 أيام من الاستلام للقطع غير المستخدمة. القطع المفصلة حسب المقاس غير قابلة للاسترجاع.',
  page_shipping_en: 'Delivery across Bahrain within 3–7 working days for standard sizes, and 10–14 days for made-to-measure.\nExchanges within 3 days of delivery for unused items. Made-to-measure pieces cannot be returned.',
  page_privacy_ar: 'نستخدم بياناتك فقط لتوصيل طلبك والتواصل معك. لا نحفظ أرقام البطاقات، والدفع يتم عبر بوابة دفع آمنة.',
  page_privacy_en: 'We only use your details to deliver your order and contact you. We never store card numbers; payments go through a secure payment gateway.',
  // التواصل
  instagram: 'https://www.instagram.com/ghazl.abayas', whatsapp: '', tiktok: '', snapchat: '', contact_email: '', contact_phone: '',
  // التوصيل
  delivery_default_fee: '2000',  // باقي المناطق: 2 دينار
  free_delivery_over: '0',       // 0 = معطّل
  // الدفع
  // عبر بوابة Tap (تتأكد تلقائياً): بطاقة، وتطبيق BenefitPay
  pay_card: '1', pay_benefit: '1',
  test_payments: '1',            // قبل ربط Tap: دفع تجريبي وهمي لتجربة الموقع — أطفئيه قبل الافتتاح
  // يدوي (أنتِ تأكدين الاستلام): مسح QR من تطبيق BenefitPay، أو التحويل على الرقم / الآيبان
  pay_qr: '1', benefit_qr: '/img/benefit-qr.jpg',
  pay_transfer: '1', transfer_benefit: '', transfer_iban: 'BH38BIBB00200004287726', transfer_name: '',
  tap_secret_key: '', tap_public_key: '', tap_merchant_id: '',
  // البريد والأمان
  smtp_host: '', smtp_port: '465', smtp_user: '', smtp_pass: '', mail_from: '',
  // رسائل SMS (Twilio) لرموز التحقق بالهاتف
};
const insSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(defaults)) insSetting.run(k, v);
// نقل الإعدادات من النسخة السابقة
const old = db.prepare(`SELECT value FROM settings WHERE key = 'delivery_fee'`).get();
if (old) { db.prepare(`DELETE FROM settings WHERE key = 'delivery_fee'`).run(); }
const oldMode = db.prepare(`SELECT value FROM settings WHERE key = 'payment_mode'`).get();
if (oldMode) { // "تحويل فقط" في النسخة السابقة = إيقاف البطاقة وتطبيق BenefitPay
  if (oldMode.value === 'transfer') db.prepare(`UPDATE settings SET value = '0' WHERE key IN ('pay_card', 'pay_benefit')`).run();
  db.prepare(`DELETE FROM settings WHERE key = 'payment_mode'`).run();
}

// لوحة التحكم صارت بحساب المتجر (الإيميل المسموح) — نحذف إعدادات كلمة مرور اللوحة القديمة
db.prepare(`DELETE FROM settings WHERE key IN ('admin_email', 'admin_2fa', 'admin_pass_hash')`).run();
db.prepare(`DELETE FROM sessions WHERE kind = 'admin'`).run();

function getSettings() {
  const out = { ...defaults };
  for (const r of db.prepare('SELECT key, value FROM settings').all()) out[r.key] = r.value;
  return out;
}

// مناطق البحرين — المناطق البعيدة 3 دنانير، والباقي الرسوم الافتراضية (2 دينار)
if (db.prepare('SELECT COUNT(*) c FROM areas').get().c === 0) {
  const remote = [['درة البحرين', 'Durrat Al Bahrain'], ['جو', 'Jaww'], ['عسكر', 'Askar'], ['ديار المحرق', 'Diyar Al Muharraq'], ['جزر أمواج', 'Amwaj Islands']];
  const normal = [
    ['المنامة', 'Manama'], ['الجفير', 'Juffair'], ['العدلية', 'Adliya'], ['السيف', 'Seef'], ['السنابس', 'Sanabis'], ['القضيبية', 'Gudaibiya'],
    ['الحورة', 'Hoora'], ['أم الحصم', 'Umm Al Hassam'], ['السلمانية', 'Salmaniya'], ['الماحوز', 'Mahooz'], ['توبلي', 'Tubli'], ['جدحفص', 'Jidhafs'],
    ['الديه', 'Daih'], ['كرباباد', 'Karbabad'], ['كرانة', 'Karranah'], ['البلاد القديم', 'Bilad Al Qadeem'], ['الزنج', 'Zinj'], ['النعيم', 'Naim'],
    ['البديع', 'Budaiya'], ['سار', 'Saar'], ['الجنبية', 'Janabiya'], ['الدراز', 'Diraz'], ['بني جمرة', 'Bani Jamra'], ['الهملة', 'Hamala'],
    ['الجسرة', 'Jasra'], ['باربار', 'Barbar'], ['جنوسان', 'Jannusan'], ['المقشع', 'Muqsha'], ['القرية', 'Qurayyah'], ['أبو صيبع', 'Abu Saiba'],
    ['المحرق', 'Muharraq'], ['البسيتين', 'Busaiteen'], ['عراد', 'Arad'], ['الحد', 'Hidd'], ['قلالي', 'Galali'], ['سماهيج', 'Samaheej'], ['الدير', 'Dair'],
    ['الرفاع الشرقي', 'East Riffa'], ['الرفاع الغربي', 'West Riffa'], ['الحجيات', 'Hajiyat'], ['مدينة عيسى', 'Isa Town'], ['مدينة حمد', 'Hamad Town'],
    ['عالي', 'Aali'], ['سلماباد', 'Salmabad'], ['بوري', 'Buri'], ['سند', 'Sanad'], ['جرداب', 'Jurdab'], ['سترة', 'Sitra'], ['النويدرات', 'Nuwaidrat'],
    ['المعامير', 'Maameer'], ['العكر', 'Eker'], ['عوالي', 'Awali'], ['الزلاق', 'Zallaq'], ['الصخير', 'Sakhir'], ['المالكية', 'Malkiya'],
    ['كرزكان', 'Karzakan'], ['دمستان', 'Dumistan'], ['شهركان', 'Shahrakan'], ['صدد', 'Sadad'], ['دار كليب', 'Dar Kulaib'], ['اللوزي', 'Al Lawzi'],
  ];
  const ins = db.prepare('INSERT INTO areas (name_ar, name_en, fee) VALUES (?, ?, ?)');
  for (const [a, e] of normal) ins.run(a, e, null);
  for (const [a, e] of remote) ins.run(a, e, 3000);
}

// بيانات تجريبية أول تشغيل فقط
if (db.prepare('SELECT COUNT(*) c FROM categories').get().c === 0) {
  const cats = [
    ['daily', 'عبايات يومية', 'Everyday Abayas'],
    ['occasion', 'عبايات مناسبات', 'Occasion Abayas'],
    ['embroidered', 'عبايات مطرزة', 'Embroidered Abayas'],
    ['bisht', 'عبايات بشت', 'Bisht Abayas'],
    ['colored', 'عبايات ملونة', 'Colored Abayas'],
  ];
  const insCat = db.prepare('INSERT INTO categories (slug, name_ar, name_en, sort) VALUES (?, ?, ?, ?)');
  cats.forEach((c, i) => insCat.run(c[0], c[1], c[2], i));
  const catId = (slug) => db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug).id;
  const sizes = JSON.stringify(['50', '52', '54', '56', '58', '60']);
  const products = [
    ['daily', 'عباية كريب سادة', 'Plain Crepe Abaya', 'عباية يومية من قماش الكريب الناعم، قصة واسعة ومريحة.', 'Everyday abaya in soft crepe with a relaxed, flowing cut.', 18000, null, 'seed-1.svg', 1],
    ['daily', 'عباية لينن صيفية', 'Summer Linen Abaya', 'خفيفة ومناسبة للصيف مع جيوب جانبية.', 'Lightweight summer abaya with side pockets.', 22000, 19000, 'seed-2.svg', 0],
    ['occasion', 'عباية حرير ناعم', 'Silk Touch Abaya', 'قماش حريري بلمعة هادئة لإطلالة المناسبات.', 'Silky fabric with a subtle sheen for special occasions.', 38000, null, 'seed-3.svg', 1],
    ['occasion', 'عباية كم واسع', 'Wide Sleeve Abaya', 'أكمام واسعة بتفصيل أنيق عند الأطراف.', 'Wide sleeves with an elegant trim detail.', 34000, null, 'seed-4.svg', 0],
    ['embroidered', 'عباية تطريز ذهبي', 'Gold Embroidered Abaya', 'تطريز يدوي ذهبي على الأكمام والأطراف.', 'Hand embroidery in gold on sleeves and hem.', 45000, 39000, 'seed-5.svg', 1],
    ['embroidered', 'عباية تطريز ناعم', 'Soft Embroidery Abaya', 'تطريز بنفس لون القماش لمسة راقية.', 'Tone-on-tone embroidery for a refined touch.', 32000, null, 'seed-6.svg', 0],
    ['bisht', 'عباية بشت كلاسيك', 'Classic Bisht Abaya', 'قصة البشت الكلاسيكية مع حواف مميزة.', 'Classic bisht cut with distinctive edging.', 29000, null, 'seed-7.svg', 1],
    ['colored', 'عباية بيج', 'Beige Abaya', 'لون بيج هادئ يناسب جميع الأوقات.', 'A calm beige tone for any time of day.', 24000, null, 'seed-8.svg', 0],
  ];
  const insP = db.prepare(`INSERT INTO products (category_id, name_ar, name_en, desc_ar, desc_en, price, sale_price, sizes, images, featured, sort)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  products.forEach((p, i) => insP.run(catId(p[0]), p[1], p[2], p[3], p[4], p[5], p[6], sizes, JSON.stringify(['/img/' + p[7]]), p[8], i));
  db.prepare(`INSERT INTO discounts (code, type, value, min_total, active) VALUES ('WELCOME10', 'percent', 10, 0, 1)`).run();
}

module.exports = { db, getSettings, defaults };

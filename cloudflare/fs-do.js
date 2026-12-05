// Cloudflare: there is no disk, so uploaded photos and payment receipts are saved inside the database instead.
// Only what the store uses: mkdirSync, writeFileSync, existsSync, readFileSync, unlinkSync.
// Files are split into 1 MB pieces (each database value has a size limit).
const PART = 1024 * 1024;
let ready = false;
const sql = () => {
  const s = globalThis.__CF.sql;
  if (!ready) { s.exec('CREATE TABLE IF NOT EXISTS files (path TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (path, part))'); ready = true; }
  return s;
};
const norm = (p) => String(p).replace(/\\/g, '/').replace(/\/+/g, '/');

function mkdirSync() {}
function existsSync(p) { return sql().exec('SELECT 1 FROM files WHERE path = ? AND part = 0', norm(p)).toArray().length > 0; }
function unlinkSync(p) { sql().exec('DELETE FROM files WHERE path = ?', norm(p)); }
function writeFileSync(p, data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  const key = norm(p);
  globalThis.__CF.storage.transactionSync(() => {
    const s = sql();
    s.exec('DELETE FROM files WHERE path = ?', key);
    for (let i = 0, n = 0; i < Math.max(buf.length, 1); i += PART, n++) s.exec('INSERT INTO files (path, part, data) VALUES (?, ?, ?)', key, n, buf.subarray(i, i + PART));
  });
}
function readFileSync(p) {
  const rows = sql().exec('SELECT data FROM files WHERE path = ? ORDER BY part', norm(p)).toArray();
  if (!rows.length) { const e = new Error('ENOENT: no such file ' + p); e.code = 'ENOENT'; throw e; }
  return Buffer.concat(rows.map((r) => Buffer.from(r.data)));
}

module.exports = { mkdirSync, existsSync, unlinkSync, writeFileSync, readFileSync };

// Cloudflare: replaces Node's `node:sqlite` with the Durable Object's built-in SQLite (same data, kept by Cloudflare).
// Only the parts the store uses: new DatabaseSync(), db.exec(), db.prepare().get/all/run.
const toArg = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
const fromRow = (r) => {
  if (!r) return r;
  for (const k in r) if (r[k] instanceof ArrayBuffer) r[k] = Buffer.from(r[k]);
  return r;
};
const sqlErr = (e) => { const x = new Error(e.message); x.code = 'ERR_SQLITE_ERROR'; return x; };

class Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; }
  _exec(args) {
    try { return this.db.sql.exec(this.sql, ...args.map(toArg)); } catch (e) { throw sqlErr(e); }
  }
  get(...args) { return fromRow(this._exec(args).toArray()[0]); }
  all(...args) { return this._exec(args).toArray().map(fromRow); }
  run(...args) {
    const c = this._exec(args);
    c.toArray();
    const last = this.db.sql.exec('SELECT last_insert_rowid() AS id').one().id;
    return { changes: c.rowsWritten, lastInsertRowid: last };
  }
}

class DatabaseSync {
  constructor() {
    if (!globalThis.__CF?.sql) throw new Error('Durable Object storage is not ready');
  }
  // Always the current Durable Object's storage (looked up on each use)
  get sql() { return globalThis.__CF.sql; }
  get storage() { return globalThis.__CF.storage; }
  exec(text) {
    // These settings are managed by Cloudflare and not allowed here
    let q = String(text).replace(/PRAGMA\s+(journal_mode|busy_timeout)\s*=\s*\w+\s*;?/gi, '');
    const tx = /\bBEGIN\s*;/i.test(q);
    q = q.replace(/\bBEGIN\s*;/gi, '').replace(/\bCOMMIT\s*;/gi, '');
    if (!q.trim()) return;
    const run = () => { try { this.sql.exec(q); } catch (e) { throw sqlErr(e); } };
    if (tx) this.storage.transactionSync(run); else run();
  }
  prepare(sql) { return new Statement(this, sql); }
}

module.exports = { DatabaseSync };

// Cloudflare: a small stand-in for Express, so server.js runs unchanged inside a Cloudflare Worker.
// Covers only what server.js uses: app.use/get/post/put/delete, Router(), json(), urlencoded(), static(),
// and req/res helpers (params, query, body, get, ip, status, json, send, set, append, redirect, sendFile, end).
const path = require('path');
const fs = require('fs');

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', gif: 'image/gif', ico: 'image/x-icon', txt: 'text/plain; charset=utf-8' };
const typeOf = (p) => TYPES[String(p).split('.').pop().toLowerCase()] || 'application/octet-stream';
const bytes = (v) => { const m = /^(\d+(?:\.\d+)?)\s*(kb|mb|b)?$/i.exec(String(v)); if (!m) return 100 * 1024; return Math.floor(Number(m[1]) * ({ kb: 1024, mb: 1024 * 1024 }[(m[2] || 'b').toLowerCase()] || 1)); };

const safeDecode = (p) => { try { return decodeURI(p); } catch { return p; } };

function compile(route) {
  const keys = [];
  const re = route.replace(/[.+*?^${}()|[\]\\]/g, '\\$&').replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; });
  return { re: new RegExp('^' + re + '/?$'), keys };
}

class Router {
  constructor() { this.stack = []; }
  use(a, ...fns) {
    if (typeof a === 'string') for (const fn of fns) this.stack.push({ prefix: a.replace(/\/$/, ''), fn });
    else for (const fn of [a, ...fns]) this.stack.push({ prefix: '', fn });
    return this;
  }
  _route(method, route, fns) { const c = compile(route); for (const fn of fns) this.stack.push({ method, ...c, fn }); return this; }
  get(route, ...fns) { return fns.length ? this._route('GET', route, fns) : undefined; }
  post(route, ...fns) { return this._route('POST', route, fns); }
  put(route, ...fns) { return this._route('PUT', route, fns); }
  delete(route, ...fns) { return this._route('DELETE', route, fns); }
  patch(route, ...fns) { return this._route('PATCH', route, fns); }
  set() {} disable() {} enable() {}
  // Runs the middleware chain the same way Express does; `out(err)` is called when nothing answered.
  handle(req, res, out) {
    let i = 0;
    const next = (err) => {
      if (res.ended) return;
      while (i < this.stack.length) {
        const L = this.stack[i++];
        let params = null;
        if (L.re) {
          if (L.method !== req.method && !(L.method === 'GET' && req.method === 'HEAD')) continue;
          const m = L.re.exec(req.path);
          if (!m) continue;
          params = {};
          L.keys.forEach((k, n) => { try { params[k] = decodeURIComponent(m[n + 1]); } catch { params[k] = m[n + 1]; } });
        } else if (L.prefix && !(req.path === L.prefix || req.path.startsWith(L.prefix + '/'))) continue;
        const isErr = L.fn.length === 4;
        if (!!err !== isErr) continue;
        if (params) req.params = params;
        try {
          if (L.fn instanceof Router) {
            const saved = req.path;
            req.path = saved.slice(L.prefix.length) || '/';
            L.fn.handle(req, res, (e) => { req.path = saved; next(e); });
          } else if (L.prefix) { // mounted middleware sees the path without the mount prefix (like Express)
            const saved = req.path;
            req.path = saved.slice(L.prefix.length) || '/';
            const back = (e) => { req.path = saved; next(e); };
            const r = err ? L.fn(err, req, res, back) : L.fn(req, res, back);
            if (r && typeof r.then === 'function') r.catch(back);
          } else {
            const r = err ? L.fn(err, req, res, next) : L.fn(req, res, next);
            if (r && typeof r.then === 'function') r.catch(next);
          }
        } catch (e) { next(e); }
        return;
      }
      out(err);
    };
    next();
  }
}

class Res {
  constructor(req, done) { this.req = req; this.done = done; this.statusCode = 200; this.headers = new Headers(); this.ended = false; }
  get headersSent() { return this.ended; }
  status(c) { this.statusCode = c; return this; }
  set(k, v) { if (typeof k === 'object') for (const [a, b] of Object.entries(k)) this.headers.set(a, b); else this.headers.set(k, v); return this; }
  get(k) { return this.headers.get(k); }
  append(k, v) { this.headers.append(k, v); return this; }
  end(body) {
    if (this.ended) return this;
    this.ended = true;
    const noBody = this.req.method === 'HEAD' || [204, 304].includes(this.statusCode);
    this.done(new Response(noBody ? null : body ?? null, { status: this.statusCode, headers: this.headers }));
    return this;
  }
  json(obj) { this.headers.set('Content-Type', 'application/json; charset=utf-8'); return this.end(JSON.stringify(obj)); }
  send(body) {
    if (typeof body === 'string') { if (!this.headers.has('Content-Type')) this.headers.set('Content-Type', 'text/html; charset=utf-8'); return this.end(body); }
    if (body instanceof Uint8Array) { if (!this.headers.has('Content-Type')) this.headers.set('Content-Type', 'application/octet-stream'); return this.end(body); }
    if (body && typeof body === 'object') return this.json(body);
    return this.end(body);
  }
  redirect(a, b) { const [code, url] = typeof a === 'number' ? [a, b] : [302, a]; this.statusCode = code; this.headers.set('Location', url); return this.end(); }
  sendFile(p) {
    if (fs.existsSync(p)) {
      if (!this.headers.has('Content-Type')) this.headers.set('Content-Type', typeOf(p));
      return this.end(fs.readFileSync(p));
    }
    // Files of the website itself (public/) are served by Cloudflare's static assets
    const pub = String(p).split('/public/')[1];
    const assets = globalThis.__CF?.env?.ASSETS;
    if (pub && assets) {
      assets.fetch(new URL('/' + pub, this.req.url)).then((r) => {
        if (this.ended) return;
        this.ended = true;
        const h = new Headers(r.headers);
        for (const [k, v] of this.headers) h.set(k, v);
        this.done(new Response(r.body, { status: r.status, headers: h }));
      }, () => this.status(404).end());
      return this;
    }
    return this.status(404).end();
  }
}

function express() {
  const app = new Router();
  app.listen = (port, cb) => { cb?.(); return app; };
  // Turns a Cloudflare Request into the Express-style req/res, runs the app, and returns a Response.
  app.fetch = async (request) => {
    const url = new URL(request.url);
    const headers = {};
    for (const [k, v] of request.headers) headers[k] = v;
    const raw = ['GET', 'HEAD'].includes(request.method) ? null : new Uint8Array(await request.arrayBuffer());
    const req = {
      method: request.method, url: request.url, originalUrl: url.pathname + url.search, path: safeDecode(url.pathname),
      query: Object.fromEntries(url.searchParams), params: {}, headers, raw,
      protocol: url.protocol.replace(':', ''), secure: url.protocol === 'https:', hostname: url.hostname,
      ip: headers['cf-connecting-ip'] || '127.0.0.1',
      get: (k) => (k.toLowerCase() === 'host' ? headers.host || url.host : headers[k.toLowerCase()]),
    };
    return new Promise((resolve) => {
      const res = new Res(req, resolve);
      app.handle(req, res, (err) => {
        if (res.ended) return;
        if (err) { console.error(err); res.status(500).json({ error: 'server_error' }); } else res.status(404).json({ error: 'not_found' });
      });
    });
  };
  return app;
}

express.Router = () => new Router();
express.json = (opts = {}) => {
  const max = bytes(opts.limit || '100kb');
  return (req, res, next) => {
    if (req.body === undefined) req.body = {};
    if (!req.raw?.length || !/json/i.test(req.headers['content-type'] || '')) return next();
    if (req.raw.length > max) return next(Object.assign(new Error('request entity too large'), { type: 'entity.too.large', status: 413 }));
    try { req.body = JSON.parse(new TextDecoder().decode(req.raw)); } catch { return next(Object.assign(new Error('invalid json'), { type: 'entity.parse.failed', status: 400 })); }
    next();
  };
};
express.urlencoded = (opts = {}) => {
  const max = bytes(opts.limit || '100kb');
  return (req, res, next) => {
    if (!/x-www-form-urlencoded/i.test(req.headers['content-type'] || '') || !req.raw?.length) return next();
    if (req.raw.length > max) return next(Object.assign(new Error('request entity too large'), { type: 'entity.too.large', status: 413 }));
    req.body = Object.fromEntries(new URLSearchParams(new TextDecoder().decode(req.raw)));
    next();
  };
};
// Website files (public/) come from Cloudflare's static assets; this only serves files kept in the database (uploads).
express.static = (dir, opts = {}) => (req, res, next) => {
  if (!['GET', 'HEAD'].includes(req.method) || /\/public\/?$/.test(dir)) return next();
  const rel = path.normalize(req.path).replace(/^(\.\.(\/|$))+/, '');
  if (rel.includes('..')) return next();
  const file = path.join(dir, rel);
  if (!fs.existsSync(file)) return next();
  if (opts.maxAge) {
    const d = /^(\d+)d$/.exec(String(opts.maxAge));
    res.set('Cache-Control', 'public, max-age=' + (d ? Number(d[1]) * 86400 : Math.floor(Number(opts.maxAge) / 1000)));
  }
  opts.setHeaders?.(res, file);
  res.sendFile(file);
};

module.exports = express;

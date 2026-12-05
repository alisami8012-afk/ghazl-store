// Cloudflare entry point.
// - Website files (public/) are served directly by Cloudflare (static assets).
// - Everything else (/api, /pay, /uploads) goes to ONE Durable Object called "main", which runs the same
//   server.js as the Node version, with its SQLite database stored by Cloudflare.
import { DurableObject } from 'cloudflare:workers';
import { connect } from 'cloudflare:sockets';

export class Store extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    globalThis.__CF = { sql: ctx.storage.sql, storage: ctx.storage, env, connect };
    for (const [k, v] of Object.entries(env)) if (typeof v === 'string') process.env[k] = v;
    this.app = require('../server.js');
  }
  fetch(request) {
    return this.app.fetch(request);
  }
}

export default {
  fetch(request, env) {
    return env.STORE.get(env.STORE.idFromName('main')).fetch(request);
  },
};

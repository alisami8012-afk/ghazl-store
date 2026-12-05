// Cloudflare: a small email sender (SMTP, e.g. Gmail) using Cloudflare's TCP sockets,
// standing in for `nodemailer`, which can't run in a Worker. Only createTransport().sendMail() is provided.
const enc = new TextEncoder();
const b64 = (s) => Buffer.from(String(s), 'utf8').toString('base64');
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n');
const encWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
const addr = (s) => { const m = /<([^>]+)>/.exec(s); return (m ? m[1] : s).trim(); };

function buildMessage({ from, to, subject, text, html }) {
  const boundary = 'gz_' + crypto.randomUUID().replace(/-/g, '');
  const domain = addr(from).split('@')[1] || 'localhost';
  const fromHdr = from.replace(/^"([^"]*)"/, (_, n) => `"${encWord(n)}"`);
  const head = [
    `From: ${fromHdr}`, `To: ${to}`, `Subject: ${encWord(subject)}`, `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`, 'MIME-Version: 1.0',
  ];
  const part = (type, body) => `--${boundary}\r\nContent-Type: ${type}; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(body))}`;
  const body = html
    ? `${head.join('\r\n')}\r\nContent-Type: multipart/alternative; boundary="${boundary}"\r\n\r\n${part('text/plain', text || '')}${part('text/html', html)}--${boundary}--\r\n`
    : `${head.join('\r\n')}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap76(b64(text || ''))}`;
  return body;
}

async function smtpSend(opts, msg) {
  const { connect } = globalThis.__CF;
  const local = /^(localhost|127\.0\.0\.1)$/.test(opts.host);
  let socket = connect({ hostname: opts.host, port: opts.port }, { secureTransport: opts.secure ? 'on' : local ? 'off' : 'starttls', allowHalfOpen: false });
  let reader, writer, buf = '';
  const dec = new TextDecoder();
  const bind = () => { reader = socket.readable.getReader(); writer = socket.writable.getWriter(); buf = ''; };
  const reply = async () => {
    for (;;) {
      const lines = buf.split('\r\n');
      for (let i = 0; i < lines.length - 1; i++) {
        if (/^\d{3}(?: |$)/.test(lines[i])) { buf = lines.slice(i + 1).join('\r\n'); return { code: Number(lines[i].slice(0, 3)), text: lines.slice(0, i + 1).join('\n') }; }
      }
      const { value, done } = await reader.read();
      if (done) throw new Error('SMTP connection closed');
      buf += dec.decode(value, { stream: true });
    }
  };
  const cmd = async (line, ok) => {
    if (line != null) await writer.write(enc.encode(line + '\r\n'));
    const r = await reply();
    if (!ok.includes(Math.floor(r.code / 100))) throw new Error(`SMTP ${r.code}: ${r.text.split('\n').pop().slice(4, 200)}`);
    return r;
  };
  try {
    bind();
    await cmd(null, [2]);
    let ehlo = await cmd('EHLO ghazl-store', [2]);
    if (!opts.secure && !local) {
      if (!/STARTTLS/i.test(ehlo.text)) throw new Error('SMTP server does not offer STARTTLS');
      await cmd('STARTTLS', [2]);
      reader.releaseLock(); writer.releaseLock();
      socket = socket.startTls();
      bind();
      ehlo = await cmd('EHLO ghazl-store', [2]);
    }
    if (opts.auth?.user) {
      await cmd('AUTH LOGIN', [3]);
      await cmd(b64(opts.auth.user), [3]);
      await cmd(b64(opts.auth.pass), [2]);
    }
    await cmd(`MAIL FROM:<${addr(msg.from)}>`, [2]);
    for (const rcpt of String(msg.to).split(',').map(addr).filter(Boolean)) await cmd(`RCPT TO:<${rcpt}>`, [2]);
    await cmd('DATA', [3]);
    const data = buildMessage(msg).replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..');
    await cmd(data + '\r\n.', [2]);
    await writer.write(enc.encode('QUIT\r\n')).catch(() => {});
    return { accepted: true };
  } finally {
    // Shut both directions down properly, otherwise later connections from the same server can fail
    await reader?.cancel().catch(() => {});
    await writer?.close().catch(() => {});
    await socket.close().catch(() => {});
  }
}

function createTransport(opts) {
  const timeout = opts.connectionTimeout || 20000;
  return {
    sendMail: (msg) => Promise.race([
      smtpSend(opts, msg),
      new Promise((_, rej) => setTimeout(() => rej(new Error('SMTP timeout')), timeout)),
    ]),
  };
}

module.exports = { createTransport };

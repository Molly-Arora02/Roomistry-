import worker from './_worker.mjs';

export default async function handler(req, res) {
  try {
    const protoHeader = req.headers['x-forwarded-proto'];
    const hostHeader = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
    const host = String(Array.isArray(hostHeader) ? hostHeader[0] : hostHeader).split(',')[0].trim();
    const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
    const proto = protoHeader
      ? String(Array.isArray(protoHeader) ? protoHeader[0] : protoHeader).split(',')[0].trim()
      : isLocal ? 'http' : 'https';

    const rawUrl = new URL(req.url || '/', `${proto}://${host}`);
    const rewrittenPath = rawUrl.searchParams.get('__roomistry_path');
    if (rewrittenPath !== null) {
      rawUrl.searchParams.delete('__roomistry_path');
      rawUrl.pathname = '/api/' + rewrittenPath.replace(/^\/+/, '');
    }

    const method = req.method || 'GET';
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      if (Array.isArray(v)) {
        for (const item of v) headers.append(k, item);
      } else {
        headers.set(k, v);
      }
    }

    let body;
    if (!['GET', 'HEAD'].includes(method)) {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      body = Buffer.concat(chunks);
    }

    const request = new Request(rawUrl.toString(), { method, headers, body });
    // Enforce Firebase backend on Vercel; never fall back to legacy platform-header auth.
    const env = {
      ...process.env,
      ROOMISTRY_BACKEND: process.env.ROOMISTRY_BACKEND || 'firebase',
    };
    const response = await worker.fetch(request, env);

    res.statusCode = response.status;
    for (const [k, v] of response.headers.entries()) {
      if (k.toLowerCase() !== 'set-cookie') res.setHeader(k, v);
    }
    const cookies = response.headers.getSetCookie?.() || [];
    if (cookies.length) res.setHeader('set-cookie', cookies);
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.statusCode = 500;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: 'Unable to complete request. Please try again.' }));
  }
}

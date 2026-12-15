import {createServer} from 'node:http';
import {isIPv4} from 'node:net';
import {createServer as createHttpsServer} from 'node:https';
import {readFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const port = process.env.GDAP_PREVIEW_PORT === undefined
  ? 4174
  : Number(process.env.GDAP_PREVIEW_PORT);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('GDAP_PREVIEW_PORT must be an integer from 1 to 65535.');
}
const host = process.env.GDAP_PREVIEW_HOST || 'localhost';
if (host !== 'localhost' && !isIPv4(host)) {
  throw new Error('GDAP_PREVIEW_HOST must be localhost or an IPv4 address.');
}
const listenHost = host === 'localhost' ? '127.0.0.1' : host;
const tlsCertPath = process.env.GDAP_PREVIEW_TLS_CERT;
const tlsKeyPath = process.env.GDAP_PREVIEW_TLS_KEY;
if (Boolean(tlsCertPath) !== Boolean(tlsKeyPath)) {
  throw new Error('GDAP_PREVIEW_TLS_CERT and GDAP_PREVIEW_TLS_KEY must be set together.');
}
if (host !== 'localhost' && !tlsCertPath) {
  throw new Error('LAN preview requires a trusted TLS certificate and private key.');
}
const tlsOptions = tlsCertPath
  ? {
      cert: await readFile(tlsCertPath),
      key: await readFile(tlsKeyPath)
    }
  : null;
const localOrigin = `${tlsOptions ? 'https' : 'http'}://${host}:${port}`;
const loopbackHosts = host === 'localhost' ? ['localhost', '127.0.0.1'] : [host];
const allowedHosts = new Set(loopbackHosts.map(loopbackHost => `${loopbackHost}:${port}`));
const allowedOrigins = new Set(loopbackHosts.map(loopbackHost => `${tlsOptions ? 'https' : 'http'}://${loopbackHost}:${port}`));
const apiPath = '/functions/v1/gdap-compatible';
const voiceRoomsPath = '/functions/v1/gdap-voice-rooms';
const siteRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../site/dist');
const configPath = path.join(siteRoot, 'config.js');
const contentTypes = {
  '.apk': 'application/vnd.android.package-archive',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
  '.webp': 'image/webp'
};

const configText = await readFile(configPath, 'utf8');
const rpcMatch = configText.match(/\brpcUrl\s*:\s*(['"])([^'"]+)\1/);
if (!rpcMatch) throw new Error('RPC URL is missing from site/dist/config.js.');

const upstream = new URL(rpcMatch[2]);
if (upstream.protocol !== 'https:' ||
    !upstream.hostname.endsWith('.supabase.co') ||
    upstream.pathname !== apiPath) {
  throw new Error('The configured RPC URL is not an allowed Supabase endpoint.');
}

const voiceRoomsUpstream = new URL(upstream);
voiceRoomsUpstream.pathname = voiceRoomsPath;
const apiEndpoints = new Map([
  [apiPath, upstream],
  [voiceRoomsPath, voiceRoomsUpstream]
]);

function send(res, status, body, contentType) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'Content-Type': contentType
  });
  res.end(body);
}

const handleRequest = async (req, res) => {
  try {
    const url = new URL(req.url, localOrigin);
    const endpoint = apiEndpoints.get(url.pathname);
    if (endpoint) {
      if (!allowedHosts.has(req.headers.host) ||
          !allowedOrigins.has(req.headers.origin)) {
        send(res, 403, 'Forbidden', 'text/plain; charset=utf-8');
        return;
      }

      if (req.method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Headers': 'content-type,authorization',
          'Access-Control-Allow-Methods': 'POST,OPTIONS',
          'Access-Control-Allow-Origin': req.headers.origin,
          'Cache-Control': 'no-store'
        });
        res.end();
        return;
      }
      if (req.method !== 'POST') {
        send(res, 405, 'Method not allowed', 'text/plain; charset=utf-8');
        return;
      }

      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 20_000_000) {
          send(res, 413, 'Request too large', 'text/plain; charset=utf-8');
          return;
        }
        chunks.push(chunk);
      }

      const headers = {};
      for (const [name, value] of Object.entries(req.headers)) {
        if (!['accept-encoding', 'connection', 'content-length', 'host', 'origin'].includes(name)) {
          headers[name] = value;
        }
      }

      let response;
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body: Buffer.concat(chunks),
          signal: AbortSignal.timeout(45_000)
        });
      } catch {
        send(res, 502, JSON.stringify({
          ok: false,
          error: {
            code: 'LOCAL_BACKEND_UNAVAILABLE',
            message: 'Backend Supabase tidak dapat dijangkau dari server pratinjau lokal.'
          }
        }), 'application/json; charset=utf-8');
        return;
      }

      send(
        res,
        response.status,
        Buffer.from(await response.arrayBuffer()),
        response.headers.get('content-type') || 'application/json; charset=utf-8'
      );
      return;
    }

    if (!allowedHosts.has(req.headers.host) ||
        (req.method !== 'GET' && req.method !== 'HEAD')) {
      send(res, 405, 'Method not allowed', 'text/plain; charset=utf-8');
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      send(res, 400, 'Invalid path', 'text/plain; charset=utf-8');
      return;
    }

    let file = path.resolve(siteRoot, `.${pathname}`);
    if (file !== siteRoot && !file.startsWith(`${siteRoot}${path.sep}`)) {
      send(res, 403, 'Forbidden', 'text/plain; charset=utf-8');
      return;
    }

    if ((await stat(file)).isDirectory()) file = path.join(file, 'index.html');
    const requestOrigin = `${tlsOptions ? 'https' : 'http'}://${req.headers.host}`;
    const requestConfig = configText.replace(rpcMatch[0], `rpcUrl:'${requestOrigin}${apiPath}'`);
    let body = file === configPath ? Buffer.from(requestConfig) : await readFile(file);
    if (path.basename(file) === 'index.html') {
      body = Buffer.from(body.toString('utf8').replace(
        'src="./config.js"',
        `src="./config.js?local-preview=${Date.now()}"`
      ));
    }
    const type = contentTypes[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Cache-Control': file === configPath ? 'no-store' : 'no-cache',
      'Content-Length': body.length,
      'Content-Type': type
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (error) {
    const missing = error?.code === 'ENOENT';
    send(res, missing ? 404 : 500, missing ? 'Not found' : 'Local preview server error',
      'text/plain; charset=utf-8');
    if (!missing) console.error('Local preview request failed:', error.message);
  }
};

const server = tlsOptions
  ? createHttpsServer(tlsOptions, handleRequest)
  : createServer(handleRequest);

server.on('error', error => {
  console.error(`Could not start local preview on ${localOrigin}:`, error.message);
  process.exitCode = 1;
});

server.listen(port, listenHost, () => {
  console.log(`GDAP local preview ready at ${localOrigin}/`);
});

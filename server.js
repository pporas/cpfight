import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { handleRequest } from './api.js';

// 로컬 실행용 서버. 배포는 worker.js가 담당한다.
const ROOT = join(import.meta.dirname, 'public');
const ENV_FILE = join(import.meta.dirname, '.env');
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
const PORT = Number(process.env.PORT) || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
};

async function serveFile(res, pathname) {
  try {
    const path = decodeURIComponent(pathname === '/' ? '/index' : pathname);
    // Cloudflare처럼 확장자 없는 주소는 .html로 찾는다.
    const file = join(ROOT, extname(path) ? path : `${path}.html`);
    if (!file.startsWith(ROOT + sep)) throw new Error('forbidden');
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (!/^\/(api|auth)\//.test(url.pathname)) return await serveFile(res, url.pathname);
    const request = new Request(url, { method: req.method, headers: { Cookie: req.headers.cookie ?? '' } });
    const response = await handleRequest(request, process.env);
    res.writeHead(response.status, {
      ...Object.fromEntries(response.headers),
      'set-cookie': response.headers.getSetCookie(),
    }).end(await response.text());
  } catch (err) {
    console.error(err);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

server.on('error', (err) => {
  console.error(err.code === 'EADDRINUSE'
    ? `포트 ${PORT}이(가) 이미 사용 중입니다. PORT=다른번호 로 실행해주세요.` : err);
  process.exit(1);
});
// 스트리머 PC에서만 접속할 수 있도록 로컬 주소에만 연다.
server.listen(PORT, '127.0.0.1', () => {
  console.log(`까마귀 vs 비둘기 → http://localhost:${PORT}`);
});

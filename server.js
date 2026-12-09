import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { handleSession } from './api.js';

// 로컬 실행용 서버. 배포는 worker.js가 담당한다.
const ROOT = join(import.meta.dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
};

async function serveFile(res, pathname) {
  try {
    const file = join(ROOT, decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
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
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/api/session') return serveFile(res, url.pathname);
  const response = await handleSession(url);
  res.writeHead(response.status, Object.fromEntries(response.headers)).end(await response.text());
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

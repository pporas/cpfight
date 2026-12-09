import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';
import { watchChat } from './chzzk.js';

const ROOT = import.meta.dirname;
const PORT = Number(process.env.PORT) || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
};

function streamChat(req, res, channelId) {
  if (!/^[0-9a-f]{32}$/.test(channelId ?? '')) {
    res.writeHead(400).end('잘못된 채널 ID');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const stop = watchChat(channelId, {
    onStatus: (status) => send('status', status),
    onChat: (chat) => send('chat', chat),
  });
  const keepAlive = setInterval(() => res.write(': ping\n\n'), 15_000);
  res.on('close', () => {
    clearInterval(keepAlive);
    stop();
  });
}

async function serveFile(res, pathname) {
  const dir = pathname.startsWith('/image/') ? ROOT : join(ROOT, 'public');
  const allowed = pathname.startsWith('/image/') ? join(ROOT, 'image') : dir;
  try {
    const file = join(dir, decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(allowed + sep)) throw new Error('forbidden');
    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-cache',
    }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/chat') streamChat(req, res, url.searchParams.get('channel'));
  else serveFile(res, url.pathname);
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

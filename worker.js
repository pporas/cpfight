import { handleSession } from './api.js';

// 정적 파일(public/)은 Cloudflare가 먼저 처리하고, 나머지 요청만 여기로 온다.
export default {
  fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/api/session' && request.method === 'GET') return handleSession(url);
    return new Response('Not found', { status: 404 });
  },
};

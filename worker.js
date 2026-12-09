import { handleRequest } from './api.js';

// 정적 파일(public/)은 Cloudflare가 먼저 처리하고, 나머지 요청만 여기로 온다.
export default { fetch: handleRequest };

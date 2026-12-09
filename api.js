// 브라우저가 CORS 때문에 직접 부를 수 없는 치지직 API를 대신 호출한다.
// Cloudflare Worker(worker.js)와 로컬 서버(server.js)가 함께 쓴다.
import { handleOfficial, isConfigured } from './official.js';

const HEADERS = { 'User-Agent': 'Mozilla/5.0' };

const json = (body, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

async function getContent(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.content) {
    throw new Error(body?.message || `치지직 응답 오류 (${res.status})`);
  }
  return body.content;
}

/** GET /api/session?channel=ID → { cid, accessToken, channelName, live } 또는 { error } */
async function handleSession(url) {
  const channelId = url.searchParams.get('channel') ?? '';
  if (!/^[0-9a-f]{32}$/.test(channelId)) return json({ error: '잘못된 채널 ID입니다.' }, 400);
  try {
    const [channel, live] = await Promise.all([
      getContent(`https://api.chzzk.naver.com/service/v1/channels/${channelId}`),
      getContent(`https://api.chzzk.naver.com/polling/v2/channels/${channelId}/live-status`),
    ]);
    if (!channel.channelId) return json({ error: '채널을 찾을 수 없습니다. 주소를 확인해주세요.' }, 404);
    const cid = live.chatChannelId;
    if (!cid) {
      return json({ error: '채팅방을 열 수 없습니다. 방송 중인지, 연령 제한 방송이 아닌지 확인해주세요.' }, 409);
    }
    const { accessToken } = await getContent(
      `https://comm-api.game.naver.com/nng_main/v1/chats/access-token?channelId=${cid}&chatType=STREAMING`);
    return json({ cid, accessToken, channelName: channel.channelName, live: live.status === 'OPEN' });
  } catch (err) {
    return json({ error: err.message }, 502);
  }
}

/** 정적 파일이 아닌 모든 요청을 처리한다. env에는 CHZZK_CLIENT_ID, CHZZK_CLIENT_SECRET이 들어온다. */
export async function handleRequest(request, env) {
  const url = new URL(request.url);
  if (request.method === 'GET' && url.pathname === '/api/config') return json({ official: isConfigured(env) });
  if (request.method === 'GET' && url.pathname === '/api/session') return handleSession(url);
  return (await handleOfficial(request, env, url)) ?? new Response('Not found', { status: 404 });
}

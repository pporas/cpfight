// 치지직 채팅 읽기. 채팅 서버에는 브라우저가 직접 접속하고, 접속 정보만 게임 서버에서 받는다.
//  - watchOfficialChat: 공식 Open API. 로그인한 스트리머 본인의 채널.
//  - watchChannelChat: 로그인 없이 채널 ID로 읽는 비공식 웹 채팅 프로토콜.

const ANONYMOUS = '익명의 비둘기';
// 스트리머 본인은 까마귀 팀이므로 채팅으로는 참가할 수 없다.
const isStreamer = (profile) => profile?.userRoleCode === 'streamer';

async function request(path, method = 'GET') {
  const res = await fetch(path, { method });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    throw Object.assign(new Error(body?.error ?? `게임 서버 오류 (${res.status})`), { status: res.status });
  }
  return body;
}

/**
 * 채팅에 접속하고 끊기면 재접속한다. 반환값을 호출하면 종료한다.
 *
 * open(link)은 WebSocket을 만들어 돌려준다. 준비되면 link.ready(info), 문제가 생기면 link.fail(message)를
 * 부르고, 반복 작업은 link.every로 등록한다. 소켓이 바뀌면 이전 link의 호출은 무시된다.
 * onStatus({ state: 'connecting' | 'connected' | 'error' | 'login', message?, channelName?, live? })
 */
function keepConnected(open, onStatus) {
  let current = null;
  let retries = 0;
  let retryTimer;

  function connect() {
    const timers = [];
    let socket = null;
    const link = {
      get active() { return current === link; },
      every: (ms, fn) => timers.push(setInterval(fn, ms)),
      ready(info) {
        if (!link.active) return;
        clearTimeout(openTimer);
        retries = 0;
        onStatus({ state: 'connected', ...info });
      },
      fail(message, state = 'error') {
        if (!link.active) return;
        link.close();
        onStatus({ state, message });
        if (state === 'error') retryTimer = setTimeout(connect, Math.min(1000 * 2 ** retries++, 15_000));
      },
      close() {
        current = null;
        clearTimeout(openTimer);
        timers.forEach(clearInterval);
        socket?.close();
      },
    };
    const openTimer = setTimeout(() => link.fail('채팅 서버가 응답하지 않습니다.'), 25_000);
    current = link;
    onStatus({ state: 'connecting' });
    open(link).then((ws) => {
      socket = ws;
      if (!link.active) return ws.close();
      ws.onclose = () => link.fail('채팅 연결이 끊어져 다시 연결합니다.');
    }, (err) => link.fail(err.message, err.status === 401 ? 'login' : 'error'));
  }

  connect();
  return () => {
    clearTimeout(retryTimer);
    current?.close();
  };
}

/* ---------- 공식 Open API (Socket.IO 2.x) ---------- */

/** Socket.IO 이벤트 프레임(42["이벤트", 데이터])을 해석한다. 데이터는 JSON 문자열로 오기도 한다. */
export function parseSocketEvent(frame) {
  if (!frame.startsWith('42')) return null;
  try {
    const [name, data] = JSON.parse(frame.slice(2));
    return { name, data: typeof data === 'string' && /^\s*\{/.test(data) ? JSON.parse(data) : data };
  } catch {
    return null;
  }
}

export function parseOfficialChat(data) {
  if (isStreamer(data.profile) || data.senderChannelId === data.channelId) return null;
  return { uid: data.senderChannelId, nick: data.profile?.nickname || ANONYMOUS, text: String(data.content ?? '') };
}

export function watchOfficialChat({ onStatus, onChat }) {
  return keepConnected(async (link) => {
    const { url, channelName } = await request('/api/official/session', 'POST');
    const target = new URL(url);
    target.protocol = target.protocol === 'http:' ? 'ws:' : 'wss:';
    target.pathname = '/socket.io/';
    target.searchParams.set('EIO', '3');
    target.searchParams.set('transport', 'websocket');
    const ws = new WebSocket(target);

    ws.onmessage = async ({ data: frame }) => {
      if (!link.active) return;
      if (frame[0] === '0') { // 연결 정보. 이 버전은 클라이언트가 ping을 보낸다.
        const { pingInterval = 25_000 } = JSON.parse(frame.slice(1));
        link.every(pingInterval, () => { if (ws.readyState === WebSocket.OPEN) ws.send('2'); });
        return;
      }
      if (frame === '41') return link.fail('치지직이 채팅 연결을 종료했습니다.');
      const event = parseSocketEvent(frame);
      if (event?.name === 'CHAT') {
        const chat = parseOfficialChat(event.data);
        if (chat) onChat(chat);
      } else if (event?.name === 'error') {
        link.fail(`채팅 접속이 거부되었습니다. (${event.data})`);
      } else if (event?.name === 'SYSTEM') {
        const { type, data } = event.data;
        if (type === 'connected') {
          try {
            await request(`/api/official/subscribe?sessionKey=${encodeURIComponent(data.sessionKey)}`, 'POST');
          } catch (err) {
            link.fail(err.message, err.status === 401 ? 'login' : 'error');
          }
        } else if (type === 'subscribed' && data.eventType === 'CHAT') {
          link.ready({ channelName, live: true });
        } else if (type === 'revoked') {
          link.fail('채팅 권한이 취소되었습니다. 다시 로그인해주세요.', 'login');
        }
      }
    };
    return ws;
  }, onStatus);
}

/* ---------- 채널 ID로 읽기 (비공식) ---------- */

const CMD = { PING: 0, PONG: 10000, CONNECT: 100, CONNECTED: 10100, CHAT: 93101 };
const TEXT_MESSAGE = 1;

/** 채팅 패킷을 게임에서 쓰는 형태로 변환한다. 일반 시청자 채팅만 남긴다. */
export function parseChats(packet) {
  if (packet.cmd !== CMD.CHAT || !Array.isArray(packet.bdy)) return [];
  const chats = [];
  for (const m of packet.bdy) {
    if (m.msgTypeCode !== TEXT_MESSAGE || m.msgStatusType === 'HIDDEN') continue;
    let profile = null;
    try { profile = JSON.parse(m.profile); } catch { /* 익명 등 프로필 없음 */ }
    if (isStreamer(profile)) continue;
    chats.push({ uid: m.uid, nick: profile?.nickname || ANONYMOUS, text: String(m.msg ?? '') });
  }
  return chats;
}

export function watchChannelChat(channelId, { onStatus, onChat }) {
  const getSession = () => request(`/api/session?channel=${channelId}`);
  return keepConnected(async (link) => {
    const { cid, accessToken, channelName, live } = await getSession();
    const ws = new WebSocket('wss://kr-ss1.chat.naver.com/chat');
    const send = (packet) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ ver: '3', ...packet }));
    };
    ws.onopen = () => send({
      cmd: CMD.CONNECT, svcid: 'game', cid, tid: 1,
      bdy: { uid: null, devType: 2001, accTkn: accessToken, auth: 'READ' },
    });
    ws.onmessage = ({ data }) => {
      if (!link.active) return;
      let packet;
      try { packet = JSON.parse(data); } catch { return; }
      if (packet.cmd === CMD.PING) return send({ cmd: CMD.PONG });
      if (packet.cmd === CMD.CONNECTED) {
        if (packet.retCode !== 0) return link.fail(packet.retMsg || '채팅 접속이 거부되었습니다.');
        link.every(20_000, () => send({ cmd: CMD.PING }));
        // 방송을 새로 켜면 채팅방 ID가 바뀔 수 있다.
        link.every(60_000, async () => {
          const now = await getSession().catch(() => null);
          if (now && now.cid !== cid) link.fail('채팅방이 바뀌어 다시 연결합니다.');
        });
        return link.ready({ channelName, live });
      }
      for (const chat of parseChats(packet)) onChat(chat);
    };
    return ws;
  }, onStatus);
}

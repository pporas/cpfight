// 치지직 채팅 읽기 전용 클라이언트 (로그인 불필요, 비공식 웹 채팅 프로토콜).
const HEADERS = { 'User-Agent': 'Mozilla/5.0' };
const CMD = { PING: 0, PONG: 10000, CONNECT: 100, CONNECTED: 10100, CHAT: 93101 };
const TEXT_MESSAGE = 1;

async function getContent(url) {
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(10_000) });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.content) {
    throw new Error(body?.message || `치지직 응답 오류 (${res.status})`);
  }
  return body.content;
}

const getLiveStatus = (channelId) =>
  getContent(`https://api.chzzk.naver.com/polling/v2/channels/${channelId}/live-status`);

/** 치지직 채팅 패킷을 게임에서 쓰는 형태로 변환한다. 일반 시청자 채팅만 남긴다. */
export function parseChats(packet) {
  if (packet.cmd !== CMD.CHAT || !Array.isArray(packet.bdy)) return [];
  const chats = [];
  for (const m of packet.bdy) {
    if (m.msgTypeCode !== TEXT_MESSAGE || m.msgStatusType === 'HIDDEN') continue;
    let profile = null;
    try { profile = JSON.parse(m.profile); } catch { /* 익명 등 프로필 없음 */ }
    // 스트리머 본인은 까마귀 팀이므로 채팅으로는 참가할 수 없다.
    if (profile?.userRoleCode === 'streamer') continue;
    chats.push({ uid: m.uid, nick: profile?.nickname || '익명의 비둘기', text: String(m.msg ?? '') });
  }
  return chats;
}

/**
 * 채널 채팅에 접속하고 끊기면 재접속한다. 반환값을 호출하면 종료한다.
 * onStatus({ state: 'connecting' | 'connected' | 'error', message?, channelName?, live? })
 */
export function watchChat(channelId, { onStatus, onChat }) {
  let stopped = false;
  let ws = null;
  let retryTimer, pingTimer, pollTimer, openTimer;
  let retries = 0;

  const clearTimers = () => {
    clearTimeout(retryTimer);
    clearTimeout(openTimer);
    clearInterval(pingTimer);
    clearInterval(pollTimer);
  };

  function retry(message) {
    if (stopped) return;
    clearTimers();
    const old = ws;
    ws = null;
    old?.close();
    onStatus({ state: 'error', message });
    retryTimer = setTimeout(connect, Math.min(1000 * 2 ** retries++, 15_000));
  }

  async function connect() {
    if (stopped) return;
    onStatus({ state: 'connecting' });
    try {
      const [channel, live] = await Promise.all([
        getContent(`https://api.chzzk.naver.com/service/v1/channels/${channelId}`),
        getLiveStatus(channelId),
      ]);
      if (!channel.channelId) throw new Error('채널을 찾을 수 없습니다. 주소를 확인해주세요.');
      const cid = live.chatChannelId;
      if (!cid) throw new Error('채팅방을 열 수 없습니다. 방송 중인지, 연령 제한 방송이 아닌지 확인해주세요.');
      const { accessToken } = await getContent(
        `https://comm-api.game.naver.com/nng_main/v1/chats/access-token?channelId=${cid}&chatType=STREAMING`);
      if (stopped) return;
      openSocket({ cid, accessToken, channelName: channel.channelName, live: live.status === 'OPEN' });
    } catch (err) {
      retry(err.message);
    }
  }

  function openSocket({ cid, accessToken, channelName, live }) {
    const socket = new WebSocket('wss://kr-ss1.chat.naver.com/chat');
    ws = socket;
    const send = (packet) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ ver: '3', ...packet }));
    };
    openTimer = setTimeout(() => retry('채팅 서버가 응답하지 않습니다.'), 10_000);

    socket.onopen = () => send({
      cmd: CMD.CONNECT, svcid: 'game', cid, tid: 1,
      bdy: { uid: null, devType: 2001, accTkn: accessToken, auth: 'READ' },
    });
    socket.onmessage = ({ data }) => {
      if (ws !== socket) return;
      let packet;
      try { packet = JSON.parse(data); } catch { return; }
      if (packet.cmd === CMD.PING) return send({ cmd: CMD.PONG });
      if (packet.cmd === CMD.CONNECTED) {
        if (packet.retCode !== 0) return retry(packet.retMsg || '채팅 접속이 거부되었습니다.');
        clearTimeout(openTimer);
        retries = 0;
        pingTimer = setInterval(() => send({ cmd: CMD.PING }), 20_000);
        // 방송을 새로 켜면 채팅방 ID가 바뀔 수 있다.
        pollTimer = setInterval(async () => {
          const now = await getLiveStatus(channelId).catch(() => null);
          if (ws === socket && now?.chatChannelId && now.chatChannelId !== cid) {
            retry('채팅방이 바뀌어 다시 연결합니다.');
          }
        }, 30_000);
        return onStatus({ state: 'connected', channelName, live });
      }
      for (const chat of parseChats(packet)) onChat(chat);
    };
    socket.onclose = () => { if (ws === socket) retry('채팅 연결이 끊어져 다시 연결합니다.'); };
    socket.onerror = () => {}; // 이어서 close가 발생한다.
  }

  connect();
  return () => {
    stopped = true;
    clearTimers();
    ws?.close();
  };
}

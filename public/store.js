// 브라우저에 저장하는 설정. 로그인 페이지와 게임 페이지가 함께 쓴다.
const KEY = 'cpfight';

export function loadSettings() {
  try { return JSON.parse(localStorage.getItem(KEY)) ?? {}; } catch { return {}; }
}

export function updateSettings(changes) {
  localStorage.setItem(KEY, JSON.stringify({ ...loadSettings(), ...changes }));
}

/** 채널 주소나 ID에서 32자리 채널 ID를 찾는다. */
export const findChannelId = (text = '') => text.toLowerCase().match(/[0-9a-f]{32}/)?.[0];

/** 서버에 치지직 API 키가 설정되어 있는지 확인한다. */
export async function isOfficial() {
  const res = await fetch('/api/config');
  if (!res.ok) throw new Error(`게임 서버 오류 (${res.status})`);
  return (await res.json()).official;
}

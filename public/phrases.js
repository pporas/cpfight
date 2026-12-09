import { normalize } from './round.js';

const MAX_LENGTH = 100; // 치지직 채팅 한 번에 칠 수 있는 길이

export function parsePhrases(text) {
  const lines = text.split('\n').map(normalize);
  return [...new Set(lines)].filter((line) => line && !line.startsWith('#') && line.length <= MAX_LENGTH);
}

/** 문구는 phrases.txt에서 수정한다. */
export async function loadPhrases() {
  const res = await fetch('/phrases.txt', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`phrases.txt를 읽지 못했습니다. (${res.status})`);
  return parsePhrases(await res.text());
}

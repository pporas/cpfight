// 캐릭터 대사. 내용은 lines.txt에서 수정한다.
const BIRDS = { 까마귀: 'crow', 비둘기: 'pigeon' };
const SITUATIONS = {
  인사: 'hello', 준비: 'ready', 득점: 'win', 실점: 'lose', 무승부: 'draw', 최종승리: 'champion', 최종패배: 'defeated',
};

/** "[까마귀 인사]" 같은 머리줄 아래의 줄들을 { crow: { hello: [...] } } 형태로 읽는다. 모르는 머리줄 아래는 건너뛴다. */
export function parseLines(text) {
  const lines = { crow: {}, pigeon: {} };
  let list = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const head = line.match(/^\[\s*(\S+)\s+(.+?)\s*\]$/);
    if (head) {
      const bird = BIRDS[head[1]];
      const situation = SITUATIONS[head[2].replace(/\s/g, '')];
      list = bird && situation ? (lines[bird][situation] ??= []) : null;
    } else {
      list?.push(line);
    }
  }
  return lines;
}

let loaded = { crow: {}, pigeon: {} };

export async function loadLines() {
  const res = await fetch('/lines.txt', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`lines.txt를 읽지 못했습니다. (${res.status})`);
  loaded = parseLines(await res.text());
}

/** 상황에 맞는 대사 하나를 무작위로 고른다. {닉네임}은 vars.nick으로 바뀐다. */
export function pickLine(bird, situation, vars = {}) {
  const list = loaded[bird]?.[situation];
  if (!list?.length) return '';
  const line = list[Math.floor(Math.random() * list.length)];
  return line.replaceAll('{닉네임}', vars.nick ?? '');
}

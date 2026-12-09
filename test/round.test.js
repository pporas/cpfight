import test from 'node:test';
import assert from 'node:assert/strict';
import { createRound } from '../public/round.js';
import { parsePhrases } from '../public/phrases.js';
import { parseChats } from '../public/chzzk.js';

function setup(t, opts = {}) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const results = [];
  const round = createRound({
    phrase: '까마귀 날자 배 떨어진다', delayMs: 3000, limitMs: 30_000,
    now: () => Date.now(), onEnd: (r) => results.push(r), ...opts,
  });
  return { round, results, tick: (ms) => t.mock.timers.tick(ms) };
}
const right = '까마귀 날자 배 떨어진다';
const viewer = { uid: 'u1', nick: '구구', text: right };

test('스트리머 제출은 딜레이가 지나야 득점', (t) => {
  const { round, results, tick } = setup(t);
  tick(5000);
  assert.equal(round.submit(right), 'accepted');
  tick(2999);
  assert.equal(results.length, 0);
  tick(1);
  assert.deepEqual(results, [{ winner: 'crow', timeMs: 5000 }]);
  round.chat(viewer);
  assert.equal(results.length, 1);
});

test('딜레이 안에 도착한 시청자 정답이 이긴다', (t) => {
  const { round, results, tick } = setup(t);
  tick(5000);
  round.submit(right);
  tick(2500);
  round.chat(viewer);
  tick(60_000);
  assert.deepEqual(results, [{ winner: 'pigeon', uid: 'u1', nick: '구구', timeMs: 4500 }]);
});

test('타이머가 밀려도 시각 기준으로 판정', () => {
  let time = 0;
  const results = [];
  const round = createRound({
    phrase: right, delayMs: 3000, limitMs: 30_000, now: () => time, onEnd: (r) => results.push(r),
  });
  time = 5000; round.submit(right);
  time = 8000; round.chat(viewer);
  assert.equal(results[0].winner, 'crow');
});

test('오타는 거절, 공백과 자모 분리(NFD)는 허용', (t) => {
  const { round, results } = setup(t);
  assert.equal(round.submit('까마귀 날자 배 떨어진디'), 'wrong');
  round.chat({ ...viewer, text: '까마귀' });
  assert.equal(results.length, 0);
  round.chat({ ...viewer, text: ` ${right.replace(' ', '  ')} `.normalize('NFD') });
  assert.equal(results[0].winner, 'pigeon');
});

test('제한시간: 스트리머는 바로 마감, 시청자는 딜레이만큼 더', (t) => {
  const { round, results, tick } = setup(t);
  tick(30_000);
  assert.equal(round.submit(right), 'closed');
  assert.equal(results.length, 0);
  tick(3000);
  assert.deepEqual(results, [{ winner: null }]);
});

test('취소한 라운드는 결과를 내지 않는다', (t) => {
  const { round, results, tick } = setup(t);
  round.submit(right);
  round.cancel();
  round.chat(viewer);
  tick(60_000);
  assert.equal(results.length, 0);
});

test('치지직 패킷: 스트리머, 후원, 가려진 채팅 제외', () => {
  const msg = (o, role = 'common_user') => ({
    uid: 'a', msg: 'ㅎㅇ', msgTypeCode: 1, msgStatusType: 'NORMAL',
    profile: JSON.stringify({ nickname: '구구', userRoleCode: role }), ...o,
  });
  const bdy = [msg(), msg({}, 'streamer'), msg({ msgTypeCode: 10 }), msg({ msgStatusType: 'HIDDEN' }), msg({ profile: null })];
  assert.deepEqual(parseChats({ cmd: 93101, bdy }), [
    { uid: 'a', nick: '구구', text: 'ㅎㅇ' }, { uid: 'a', nick: '익명의 비둘기', text: 'ㅎㅇ' },
  ]);
  assert.deepEqual(parseChats({ cmd: 93102, bdy }), []);
});

test('문구 파일: 주석, 빈 줄, 중복, 100자 초과 제외', () => {
  const text = `# 설명\r\n\r\n첫 문구\r\n  둘째  문구 \r\n첫 문구\r\n${'가'.repeat(101)}\r\n`;
  assert.deepEqual(parsePhrases(text), ['첫 문구', '둘째 문구']);
});

test('대사 파일: 캐릭터와 상황별로 읽고 모르는 머리줄은 건너뛴다', async () => {
  const { parseLines } = await import('../public/lines.js');
  const lines = parseLines('# 설명\n[까마귀 인사]\n안녕\n\n[비둘기 최종 승리]\n{닉네임} 최고\n[참새 인사]\n짹\n[까마귀 준비]\n');
  assert.deepEqual(lines, { crow: { hello: ['안녕'], ready: [] }, pigeon: { champion: ['{닉네임} 최고'] } });
});

test('lines.txt의 모든 머리줄을 알아듣는다', async () => {
  const { readFile } = await import('node:fs/promises');
  const { parseLines } = await import('../public/lines.js');
  const text = await readFile(new URL('../public/lines.txt', import.meta.url), 'utf8');
  const lines = parseLines(text);
  const heads = text.split('\n').filter((l) => l.startsWith('[')).length;
  assert.equal(Object.keys(lines.crow).length + Object.keys(lines.pigeon).length, heads);
});

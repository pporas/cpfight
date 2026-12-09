import { createRound } from './round.js';
import { loadPhrases } from './phrases.js';
import { createTalker } from './talk.js';
import { watchChannelChat, watchOfficialChat } from './chzzk.js';
import { sound, setVolume } from './sound.js';

const $ = Object.fromEntries([...document.querySelectorAll('[id]')].map((el) => [el.id, el]));
const NEXT_ROUND_MS = 4000;
const MAX_DELAY_MS = 60_000;

/* ---------- 설정 저장 ---------- */

const STORE_KEY = 'cpfight';
let saved = {};
try { saved = JSON.parse(localStorage.getItem(STORE_KEY)) ?? {}; } catch { /* 깨진 설정은 무시 */ }

$.channel.value = saved.channel ?? '';
$.volume.value = saved.volume ?? 70;
$.target.value = saved.target ?? 5;
$.limit.value = saved.limit ?? 30;

let phrases = [];

const clampInput = (el) => {
  const value = Math.round(Number(el.value)) || Number(el.defaultValue);
  return Math.min(Number(el.max), Math.max(Number(el.min), value));
};

function saveSettings() {
  localStorage.setItem(STORE_KEY, JSON.stringify({
    channel: $.channel.value, volume: $.volume.value,
    target: $.target.value, limit: $.limit.value,
  }));
}

function refreshSetup() {
  setVolume($.volume.value / 100);
  $.volumeText.textContent = `${$.volume.value}%`;
  $.next.disabled = !connected;
  $.nextHint.textContent = connected ? '' : `${official ? '치지직 로그인' : '채널 연결'}을 먼저 해주세요.`;
  $.start.disabled = !connected || delayMs === null || measuringSince !== null || !phrases.length;
  if (!connected) $.startHint.textContent = `채팅 연결 안 됨: ${(official ? $.officialStatus : $.status).textContent}`;
  else if (!phrases.length) $.startHint.textContent = '문구가 없어요. phrases.txt를 확인해주세요.';
  else $.startHint.textContent = delayMs === null ? '딜레이를 측정하면 시작할 수 있어요.' : '';
}

/** 설정은 로그인·기본 세팅 → 딜레이 측정 순서로 진행한다. */
function showStep(step) {
  if (measuringSince !== null) stopMeasure(null);
  $.stepBasic.hidden = step !== $.stepBasic;
  $.stepDelay.hidden = step !== $.stepDelay;
  $.setup.scrollTop = 0;
}

/* ---------- 치지직 연결 ---------- */

let stopChat = null;
let connected = false;
let official = false;

function setStatus(state, message) {
  connected = state === 'connected';
  const el = official ? $.officialStatus : $.status;
  el.dataset.state = state;
  el.textContent = message;
  $.login.hidden = state !== 'login';
  $.logout.hidden = state === 'login';
  refreshSetup();
  refreshGameInfo();
}

function onStatus(s) {
  if (s.state === 'connected') {
    $.streamerName.textContent = s.channelName;
    setStatus('connected', `${s.channelName} 채팅에 연결됨${s.live ? '' : ' (지금은 방송 중이 아니에요)'}`);
  } else {
    setStatus(s.state, s.message ?? '연결 중…');
  }
}

function connectChannel() {
  stopChat?.();
  stopChat = null;
  const id = $.channel.value.toLowerCase().match(/[0-9a-f]{32}/)?.[0];
  if (!id) return setStatus('error', '채널 주소(chzzk.naver.com/…) 또는 32자리 채널 ID를 입력해주세요.');
  stopChat = watchChannelChat(id, { onStatus, onChat });
}

async function logout() {
  stopChat?.();
  stopChat = null;
  await fetch('/auth/logout', { method: 'POST' }).catch(() => {});
  setStatus('login', '로그아웃했어요.');
}

/** 서버에 API 키가 있으면 공식 로그인, 없으면 채널 주소 입력으로 연결한다. */
async function initConnection() {
  try {
    const res = await fetch('/api/config');
    official = (await res.json()).official;
  } catch { /* 설정을 못 읽으면 채널 주소 방식으로 둔다 */ }
  $.officialCard.hidden = !official;
  $.connectForm.hidden = official;
  if (!official) {
    if ($.channel.value) connectChannel();
    return;
  }
  const failed = new URLSearchParams(location.search).get('login') === 'failed';
  if (failed) {
    history.replaceState(null, '', '/');
    setStatus('login', '로그인에 실패했어요. 다시 시도해주세요.');
  } else {
    stopChat = watchOfficialChat({ onStatus, onChat });
  }
}

function onChat(chat) {
  if (measuringSince !== null) addMeasureChat(chat);
  if (round) {
    hop($.pigeon);
    talkers.pigeon.say(countLetters(chat.text));
    round.chat(chat);
  }
}

/* ---------- 딜레이 측정 ---------- */

let delayMs = null;
let measuringSince = null;
let measureFrame;

const seconds = (ms, digits = 1) => `${(ms / 1000).toFixed(digits)}초`;

function setDelay(ms) {
  delayMs = ms === null ? null : Math.min(MAX_DELAY_MS, Math.max(0, Math.round(ms)));
  $.delayText.textContent = delayMs === null ? '미측정' : seconds(delayMs, 2);
  refreshSetup();
}

function startMeasure() {
  sound.measure();
  measuringSince = performance.now();
  $.measureChats.replaceChildren();
  $.measureChats.hidden = true;
  $.measureStart.textContent = '다시';
  $.measureDone.disabled = false;
  refreshSetup();
  cancelAnimationFrame(measureFrame);
  const draw = () => {
    const elapsed = performance.now() - measuringSince;
    if (elapsed >= MAX_DELAY_MS) return stopMeasure(null);
    $.delayText.textContent = seconds(elapsed);
    measureFrame = requestAnimationFrame(draw);
  };
  draw();
}

function stopMeasure(ms) {
  cancelAnimationFrame(measureFrame);
  measuringSince = null;
  $.measureStart.textContent = '다시 측정';
  $.measureDone.disabled = true;
  setDelay(ms);
  $.delayInput.value = delayMs === null ? '' : (delayMs / 1000).toFixed(1);
}

/** 측정 중 올라온 최근 채팅을 보여준다. 완료한 뒤에도 누르면 버튼 반응속도와 무관하게 그 채팅의 도착 시각으로 확정된다. */
function addMeasureChat({ nick, text }) {
  const elapsed = performance.now() - measuringSince;
  const button = document.createElement('button');
  button.type = 'button';
  button.title = '이 채팅이 도착한 시각으로 딜레이 설정';
  const time = document.createElement('time');
  time.textContent = seconds(elapsed, 2);
  const body = document.createElement('span');
  body.textContent = `${nick}: ${text}`;
  button.append(time, body);
  button.onclick = () => stopMeasure(elapsed);
  const item = document.createElement('li');
  item.append(button);
  $.measureChats.append(item);
  if ($.measureChats.children.length > 5) $.measureChats.firstChild.remove();
  $.measureChats.hidden = false;
}

function nudgeDelay(diff) {
  if (measuringSince !== null) return;
  stopMeasure((delayMs ?? 0) + diff);
}

/* ---------- 게임 ---------- */

let game = null; // { target, limitMs, delayMs, phrases, deck, score, wins }
let round = null;
let phrase = '';
let stepTimer;
let timerFrame;

// 까마귀는 타자에 바로 맞춰 움직이고, 비둘기는 올라온 채팅의 글자 수만큼 움직인다.
const talkers = { crow: createTalker($.crow, 2), pigeon: createTalker($.pigeon, 15) };
const countLetters = (text) => [...text.normalize('NFC').replace(/\s/g, '')].length;
let typedLetters = 0;

const show = (screen) => { $.stage.dataset.screen = screen; };

function hop(bird) {
  bird.classList.remove('hop');
  void bird.offsetWidth; // 애니메이션 재시작
  bird.classList.add('hop');
}

function setBirds(winner) {
  for (const name of ['crow', 'pigeon']) {
    $[name].classList.remove('hop');
    talkers[name].stop();
    $[name].classList.toggle('win', winner === name);
    $[name].classList.toggle('lose', winner !== null && winner !== name);
  }
}

function refreshGameInfo() {
  if (!game) return;
  $.gameInfo.textContent = connected
    ? `${game.target}점 먼저 · 딜레이 보정 ${seconds(game.delayMs)}`
    : '⚠ 채팅 연결이 끊겼어요. 다시 연결하는 중…';
}

function drawPhrase() {
  if (game.deck.length === 0) {
    game.deck = [...game.phrases];
    for (let i = game.deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [game.deck[i], game.deck[j]] = [game.deck[j], game.deck[i]];
    }
    // 다시 섞었을 때 방금 나온 문구가 연달아 나오지 않게 한다.
    if (game.deck.length > 1 && game.deck.at(-1) === phrase) game.deck.unshift(game.deck.pop());
  }
  return game.deck.pop();
}

function startGame() {
  game = {
    target: clampInput($.target),
    limitMs: clampInput($.limit) * 1000,
    delayMs,
    phrases,
    deck: [],
    score: { crow: 0, pigeon: 0 },
    wins: new Map(),
  };
  $.crowScore.textContent = $.pigeonScore.textContent = '0';
  refreshGameInfo();
  show('game');
  countdown(3);
}

function countdown(n) {
  if (n === 3) {
    setBirds(null);
    $.sign.hidden = true;
    $.verdict.textContent = '';
    $.hint.textContent = '';
    $.answer.value = '';
    typedLetters = 0;
    $.timer.textContent = '-';
    $.timer.classList.remove('urgent');
  }
  if (n === 0) return startRound();
  $.count.hidden = false;
  $.count.textContent = n;
  sound.tick();
  stepTimer = setTimeout(countdown, 1000, n - 1);
}

function startRound() {
  phrase = drawPhrase();
  $.count.hidden = true;
  $.sign.hidden = false;
  $.sign.classList.toggle('long', phrase.length > 32);
  paintPhrase();
  $.answer.disabled = false;
  $.answer.focus();
  $.hint.textContent = '문구를 똑같이 치고 Enter!';
  sound.go();
  round = createRound({ phrase, delayMs: game.delayMs, limitMs: game.limitMs, onEnd: endRound });
  drawTimer();
}

function drawTimer() {
  if (!round) return;
  const left = round.remainingMs();
  $.timer.textContent = Math.ceil(left / 1000);
  $.timer.classList.toggle('urgent', left <= 5000);
  if (left > 0) {
    timerFrame = requestAnimationFrame(drawTimer);
  } else if (!$.answer.disabled) {
    $.answer.disabled = true;
    $.hint.textContent = '시간 끝! 시청자 채팅이 도착하길 기다리는 중…';
  }
}

/** 친 글자까지 맞음/틀림을 표시한다. 마지막 글자는 아직 조합 중일 수 있어 틀림으로 치지 않는다. */
function paintPhrase() {
  const typed = [...$.answer.value.normalize('NFC')];
  $.sign.replaceChildren(...[...phrase].map((char, i) => {
    const span = document.createElement('span');
    span.textContent = char;
    if (typed[i] === char) span.className = 'ok';
    else if (i < typed.length - 1) span.className = 'no';
    return span;
  }));
}

function submitAnswer() {
  const verdict = round?.submit($.answer.value);
  if (verdict === 'accepted') {
    $.answer.disabled = true;
    $.hint.textContent = '제출 완료! 시청자 딜레이만큼 기다리는 중…';
  } else if (verdict === 'wrong') {
    sound.wrong();
    $.hint.textContent = '오타가 있어요!';
    $.answer.classList.remove('wrong');
    void $.answer.offsetWidth;
    $.answer.classList.add('wrong');
  }
}

function endRound({ winner, uid, nick, timeMs }) {
  round = null;
  cancelAnimationFrame(timerFrame);
  $.answer.disabled = true;
  $.answer.classList.remove('wrong');
  $.hint.textContent = '';
  setBirds(winner);
  sound[winner ?? 'draw']();

  if (winner === null) {
    $.verdict.textContent = '아무도 못 쳤어요. 무승부!';
  } else {
    $.verdict.textContent = winner === 'crow'
      ? `까마귀 득점! ${seconds(timeMs, 2)}`
      : `${nick} 님이 비둘기 득점! ${seconds(timeMs, 2)}`;
    const board = $[`${winner}Score`];
    board.textContent = ++game.score[winner];
    board.classList.remove('up');
    void board.offsetWidth;
    board.classList.add('up');
    if (winner === 'pigeon') {
      const key = uid ?? nick;
      game.wins.set(key, { nick, count: (game.wins.get(key)?.count ?? 0) + 1 });
    }
  }
  const finished = winner !== null && game.score[winner] >= game.target;
  stepTimer = setTimeout(finished ? showResult : countdown, NEXT_ROUND_MS, finished ? winner : 3);
}

function showResult(winner) {
  $.resultTitle.textContent = winner === 'crow' ? '까마귀 승리!' : '비둘기 승리!';
  $.resultScore.textContent = `${game.score.crow} : ${game.score.pigeon}`;
  const top = [...game.wins.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  $.ranking.replaceChildren(...top.map(({ nick, count }, i) => {
    const item = document.createElement('li');
    item.textContent = `${i + 1}위 ${nick} · ${count}점`;
    return item;
  }));
  show('result');
}

function backToSetup() {
  clearTimeout(stepTimer);
  cancelAnimationFrame(timerFrame);
  round?.cancel();
  round = null;
  game = null;
  $.answer.disabled = true;
  setBirds(null);
  show('setup');
}

/* ---------- 이벤트 ---------- */

$.connectForm.onsubmit = (e) => { e.preventDefault(); saveSettings(); connectChannel(); };
$.logout.onclick = logout;
$.measureStart.onclick = startMeasure;
$.measureDone.onclick = () => stopMeasure(performance.now() - measuringSince);
$.delayMinus.onclick = () => nudgeDelay(-100);
$.delayPlus.onclick = () => nudgeDelay(100);
$.delayInput.onchange = () => {
  stopMeasure($.delayInput.value === '' ? null : Number($.delayInput.value) * 1000);
};
for (const el of [$.volume, $.target, $.limit]) {
  el.addEventListener('input', () => { saveSettings(); refreshSetup(); });
}
$.toggleBasic.onclick = () => {
  $.basic.hidden = !$.basic.hidden;
  $.toggleBasic.setAttribute('aria-expanded', String(!$.basic.hidden));
};
$.next.onclick = () => showStep($.stepDelay);
$.prev.onclick = () => showStep($.stepBasic);
$.start.onclick = startGame;
$.again.onclick = startGame;
$.toSetup.onclick = backToSetup;
$.quit.onclick = backToSetup;

$.typing.onsubmit = (e) => { e.preventDefault(); submitAnswer(); };
$.answer.oninput = () => {
  paintPhrase();
  hop($.crow);
  // 한글은 자모마다 input이 발생하므로, 글자 수가 늘었을 때만 입을 움직인다.
  const letters = countLetters($.answer.value);
  if (letters > typedLetters) talkers.crow.say(letters - typedLetters);
  typedLetters = letters;
};
$.answer.onpaste = $.answer.ondrop = (e) => e.preventDefault();

refreshSetup();
initConnection();

// 웹폰트는 글자 묶음별로 나중에 받아지므로, 문구가 뜨는 순간 글꼴이 바뀌지 않게 미리 받는다.
const preloadFont = (text) => document.fonts.load('20px Jua', text).catch(() => {});
preloadFont(document.body.textContent);
loadPhrases().then((loaded) => {
  phrases = loaded;
  refreshSetup();
  preloadFont(phrases.join(''));
}, (err) => console.error(err));

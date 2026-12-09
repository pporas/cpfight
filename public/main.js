import { createRound } from './round.js';
import { loadPhrases } from './phrases.js';
import { createFlapper } from './flap.js';
import { pickLine } from './lines.js';
import { watchChannelChat, watchOfficialChat } from './chzzk.js';
import { findChannelId, isOfficial, loadSettings, updateSettings } from './store.js';
import { sound, setVolume } from './sound.js';

const $ = Object.fromEntries([...document.querySelectorAll('[id]')].map((el) => [el.id, el]));
const NEXT_ROUND_MS = 4000;
const MAX_DELAY_MS = 60_000;

/* ---------- 설정 저장 ---------- */

const saved = loadSettings();
$.volume.value = saved.volume ?? 70;
$.target.value = saved.target ?? 5;
$.limit.value = saved.limit ?? 30;

let phrases = [];

const clampInput = (el) => {
  const value = Math.round(Number(el.value)) || Number(el.defaultValue);
  return Math.min(Number(el.max), Math.max(Number(el.min), value));
};

const saveSettings = () =>
  updateSettings({ volume: $.volume.value, target: $.target.value, limit: $.limit.value });

function refreshSetup() {
  setVolume($.volume.value / 100);
  $.volumeText.textContent = `${$.volume.value}%`;
  $.next.disabled = !connected;
  $.start.disabled = !connected || delayMs === null || measuringSince !== null || !phrases.length;
  if (!connected) $.startHint.textContent = `채팅 연결 안 됨: ${$.status.textContent}`;
  else if (!phrases.length) $.startHint.textContent = '문구가 없어요. phrases.txt를 확인해주세요.';
  else $.startHint.textContent = delayMs === null ? '딜레이를 측정하면 시작할 수 있어요.' : '';
}

/** 설정은 설정 → 딜레이 측정 순서로 진행한다. */
function showStep(step) {
  if (measuringSince !== null) stopMeasure(null);
  $.stepBasic.hidden = step !== $.stepBasic;
  $.stepDelay.hidden = step !== $.stepDelay;
  $.setup.scrollTop = 0;
}

/* ---------- 말풍선 ---------- */

const bubbles = {
  crow: { bubble: $.crowBubble, line: $.crowLine },
  pigeon: { bubble: $.pigeonBubble, line: $.pigeonLine },
};

/** 캐릭터가 말한다. text가 비어 있으면 말풍선을 닫는다. sub는 아래에 작게 붙는 글(채팅한 닉네임 등). */
function say(bird, text, sub) {
  const { bubble, line } = bubbles[bird];
  line.replaceChildren(...(text ? [text] : []));
  if (sub) {
    const small = document.createElement('small');
    small.textContent = sub;
    line.append(small);
  }
  if (text) restart(bubble, 'pop');
}

const speak = (bird, situation, vars) => say(bird, pickLine(bird, situation, vars));

/** 라운드 중에는 까마귀 말풍선이 입력창이 된다. */
function setTyping(on) {
  $.crowBubble.classList.toggle('typing', on);
  $.answer.disabled = !on;
  if (on) $.answer.focus();
}

/* ---------- 치지직 연결 ---------- */

let stopChat = null;
let connected = false;
let needsLogin = false;

const goToLogin = () => location.replace('/login');

function onStatus({ state, message, channelName, live }) {
  connected = state === 'connected';
  needsLogin = state === 'login';
  // 게임 중이면 끊지 않고, 설정으로 돌아올 때 로그인 페이지로 보낸다.
  if (needsLogin && !game) return goToLogin();
  if (connected) {
    $.streamerName.textContent = channelName;
    message = `${channelName} 채팅에 연결됨${live ? '' : ' (지금은 방송 중이 아니에요)'}`;
  }
  $.status.dataset.state = state;
  $.status.textContent = message ?? '연결 중…';
  refreshSetup();
  refreshGameInfo();
}

/** 서버에 API 키가 있으면 로그인한 계정, 없으면 로그인 페이지에서 입력한 채널에 연결한다. */
async function initConnection() {
  try {
    const official = await isOfficial();
    const channelId = findChannelId(saved.channel);
    if (!official && !channelId) return goToLogin();
    $.logout.textContent = official ? '로그아웃' : '채널 변경';
    $.logout.onclick = async () => {
      stopChat();
      if (official) await fetch('/auth/logout', { method: 'POST' }).catch(() => {});
      goToLogin();
    };
    stopChat = official
      ? watchOfficialChat({ onStatus, onChat })
      : watchChannelChat(channelId, { onStatus, onChat });
  } catch {
    onStatus({ state: 'error', message: '게임 서버에 연결할 수 없어요. 새로고침해주세요.' });
  }
}

function onChat(chat) {
  if (measuringSince !== null) addMeasureChat(chat);
  if (round) {
    hop($.pigeon);
    say('pigeon', chat.text, chat.nick); // 라운드 중에는 비둘기가 최근 채팅을 읊는다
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
}

/** 측정 중 올라온 최근 채팅을 보여준다. 누르면 그 채팅의 도착 시각으로 확정된다. */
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

/* ---------- 게임 ---------- */

let game = null; // { target, limitMs, delayMs, phrases, deck, round, score, wins }
let round = null;
let phrase = '';
let stepTimer;
let timerFrame;

// 까마귀는 타자에 맞춰 파닥이고, 시청자가 치는 모습은 알 수 없으니 비둘기는 무작위로 파닥인다.
const wings = { crow: createFlapper($.crow, 2), pigeon: createFlapper($.pigeon, 4) };
const countLetters = (text) => [...text.normalize('NFC').replace(/\s/g, '')].length;
let typedLetters = 0;

const show = (screen) => { $.stage.dataset.screen = screen; };
const hop = (bird) => restart(bird, 'hop');

function restart(el, className) {
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

function setBirds(winner) {
  for (const name of ['crow', 'pigeon']) {
    $[name].classList.remove('hop');
    wings[name].stop();
    $[name].classList.toggle('win', winner === name);
    $[name].classList.toggle('lose', winner !== null && winner !== name);
  }
}

function refreshGameInfo() {
  if (!game) return;
  $.gameInfo.textContent = connected
    ? `딜레이 보정 ${seconds(game.delayMs)}`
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
    round: 0,
    score: { crow: 0, pigeon: 0 },
    wins: new Map(),
  };
  $.crowScore.textContent = $.pigeonScore.textContent = '0';
  $.goalLabel.textContent = `${game.target}점 먼저 내면 승리`;
  refreshGameInfo();
  show('game');
  countdown(3);
}

function countdown(n) {
  if (n === 3) {
    setBirds(null);
    setTyping(false);
    $.roundLabel.textContent = `${++game.round}라운드`;
    $.sign.hidden = true;
    $.verdict.textContent = '';
    $.hint.textContent = '';
    $.answer.value = '';
    typedLetters = 0;
    $.timer.textContent = '';
    $.timer.classList.remove('urgent');
    speak('crow', 'ready');
    speak('pigeon', 'ready');
  }
  if (n === 0) return startRound();
  $.count.hidden = false;
  $.count.textContent = n;
  restart($.count, 'punch');
  sound.tick();
  stepTimer = setTimeout(countdown, 1000, n - 1);
}

function startRound() {
  phrase = drawPhrase();
  $.count.hidden = true;
  $.sign.hidden = false;
  $.sign.classList.toggle('long', phrase.length > 32);
  paintPhrase();
  say('pigeon', '');
  setTyping(true);
  $.hint.textContent = '문구를 똑같이 치고 Enter!';
  sound.go();
  wings.pigeon.flutter();
  round = createRound({ phrase, delayMs: game.delayMs, limitMs: game.limitMs, onEnd: endRound });
  drawTimer();
}

function drawTimer() {
  if (!round) return;
  const left = round.remainingMs();
  $.timer.textContent = `${Math.ceil(left / 1000)}초`;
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
    restart($.answer, 'wrong');
  }
}

function endRound({ winner, uid, nick, timeMs }) {
  round = null;
  cancelAnimationFrame(timerFrame);
  setTyping(false);
  $.answer.classList.remove('wrong');
  $.hint.textContent = '';
  setBirds(winner);
  sound[winner ?? 'draw']();

  if (winner === null) {
    $.verdict.textContent = '아무도 못 쳤어요. 무승부!';
    speak('crow', 'draw');
    speak('pigeon', 'draw');
  } else {
    $.verdict.textContent = winner === 'crow'
      ? `까마귀 득점! ${seconds(timeMs, 2)}`
      : `${nick} 님이 비둘기 득점! ${seconds(timeMs, 2)}`;
    const board = $[`${winner}Score`];
    board.textContent = ++game.score[winner];
    restart(board, 'up');
    if (winner === 'pigeon') {
      const key = uid ?? nick;
      game.wins.set(key, { nick, count: (game.wins.get(key)?.count ?? 0) + 1 });
    }
  }
  const finished = winner !== null && game.score[winner] >= game.target;
  if (winner !== null) {
    const loser = winner === 'crow' ? 'pigeon' : 'crow';
    speak(winner, finished ? 'champion' : 'win', { nick });
    speak(loser, finished ? 'defeated' : 'lose');
  }
  if (finished) {
    $.sign.hidden = true;
    $.count.hidden = false;
    $.count.textContent = '승부 끝!';
    restart($.count, 'punch');
  }
  stepTimer = setTimeout(finished ? showResult : countdown, NEXT_ROUND_MS, finished ? winner : 3);
}

function showResult(winner) {
  $.resultTitle.textContent = winner === 'crow' ? '까마귀 승리!' : '비둘기 승리!';
  $.resultScore.textContent = `${game.score.crow} : ${game.score.pigeon}`;
  const top = [...game.wins.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  $.ranking.replaceChildren(...top.map(({ nick, count }, i) => {
    const item = document.createElement('li');
    item.dataset.rank = `${i + 1}위`;
    item.textContent = `${nick} · ${count}점`;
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
  setTyping(false);
  setBirds(null);
  if (needsLogin) return goToLogin();
  greet();
  show('setup');
}

const greet = () => { speak('crow', 'hello'); speak('pigeon', 'hello'); };

/* ---------- 이벤트 ---------- */

$.measureStart.onclick = startMeasure;
$.measureDone.onclick = () => stopMeasure(performance.now() - measuringSince);
$.volume.oninput = () => { saveSettings(); refreshSetup(); };
for (const el of [$.target, $.limit]) {
  el.onfocus = () => el.select();
  // 숫자가 아니거나 범위를 벗어난 값은 입력을 마칠 때 바로잡는다.
  el.onchange = () => { el.value = clampInput(el); saveSettings(); };
}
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
  // 한글은 자모마다 input이 발생하므로, 글자 수가 늘었을 때만 날개를 편다.
  const letters = countLetters($.answer.value);
  if (letters > typedLetters) wings.crow.flap(letters - typedLetters);
  typedLetters = letters;
};
$.answer.onpaste = $.answer.ondrop = (e) => e.preventDefault();

greet();
refreshSetup();
initConnection();

loadPhrases().then((loaded) => {
  phrases = loaded;
  refreshSetup();
}, (err) => console.error(err));

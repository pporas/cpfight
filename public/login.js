import { findChannelId, isOfficial, loadSettings, updateSettings } from './store.js';
import { loadLines, pickLine } from './lines.js';

const $ = (id) => document.getElementById(id);

function showMessage(text) {
  $('message').dataset.state = 'error';
  $('message').textContent = text;
}

$('channelForm').onsubmit = (e) => {
  e.preventDefault();
  if (!findChannelId($('channel').value)) {
    return showMessage('채널 주소(chzzk.naver.com/…) 또는 32자리 채널 ID를 입력해주세요.');
  }
  updateSettings({ channel: $('channel').value });
  location.href = '/';
};

try {
  const official = await isOfficial();
  $('login').hidden = !official;
  $('channelForm').hidden = official;
  $('channel').value = loadSettings().channel ?? '';
  $('message').textContent = official
    ? '방송하는 치지직 계정으로 로그인해주세요.' : '대결할 방송의 채널을 입력해주세요.';
  if (new URLSearchParams(location.search).has('failed')) showMessage('로그인에 실패했어요. 다시 시도해주세요.');
} catch {
  showMessage('게임 서버에 연결할 수 없어요. 잠시 후 새로고침해주세요.');
}

loadLines().then(() => {
  for (const bird of ['crow', 'pigeon']) $(`${bird}Line`).textContent = pickLine(bird, 'hello');
}, (err) => console.error(err));

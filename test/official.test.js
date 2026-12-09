import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../api.js';
import { parseOfficialChat, parseSocketEvent } from '../public/chzzk.js';

const env = { CHZZK_CLIENT_ID: 'id', CHZZK_CLIENT_SECRET: 'secret' };
const ask = (method, path, cookie = '', e = env) =>
  handleRequest(new Request(`https://game.test${path}`, { method, headers: { Cookie: cookie } }), e);
const ok = (content) => Response.json({ code: 200, message: null, content });
const denied = (message) => Response.json({ code: 401, message }, { status: 401 });

/** 치지직 API를 흉내 낸다. routes: { 'GET /path': (요청 정보) => Response } */
function mockApi(t, routes) {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const { pathname } = new URL(input);
    calls.push(`${init.method} ${pathname}`);
    return routes[`${init.method} ${pathname}`]({ auth: init.headers.Authorization, body: init.body && JSON.parse(init.body) });
  });
  return calls;
}

test('키가 없으면 공식 로그인 경로를 열지 않는다', async () => {
  assert.deepEqual(await (await ask('GET', '/api/config', '', {})).json(), { official: false });
  assert.equal((await ask('GET', '/auth/login', '', {})).status, 404);
});

test('로그인: state를 확인하고 토큰을 HttpOnly 쿠키에 저장', async (t) => {
  const started = await ask('GET', '/auth/login');
  const target = new URL(started.headers.get('Location'));
  assert.equal(target.searchParams.get('redirectUri'), 'https://game.test/auth/callback');
  assert.ok(!target.href.includes('secret'));
  const state = target.searchParams.get('state');

  const calls = mockApi(t, {
    'POST /auth/v1/token': ({ body }) => {
      assert.deepEqual(body, { clientId: 'id', clientSecret: 'secret', grantType: 'authorization_code', code: 'c', state });
      return ok({ accessToken: 'A', refreshToken: 'R', expiresIn: '86400' });
    },
  });
  const forged = await ask('GET', `/auth/callback?code=c&state=other`, `cp_state=${state}`);
  assert.equal(forged.headers.get('Location'), '/?login=failed');
  assert.equal(calls.length, 0);

  const done = await ask('GET', `/auth/callback?code=c&state=${state}`, `cp_state=${state}`);
  assert.equal(done.headers.get('Location'), '/');
  const access = done.headers.getSetCookie().find((c) => c.startsWith('cp_access=A'));
  assert.match(access, /HttpOnly; SameSite=Lax; Secure/);
});

test('만료된 토큰은 한 번 갱신해서 다시 시도', async (t) => {
  mockApi(t, {
    'GET /open/v1/users/me': ({ auth }) => (auth === 'Bearer new' ? ok({ channelName: '까악' }) : denied('INVALID_TOKEN')),
    'GET /open/v1/sessions/auth': () => ok({ url: 'https://s.test:443?auth=T' }),
    'POST /auth/v1/token': ({ body }) => {
      assert.equal(body.refreshToken, 'R');
      return ok({ accessToken: 'new', refreshToken: 'R2', expiresIn: '86400' });
    },
  });
  const res = await ask('POST', '/api/official/session', 'cp_access=old; cp_refresh=R');
  assert.deepEqual(await res.json(), { url: 'https://s.test:443?auth=T', channelName: '까악' });
  assert.ok(res.headers.getSetCookie().some((c) => c.startsWith('cp_refresh=R2')));
});

test('로그인 안 함, 갱신 실패는 401, 잘못된 키는 502', async (t) => {
  assert.equal((await ask('POST', '/api/official/session')).status, 401);
  let message = 'INVALID_TOKEN';
  const calls = mockApi(t, { 'POST /auth/v1/token': () => denied(message) });
  assert.equal((await ask('POST', '/api/official/session', 'cp_refresh=R')).status, 401);
  message = 'INVALID_CLIENT';
  assert.equal((await ask('POST', '/api/official/session', 'cp_refresh=R')).status, 502);
  assert.equal(calls.length, 2);
});

test('공식 채팅 이벤트 해석과 스트리머 제외', () => {
  const data = { channelId: 'me', senderChannelId: 'v', profile: { nickname: '구구', userRoleCode: 'common_user' }, content: 'ㅎㅇ' };
  const chat = { uid: 'v', nick: '구구', text: 'ㅎㅇ' };
  for (const payload of [data, JSON.stringify(data)]) {
    const event = parseSocketEvent(`42${JSON.stringify(['CHAT', payload])}`);
    assert.equal(event.name, 'CHAT');
    assert.deepEqual(parseOfficialChat(event.data), chat);
  }
  assert.equal(parseOfficialChat({ ...data, senderChannelId: 'me' }), null);
  assert.equal(parseSocketEvent('40'), null);
  assert.deepEqual(parseSocketEvent('42["error","auth fail"]'), { name: 'error', data: 'auth fail' });
});

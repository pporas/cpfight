// 치지직 공식 Open API. 문서: https://chzzk.gitbook.io/chzzk
// Client Secret과 토큰은 서버와 HttpOnly 쿠키에만 두고 페이지 스크립트에는 넘기지 않는다.
const API = 'https://openapi.chzzk.naver.com';
const LOGIN = 'https://chzzk.naver.com/account-interlock';
const COOKIE = { state: 'cp_state', access: 'cp_access', refresh: 'cp_refresh' };
const REFRESH_TOKEN_SECONDS = 30 * 24 * 3600;

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const isConfigured = (env) => Boolean(env.CHZZK_CLIENT_ID && env.CHZZK_CLIENT_SECRET);

function readCookies(request) {
  return Object.fromEntries((request.headers.get('Cookie') ?? '').split(/;\s*/).filter(Boolean).map((pair) => {
    const i = pair.indexOf('=');
    return [pair.slice(0, i), decodeURIComponent(pair.slice(i + 1))];
  }));
}

function cookie(url, name, value, maxAge) {
  const secure = url.protocol === 'https:' ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

const tokenCookies = (url, tokens) => [
  // 만료 직전의 토큰을 쓰지 않도록 1분 먼저 버린다.
  cookie(url, COOKIE.access, tokens.accessToken, Math.max(0, (Number(tokens.expiresIn) || 86400) - 60)),
  cookie(url, COOKIE.refresh, tokens.refreshToken, REFRESH_TOKEN_SECONDS),
];
const clearedCookies = (url) => [COOKIE.access, COOKIE.refresh].map((name) => cookie(url, name, '', 0));

function respond(status, { body = null, location, cookies = [] }) {
  const headers = new Headers({ 'Cache-Control': 'no-store' });
  if (location) headers.set('Location', location);
  if (body) headers.set('Content-Type', 'application/json');
  for (const c of cookies) headers.append('Set-Cookie', c);
  return new Response(body && JSON.stringify(body), { status, headers });
}

async function call(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(API + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const result = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, result?.message || `치지직 응답 오류 (${res.status})`);
  return result?.content;
}

const requestToken = (env, params) => call('/auth/v1/token', {
  method: 'POST',
  body: { clientId: env.CHZZK_CLIENT_ID, clientSecret: env.CHZZK_CLIENT_SECRET, ...params },
});

/** 로그인 토큰으로 action을 실행한다. 토큰이 만료됐으면 한 번 갱신해서 다시 시도한다. */
async function withToken(request, env, url, action) {
  const cookies = readCookies(request);
  let token = cookies[COOKIE.access];
  let setCookies = [];
  try {
    for (let refreshed = false; ; refreshed = true) {
      if (!token) {
        if (!cookies[COOKIE.refresh]) throw new ApiError(401, 'NO_TOKEN');
        const tokens = await requestToken(env, {
          grantType: 'refresh_token', refreshToken: cookies[COOKIE.refresh],
        });
        token = tokens.accessToken;
        setCookies = tokenCookies(url, tokens);
        refreshed = true;
      }
      try {
        return respond(200, { body: await action(token), cookies: setCookies });
      } catch (err) {
        if (err.status !== 401 || refreshed) throw err;
        token = null;
      }
    }
  } catch (err) {
    if (err.message === 'INVALID_CLIENT') {
      return respond(502, { body: { error: '치지직 API 키가 올바르지 않습니다. 서버 설정을 확인해주세요.' } });
    }
    if (err.status === 401) {
      return respond(401, { body: { error: '치지직 로그인이 필요합니다.' }, cookies: clearedCookies(url) });
    }
    const error = err.status === 403
      ? '권한이 없습니다. 애플리케이션의 API Scope(유저 정보 조회, 채팅 메시지 조회)를 확인해주세요.'
      : err.message;
    // 갱신 토큰은 일회용이라, 이후 호출이 실패해도 새 토큰은 저장해야 한다.
    return respond(502, { body: { error }, cookies: setCookies });
  }
}

function login(env, url) {
  const state = crypto.randomUUID();
  const target = new URL(LOGIN);
  target.search = new URLSearchParams({
    clientId: env.CHZZK_CLIENT_ID, redirectUri: `${url.origin}/auth/callback`, state,
  });
  return respond(302, { location: target.href, cookies: [cookie(url, COOKIE.state, state, 600)] });
}

async function callback(request, env, url) {
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const used = cookie(url, COOKIE.state, '', 0);
  // 다른 사이트가 만든 로그인 요청을 막는다.
  if (!code || !state || state !== readCookies(request)[COOKIE.state]) {
    return respond(302, { location: '/?login=failed', cookies: [used] });
  }
  try {
    const tokens = await requestToken(env, { grantType: 'authorization_code', code, state });
    return respond(302, { location: '/', cookies: [used, ...tokenCookies(url, tokens)] });
  } catch (err) {
    console.error('치지직 토큰 발급 실패:', err.message);
    return respond(302, { location: '/?login=failed', cookies: [used] });
  }
}

async function logout(request, env, url) {
  const cookies = readCookies(request);
  const token = cookies[COOKIE.refresh];
  if (token) {
    await call('/auth/v1/token/revoke', {
      method: 'POST',
      body: {
        clientId: env.CHZZK_CLIENT_ID, clientSecret: env.CHZZK_CLIENT_SECRET,
        token, tokenTypeHint: 'refresh_token',
      },
    }).catch((err) => console.error('치지직 토큰 삭제 실패:', err.message));
  }
  return respond(200, { body: { ok: true }, cookies: clearedCookies(url) });
}

/** 공식 API 경로면 Response를, 아니면 null을 돌려준다. */
export function handleOfficial(request, env, url) {
  if (!isConfigured(env)) return null;
  switch (`${request.method} ${url.pathname}`) {
    case 'GET /auth/login': return login(env, url);
    case 'GET /auth/callback': return callback(request, env, url);
    case 'POST /auth/logout': return logout(request, env, url);
    case 'POST /api/official/session':
      return withToken(request, env, url, async (token) => {
        const me = await call('/open/v1/users/me', { token });
        const session = await call('/open/v1/sessions/auth', { token });
        return { url: session.url, channelName: me.channelName };
      });
    case 'POST /api/official/subscribe': {
      const query = new URLSearchParams({ sessionKey: url.searchParams.get('sessionKey') ?? '' });
      return withToken(request, env, url, async (token) => {
        await call(`/open/v1/sessions/events/subscribe/chat?${query}`, { method: 'POST', token });
        return { ok: true };
      });
    }
    default: return null;
  }
}

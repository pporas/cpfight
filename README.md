# cpfight

crow and pigeon fight: 치지직 연동 타자 대결. 스트리머는 까마귀, 시청자는 비둘기입니다.

## 실행

Node.js 22 이상이 필요합니다. 설치할 패키지는 없습니다.

```
npm start
```

브라우저에서 http://localhost:3000 을 열고, 그 창을 OBS에 소리와 함께 캡처합니다.
포트는 `PORT` 환경변수로 바꿀 수 있습니다.

## 치지직 API 키

`.env.example`을 `.env`로 복사하고 [치지직 개발자 센터](https://developers.chzzk.naver.com)에서 받은
Client ID와 Client Secret을 넣습니다.

- 로그인 리디렉션 URL: `http://localhost:3000/auth/callback` (배포했다면 `https://배포주소/auth/callback`)
- API Scope: 유저 정보 조회, 채팅 메시지 조회

로그인한 스트리머 본인 채널의 채팅으로 대결합니다. 키를 비워두면 로그인 없이 채널 주소로 연결합니다.

## Cloudflare 배포

`wrangler.jsonc`에 Workers 설정이 들어 있습니다. 대시보드의 Workers & Pages에서 이 저장소를 연결하고
빌드 명령은 비워두고, 배포 명령은 `npx wrangler deploy`로 둡니다. Worker 이름은 `wrangler.jsonc`의
`name`(`cpfight`)과 같아야 합니다. 직접 배포하려면 `npm run deploy`를 실행합니다.

API 키는 Worker의 Settings > Variables and Secrets에 `CHZZK_CLIENT_ID`, `CHZZK_CLIENT_SECRET` 이름의
Secret으로 등록합니다. `.env`는 배포에 쓰이지 않습니다.

`public/`은 정적 파일로 올라가고, `worker.js`는 로그인과 채팅 접속 정보만 처리합니다.
채팅은 각 브라우저가 치지직에 직접 접속해 읽습니다.

## 진행

1. API 키를 설정했다면 치지직으로 로그인합니다. 설정하지 않았다면 채널 주소나 채널 ID를 넣고 연결합니다.
   점수와 제한시간은 설정 버튼에서 바꿀 수 있습니다. 다음을 누르면 딜레이 측정 화면으로 넘어갑니다.
2. 방송 딜레이를 측정합니다. 시작을 누르면 소리가 나고, 시청자 채팅이 올라오면 완료를 누릅니다.
   아래에 뜨는 채팅을 누르면 그 채팅이 도착한 시각으로 정확히 맞춰집니다.
3. 게임 시작을 누르면 3초 뒤 나무에 문구가 뜹니다. 스트리머는 입력창에, 시청자는 채팅에 똑같이 칩니다.
4. 먼저 친 쪽이 1점을 얻고, 목표 점수에 먼저 도달하면 승리합니다.

## 문구 수정

`public/phrases.txt`를 고칩니다. 한 줄에 문구 하나이고, `#`으로 시작하는 줄은 무시됩니다.
로컬에서는 새로고침하면 바로 적용되고, Cloudflare에서는 커밋해서 다시 배포되면 적용됩니다.

## 딜레이 보정

스트리머의 제출은 측정한 딜레이만큼 늦게 도착한 것으로 처리합니다. 그 사이에 시청자의 정답 채팅이 오면
시청자가 득점합니다. 측정값에는 시청자가 소리를 듣고 채팅을 치는 시간도 들어가므로, 시청자가 너무
유리하면 "직접 조정"으로 조금 줄이세요.

## 참고

API 키 없이 쓰는 채널 주소 방식은 치지직의 비공식 웹 채팅 프로토콜을 씁니다(`public/chzzk.js`, `api.js`). 치지직이 바꾸면 수정이 필요할 수 있습니다.
이 방식은 연령 제한 방송의 채팅을 읽지 못할 수 있습니다.

테스트: `npm test`

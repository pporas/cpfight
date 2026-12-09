// 캐릭터 대사. 상황마다 목록에서 하나를 무작위로 고른다. {nick}은 득점한 시청자 닉네임으로 바뀐다.
export const LINES = {
  crow: {
    hello: ['덤벼라, 비둘기들!', '오늘도 내가 이긴다.', '타자라면 자신 있지.'],
    ready: ['손가락 풀었다.', '이번엔 안 봐준다.', '집중… 집중…'],
    win: ['까악! 내가 먼저!', '이 정도쯤이야.', '너무 쉬운데?'],
    lose: ['까악?! 말도 안 돼…', '손이 미끄러졌어.', '방금 건 연습이야.'],
    draw: ['…아무도 못 쳤네.', '이건 무효야, 무효.'],
    champion: ['까마귀 최강!', '역시 내가 제일 빨라.'],
    defeated: ['다음엔 두고 보자…', '비둘기들… 제법인데?'],
  },
  pigeon: {
    hello: ['구구! 우리가 몇 명인 줄 알아?', '채팅으로 덤벼 볼까?', '구구구, 준비됐어!'],
    ready: ['다 같이 빨리 치자!', '구구… 눈 크게 떠!', '이번 판도 우리 거야.'],
    win: ['{nick} 최고! 구구!', '채팅이 더 빨랐다!', '{nick} 덕분에 이겼어!'],
    lose: ['구… 다음엔 이긴다.', '방장 손 너무 빨라!', '구구… 아깝다.'],
    draw: ['다들 어디 갔어? 구구?', '이번 건 비긴 걸로!'],
    champion: ['비둘기 군단 승리!', '구구구! 우리가 이겼다!'],
    defeated: ['구… 오늘은 졌다.', '다음 판엔 꼭 이긴다!'],
  },
};

export function pickLine(bird, situation, vars = {}) {
  const list = LINES[bird]?.[situation];
  if (!list?.length) return '';
  const line = list[Math.floor(Math.random() * list.length)];
  return line.replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? '');
}

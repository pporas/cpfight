const OPEN_MS = 110;
const CLOSED_MS = 70;

/** 새의 날개를 폈다 접는다. limit은 밀려 있을 수 있는 최대 횟수. */
export function createFlapper(bird, limit) {
  let pending = 0;
  let timer = null;
  let flutterTimer;

  function next() {
    timer = null;
    if (pending === 0) return;
    pending--;
    bird.classList.add('flapping');
    timer = setTimeout(() => {
      bird.classList.remove('flapping');
      timer = setTimeout(next, CLOSED_MS);
    }, OPEN_MS);
  }

  function flap(times) {
    pending = Math.min(limit, pending + times);
    if (timer === null) next();
  }

  /** 멈출 때까지 불규칙한 간격으로 1~4번씩 파닥인다. */
  function flutter() {
    flap(1 + Math.floor(Math.random() * 4));
    flutterTimer = setTimeout(flutter, 500 + Math.random() * 1500);
  }

  return {
    flap,
    flutter,
    stop() {
      pending = 0;
      clearTimeout(timer);
      clearTimeout(flutterTimer);
      timer = null;
      bird.classList.remove('flapping');
    },
  };
}

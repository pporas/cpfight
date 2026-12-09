const OPEN_MS = 110;
const CLOSED_MS = 70;

/** 글자 수만큼 새의 날개를 폈다 접는다. limit은 밀려 있을 수 있는 최대 횟수. */
export function createFlapper(bird, limit) {
  let pending = 0;
  let timer = null;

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

  return {
    flap(letters) {
      pending = Math.min(limit, pending + letters);
      if (timer === null) next();
    },
    stop() {
      pending = 0;
      clearTimeout(timer);
      timer = null;
      bird.classList.remove('flapping');
    },
  };
}

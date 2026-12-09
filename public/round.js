export const normalize = (text) => text.normalize('NFC').trim().replace(/\s+/g, ' ');

/**
 * 한 라운드의 판정.
 *
 * 시청자는 방송 딜레이만큼 늦게 문구를 보므로, 스트리머의 제출은 delayMs 뒤에 도착한 것으로 친다.
 * 그 사이에 시청자의 정답이 도착하면 시청자의 승리다. 제한시간도 같은 이유로 시청자에게는
 * delayMs만큼 더 열려 있다.
 *
 * onEnd({ winner: 'crow' | 'pigeon' | null, nick?, uid?, timeMs? })
 * timeMs는 각자 문구를 본 시점부터 걸린 시간.
 */
export function createRound({ phrase, delayMs, limitMs, onEnd, now = () => performance.now() }) {
  const answer = normalize(phrase);
  const startedAt = now();
  let submittedAt = null;
  let ended = false;
  let submitTimer;
  const limitTimer = setTimeout(() => end({ winner: null }), limitMs + delayMs);

  function end(result) {
    if (ended) return;
    cancel();
    onEnd(result);
  }
  function cancel() {
    ended = true;
    clearTimeout(limitTimer);
    clearTimeout(submitTimer);
  }
  const crowWins = () => end({ winner: 'crow', timeMs: submittedAt - startedAt });

  return {
    cancel,
    remainingMs: () => Math.max(0, startedAt + limitMs - now()),
    /** @returns {'accepted' | 'wrong' | 'closed'} */
    submit(text) {
      if (ended || submittedAt !== null || now() - startedAt >= limitMs) return 'closed';
      if (normalize(text) !== answer) return 'wrong';
      submittedAt = now();
      submitTimer = setTimeout(crowWins, delayMs);
      return 'accepted';
    },
    chat({ uid, nick, text }) {
      if (ended || normalize(text) !== answer) return;
      const at = now();
      // 타이머가 밀려서 늦게 실행되더라도 시각 기준으로 공정하게 판정한다.
      if (submittedAt !== null && at >= submittedAt + delayMs) return crowWins();
      if (at >= startedAt + limitMs + delayMs) return end({ winner: null });
      end({ winner: 'pigeon', uid, nick, timeMs: Math.max(0, at - startedAt - delayMs) });
    },
  };
}

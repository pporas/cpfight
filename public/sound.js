let ctx;
let volume = 0.7;

export const setVolume = (v) => { volume = v; };

function tone(freq, start, length, type = 'sine') {
  const at = ctx.currentTime + start;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(volume * 0.5, at);
  gain.gain.linearRampToValueAtTime(0, at + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(at);
  osc.stop(at + length);
}

/** [주파수, 시작(초), 길이(초), 파형] 목록을 재생한다. */
function play(...notes) {
  ctx ??= new AudioContext();
  ctx.resume();
  for (const note of notes) tone(...note);
}

export const sound = {
  measure: () => play([880, 0, 0.5, 'square']),
  tick: () => play([520, 0, 0.12]),
  go: () => play([1040, 0, 0.35]),
  wrong: () => play([150, 0, 0.15, 'sawtooth']),
  crow: () => play([330, 0, 0.14, 'sawtooth'], [300, 0.18, 0.25, 'sawtooth']),
  pigeon: () => play([523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.3]),
  draw: () => play([300, 0, 0.2], [220, 0.2, 0.35]),
};

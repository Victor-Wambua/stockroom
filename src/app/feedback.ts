/** Sound and haptics for scan feedback. Both are optional and fail quietly. */

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    ctx ??= new (
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    )();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, ms: number, type: OscillatorType, gain = 0.15, at = 0): void {
  const c = audio();
  if (!c) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  const start = c.currentTime + at;
  g.gain.setValueAtTime(gain, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + ms / 1000);
  osc.connect(g).connect(c.destination);
  osc.start(start);
  osc.stop(start + ms / 1000 + 0.02);
}

export type Cue = 'ok' | 'bad' | 'undo';

export function cue(kind: Cue, opts: { sound: boolean; haptics: boolean }): void {
  if (opts.sound) {
    if (kind === 'ok') tone(1175, 90, 'square', 0.1);
    else if (kind === 'undo') tone(520, 90, 'triangle', 0.12);
    else {
      tone(220, 160, 'sawtooth', 0.12);
      tone(165, 220, 'sawtooth', 0.12, 0.17);
    }
  }
  if (opts.haptics && 'vibrate' in navigator) {
    try {
      navigator.vibrate(kind === 'bad' ? [60, 40, 60] : kind === 'undo' ? 20 : 25);
    } catch {
      /* some browsers throw when vibration is blocked */
    }
  }
}

// 100% local synthesized sound effects via the Web Audio API — zero external assets.
// Global mute lives in localStorage and is toggled from the header.

let ctx: AudioContext | null = null;

export function soundEnabled(): boolean {
  try { return localStorage.getItem('rhcsa-forge-sound') !== 'off'; } catch { return true; }
}

export function setSoundEnabled(on: boolean): void {
  try { localStorage.setItem('rhcsa-forge-sound', on ? 'on' : 'off'); } catch { /* ignore */ }
}

function ac(): AudioContext | null {
  if (!soundEnabled()) return null;
  try {
    ctx ??= new (window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch { return null; }
}

function tone(freq: number, startAt: number, dur: number, type: OscillatorType, gainPeak: number): void {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + startAt;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function slide(from: number, to: number, dur: number, type: OscillatorType, gainPeak: number): void {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t0);
  osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.exponentialRampToValueAtTime(gainPeak, t0 + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(a.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

/** soft tactile click for pills / tiles / slide nav */
export function sfxClick(): void {
  tone(620, 0, 0.05, 'triangle', 0.06);
}

/** pleasant two-tone rising chime — task passed / correct answer */
export function sfxChime(): void {
  tone(523.25, 0, 0.14, 'sine', 0.12);      // C5
  tone(783.99, 0.09, 0.22, 'sine', 0.12);   // G5
}

/** gentle low descending buzz — wrong answer / persistence failure */
export function sfxBuzz(): void {
  slide(196, 98, 0.3, 'sawtooth', 0.06);
}

/** celebratory major arpeggio — day quiz passed / exam passed */
export function sfxFanfare(): void {
  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
  notes.forEach((f, i) => tone(f, i * 0.11, 0.3, 'triangle', 0.14));
  tone(1318.5, 0.5, 0.5, 'sine', 0.1);       // sparkle E6
}

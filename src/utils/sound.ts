// Tiny Web Audio synth: no audio files to download, works offline.
let ctx: AudioContext | null = null

function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

function tone(freq: number, duration: number, type: OscillatorType, gain = 0.2, delay = 0): void {
  const a = audio()
  if (!a) return
  const t0 = a.currentTime + delay
  const osc = a.createOscillator()
  const g = a.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t0)
  g.gain.setValueAtTime(gain, t0)
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + duration)
  osc.connect(g).connect(a.destination)
  osc.start(t0)
  osc.stop(t0 + duration)
}

export const sounds = {
  /** End-of-period horn. */
  buzzer: (): void => {
    tone(220, 1.1, 'sawtooth', 0.18)
    tone(223, 1.1, 'square', 0.08)
  },
  score: (): void => {
    tone(880, 0.09, 'triangle', 0.15)
    tone(1320, 0.12, 'triangle', 0.12, 0.07)
  },
  tick: (): void => tone(1000, 0.05, 'sine', 0.08),
  whistle: (): void => {
    tone(2600, 0.25, 'sine', 0.12)
    tone(2750, 0.25, 'sine', 0.06)
  },
}

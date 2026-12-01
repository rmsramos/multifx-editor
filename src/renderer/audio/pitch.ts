const MIN_HZ = 50
const MAX_HZ = 1400
const YIN_THRESHOLD = 0.15
/** Abaixo disto não há nota. Medido no bypass: tocando, -44 a -53 dBFS; parado, menos de -94. */
const GATE_DB = -75
const A4_HZ = 440
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const

/** Cordas soltas na afinação padrão, da 6ª à 1ª. */
const STANDARD_STRINGS = ['E2', 'A2', 'D3', 'G3', 'B3', 'E4']

const HISTORY = 5
const HOLD_MS = 1000
/** Salto maior que isto (em cents) é outra nota, não variação da mesma corda. */
const NEW_NOTE_CENTS = 60

export interface Note {
  name: (typeof NOTE_NAMES)[number]
  octave: number
  /** Desvio em relação à nota mais próxima, de -50 a +50. */
  cents: number
  /** Frequência exata da nota mais próxima. */
  target: number
}

/** Nível RMS em dBFS, sem o nível DC. Silêncio = -Infinity. */
export function rmsDb(x: Float32Array): number {
  let mean = 0
  for (const v of x) mean += v
  mean /= x.length
  let sum = 0
  for (const v of x) sum += (v - mean) ** 2
  return 10 * Math.log10(sum / x.length)
}

/** Posição (fracionária) do mínimo de uma parábola por três pontos vizinhos. */
function refineMinimum(y: Float64Array, i: number): number {
  const a = y[i - 1]
  const b = y[i]
  const c = y[i + 1]
  const den = a - 2 * b + c
  return den > 0 ? i + (0.5 * (a - c)) / den : i
}

/**
 * Frequência fundamental pelo YIN (de Cheveigné e Kawahara, 2002), ou null sem nota clara.
 * Procura o PERÍODO da onda, não o pico do espectro: no áudio USB do pedal, o 3º
 * harmônico do Mi grave é mais forte que a fundamental.
 */
export function detectPitch(x: Float32Array, sampleRate: number): number | null {
  if (!(rmsDb(x) >= GATE_DB)) return null
  const half = x.length >> 1
  const minTau = Math.max(2, Math.floor(sampleRate / MAX_HZ))
  const maxTau = Math.min(half - 1, Math.ceil(sampleRate / MIN_HZ))

  // Diferença e diferença normalizada pela média acumulada (CMNDF).
  const diff = new Float64Array(maxTau + 2)
  const norm = new Float64Array(maxTau + 2)
  norm[0] = 1
  let running = 0
  for (let tau = 1; tau <= maxTau + 1; tau++) {
    let sum = 0
    for (let i = 0; i < half; i++) {
      const d = x[i] - x[i + tau]
      sum += d * d
    }
    diff[tau] = sum
    running += sum
    norm[tau] = running > 0 ? (sum * tau) / running : 1
  }

  // Primeiro vale abaixo do limiar: é o período, não um múltiplo dele.
  let tau = minTau
  while (tau <= maxTau && norm[tau] >= YIN_THRESHOLD) tau++
  if (tau > maxTau) return null
  while (tau < maxTau && norm[tau + 1] < norm[tau]) tau++
  if (tau >= maxTau) return null

  // Nas notas agudas o período tem poucas amostras e a interpolação erra alguns cents.
  // Medir um múltiplo do período (o vale perto de 2x, 4x...) divide esse erro.
  let period = refineMinimum(diff, tau)
  let multiple = 1
  while (period * multiple * 2 < maxTau - 1) {
    const guess = Math.round(period * multiple * 2)
    let best = guess
    for (let t = guess - 1; t <= guess + 1; t++) if (diff[t] < diff[best]) best = t
    if (norm[best] >= YIN_THRESHOLD || diff[best] > diff[best - 1] || diff[best] > diff[best + 1]) break
    multiple *= 2
    period = refineMinimum(diff, best) / multiple
  }
  return sampleRate / period
}

export function noteFromFrequency(hz: number): Note {
  const midi = Math.round(69 + 12 * Math.log2(hz / A4_HZ))
  const target = A4_HZ * 2 ** ((midi - 69) / 12)
  return {
    name: NOTE_NAMES[((midi % 12) + 12) % 12],
    octave: Math.floor(midi / 12) - 1,
    cents: 1200 * Math.log2(hz / target),
    target,
  }
}

/** Corda solta da afinação padrão (0 = 6ª, 5 = 1ª) ou -1. A oitava conta: E2 não é E4. */
export function standardStringIndex(note: Note): number {
  return STANDARD_STRINGS.indexOf(`${note.name}${note.octave}`)
}

/** Estabiliza as leituras: mediana das últimas, e a nota continua na tela por até 1 s. */
export class PitchTracker {
  private history: number[] = []
  private lastSeen = 0

  push(hz: number | null, nowMs: number): number | null {
    if (hz === null) {
      if (nowMs - this.lastSeen > HOLD_MS) this.history = []
      return this.median()
    }
    const current = this.median()
    if (current !== null && Math.abs(1200 * Math.log2(hz / current)) > NEW_NOTE_CENTS) this.history = []
    this.history = [...this.history, hz].slice(-HISTORY)
    this.lastSeen = nowMs
    return this.median()
  }

  private median(): number | null {
    if (this.history.length === 0) return null
    const sorted = [...this.history].sort((a, b) => a - b)
    return sorted[sorted.length >> 1]
  }
}

import { describe, it, expect } from 'vitest'
import { detectPitch, noteFromFrequency, PitchTracker, rmsDb, standardStringIndex } from '@renderer/audio/pitch'

const RATE = 48000
const SIZE = 8192

/** Soma de harmônicos (amplitudes em dB, a 1ª é a fundamental), normalizada para `rms`. */
function tone(hz: number, harmonicsDb: number[] = [0], rms = 0.01): Float32Array {
  const x = new Float32Array(SIZE)
  for (let i = 0; i < SIZE; i++) {
    for (let h = 0; h < harmonicsDb.length; h++) {
      x[i] += 10 ** (harmonicsDb[h] / 20) * Math.sin((2 * Math.PI * hz * (h + 1) * i) / RATE + h)
    }
  }
  const current = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / SIZE)
  return x.map((v) => (v * rms) / current)
}

function noise(rms: number): Float32Array {
  let seed = 12345
  return Float32Array.from({ length: SIZE }, () => {
    seed = (seed * 1103515245 + 12345) % 2147483648
    return (seed / 1073741824 - 1) * rms * Math.sqrt(3)
  })
}

const centsOff = (hz: number, ref: number) => Math.abs(1200 * Math.log2(hz / ref))

describe('detectPitch', () => {
  it.each([61.74, 82.41, 110, 146.83, 196, 246.94, 329.63, 659.26, 1318.5])('detecta %s Hz com erro menor que 1 cent', (hz) => {
    const found = detectPitch(tone(hz, [0, -6, -12]), RATE)
    expect(found).not.toBeNull()
    expect(centsOff(found!, hz)).toBeLessThan(1)
  })

  it('indica o E2 mesmo com o 3º harmônico bem mais forte que a fundamental (medido no pedal)', () => {
    const found = detectPitch(tone(82.41, [-18, -12, 0, -7, -24, -18, -23, -5]), RATE)
    expect(centsOff(found!, 82.41)).toBeLessThan(1)
  })

  it('detecta o sinal fraco do bypass (-53 dBFS)', () => {
    expect(centsOff(detectPitch(tone(82.41, [-6, -8, 0, -6], 10 ** (-53 / 20)), RATE)!, 82.41)).toBeLessThan(1)
  })

  it('funciona a 44,1 kHz', () => {
    const x = Float32Array.from({ length: SIZE }, (_, i) => 0.01 * Math.sin((2 * Math.PI * 110 * i) / 44100))
    expect(centsOff(detectPitch(x, 44100)!, 110)).toBeLessThan(1)
  })

  it('não inventa nota em silêncio, ruído ou sinal abaixo de -75 dBFS', () => {
    expect(detectPitch(new Float32Array(SIZE), RATE)).toBeNull()
    expect(detectPitch(noise(0.01), RATE)).toBeNull()
    expect(detectPitch(tone(110, [0], 10 ** (-80 / 20)), RATE)).toBeNull()
  })
})

describe('rmsDb', () => {
  it('ignora nível DC e trata silêncio como -Infinity', () => {
    expect(rmsDb(new Float32Array(16).fill(0.5))).toBe(-Infinity)
    expect(rmsDb(tone(1000, [0], 0.1))).toBeCloseTo(-20, 1)
  })
})

describe('noteFromFrequency', () => {
  it.each([
    [440, 'A', 4, 0],
    [82.41, 'E', 2, 0],
    [82.81, 'E', 2, 8.5],
    [466.16, 'A#', 4, 0],
    [61.74, 'B', 1, 0],
    [261.63, 'C', 4, 0],
  ])('%s Hz', (hz, name, octave, cents) => {
    const note = noteFromFrequency(hz)
    expect([note.name, note.octave]).toEqual([name, octave])
    expect(note.cents).toBeCloseTo(cents, 0)
  })

  it('cents ficam entre -50 e +50 e a frequência alvo é a da nota', () => {
    const flat = noteFromFrequency(108)
    expect(flat.name).toBe('A')
    expect(flat.cents).toBeLessThan(0)
    expect(flat.target).toBeCloseTo(110, 5)
  })
})

describe('standardStringIndex', () => {
  it.each([[82.41, 0], [110, 1], [146.83, 2], [196, 3], [246.94, 4], [329.63, 5]])('%s Hz é a corda %s', (hz, index) => {
    expect(standardStringIndex(noteFromFrequency(hz))).toBe(index)
  })

  it('mesma letra em outra oitava ou nota com sustenido não é corda solta', () => {
    expect(standardStringIndex(noteFromFrequency(164.81))).toBe(-1) // E3
    expect(standardStringIndex(noteFromFrequency(116.54))).toBe(-1) // A#2
  })
})

describe('PitchTracker', () => {
  it('usa a mediana das últimas 5 leituras (um valor fora da curva não mexe na agulha)', () => {
    const t = new PitchTracker()
    ;[110, 110.1, 109.9, 110].forEach((hz, i) => t.push(hz, i * 66))
    expect(t.push(112, 264)).toBe(110)
  })

  it('zera o histórico ao mudar de nota', () => {
    const t = new PitchTracker()
    ;[110, 110, 110].forEach((hz, i) => t.push(hz, i * 66))
    expect(t.push(146.8, 200)).toBe(146.8)
  })

  it('segura a nota por até 1 s sem leitura, depois some e recomeça limpo', () => {
    const t = new PitchTracker()
    t.push(110, 0)
    expect(t.push(null, 1000)).toBe(110)
    expect(t.push(null, 1001)).toBeNull()
    expect(t.push(111, 1100)).toBe(111)
  })
})

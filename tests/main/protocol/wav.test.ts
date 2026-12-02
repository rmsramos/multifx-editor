import { describe, it, expect } from 'vitest'
import { parseWav, encodeWav24Mono } from '@main/protocol/wav'

/** Monta um WAV simples. fmt 1 = PCM inteiro, 3 = float; extensible usa o formato 0xFFFE com subformato. */
function wav(opts: { rate: number; channels: number; bits: number; float?: boolean; extensible?: boolean; frames: number[][] }): Buffer {
  const { rate, channels, bits, float = false, extensible = false, frames } = opts
  const bps = bits / 8, data = Buffer.alloc(frames.length * channels * bps)
  frames.forEach((fr, i) => fr.forEach((v, c) => {
    const o = (i * channels + c) * bps
    if (float) data.writeFloatLE(v, o)
    else if (bits === 16) data.writeInt16LE(Math.round(v * 32767), o)
    else if (bits === 24) data.writeIntLE(Math.round(v * 8388607), o, 3)
    else data.writeInt32LE(Math.round(v * 2147483647), o)
  }))
  const fmtLen = extensible ? 40 : 16, fmt = Buffer.alloc(fmtLen)
  fmt.writeUInt16LE(extensible ? 0xfffe : float ? 3 : 1, 0); fmt.writeUInt16LE(channels, 2); fmt.writeUInt32LE(rate, 4)
  fmt.writeUInt32LE(rate * channels * bps, 8); fmt.writeUInt16LE(channels * bps, 12); fmt.writeUInt16LE(bits, 14)
  if (extensible) { fmt.writeUInt16LE(22, 16); fmt.writeUInt16LE(bits, 18); fmt.writeUInt16LE(float ? 3 : 1, 24) }
  const junk = Buffer.concat([Buffer.from('LIST'), Buffer.from([4, 0, 0, 0]), Buffer.from('abcd')])
  const body = Buffer.concat([Buffer.from('WAVE'), Buffer.from('fmt '), u32(fmtLen), fmt, junk, Buffer.from('data'), u32(data.length), data])
  return Buffer.concat([Buffer.from('RIFF'), u32(body.length), body])
}
const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }

describe('parseWav', () => {
  it.each([
    ['PCM 16', { bits: 16 }],
    ['PCM 24', { bits: 24 }],
    ['PCM 32', { bits: 32 }],
    ['float 32', { bits: 32, float: true }],
    ['extensible 24', { bits: 24, extensible: true }],
  ])('%s, estéreo: devolve o canal 1 e a taxa', (_n, o) => {
    const w = parseWav(wav({ rate: 48000, channels: 2, frames: [[0.5, -0.9], [-0.25, 0.1], [0, 0]], ...o }))
    expect(w.sampleRate).toBe(48000)
    expect(Array.from(w.samples).map((v) => Math.round(v * 1000) / 1000)).toEqual([0.5, -0.25, 0])
  })
  it.each([
    ['não é RIFF', Buffer.from('nada disso aqui')],
    ['PCM 8 bits', wav({ rate: 44100, channels: 1, bits: 16, frames: [[0]] }).fill(8, 34, 35)],
    ['sem amostras', wav({ rate: 44100, channels: 1, bits: 16, frames: [] })],
  ])('recusa: %s', (_n, b) => { expect(() => parseWav(b)).toThrow() })
})

describe('encodeWav24Mono', () => {
  it('ida e volta preserva as amostras (24 bits)', () => {
    const s = Float32Array.from([0, 0.5, -0.5, 0.999])
    const back = parseWav(encodeWav24Mono(s, 44100))
    expect(back.sampleRate).toBe(44100)
    back.samples.forEach((v, i) => expect(v).toBeCloseTo(s[i], 5))
  })
})

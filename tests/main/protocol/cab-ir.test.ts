import { describe, it, expect } from 'vitest'
import { buildCabSlot, parseCabSlot, resample, slotDisplayName, IR_SLOT_SIZE, IR_SAMPLES, REFERENCE_ENERGY } from '@main/protocol/cab-ir'

const tail = Uint8Array.from({ length: IR_SLOT_SIZE - 20 - 3 * IR_SAMPLES }, (_, i) => (i * 7) & 255)
const energy = (x: ArrayLike<number>) => Math.sqrt(Array.from(x).reduce((a, v) => a + v * v, 0))
const decay = (n: number) => Float32Array.from({ length: n }, (_, i) => Math.exp(-i / 200) * Math.cos(i / 3))

describe('buildCabSlot', () => {
  it('cabeçalho, nome ASCII, formato 2, nível 31, sobra do slot preservada', () => {
    const slot = buildCabSlot(decay(3000), 'Vox AC30 – Ção!', tail)
    expect(slot.length).toBe(IR_SLOT_SIZE)
    expect(Buffer.from(slot.subarray(0, 4)).toString('latin1')).toBe('CAB\0')
    expect(Buffer.from(slot.subarray(4, 18)).toString('latin1').replace(/\0+$/, '')).toBe('Vox AC30 Cao!')
    expect([slot[18], slot[19]]).toEqual([2, 31])
    expect(Array.from(slot.subarray(20 + 3 * IR_SAMPLES))).toEqual(Array.from(tail))
  })
  it('normaliza a energia para a do IR 1 de fábrica, pico até 0,97, fade no fim quando corta', () => {
    const p = parseCabSlot(buildCabSlot(decay(5000).map((v) => v * 0.01), 'x', tail))
    expect(energy(p.samples)).toBeCloseTo(REFERENCE_ENERGY, 2)
    expect(Math.max(...Array.from(p.samples, Math.abs))).toBeLessThanOrEqual(0.9701)
    expect(Math.abs(p.samples[IR_SAMPLES - 1])).toBeLessThan(1e-6)
  })
  it('IR muito concentrado: o pico manda (≤ 0,97) mesmo ficando abaixo da energia de referência', () => {
    const impulse = new Float32Array(10); impulse[0] = 1
    const p = parseCabSlot(buildCabSlot(impulse, 'imp', tail))
    expect(p.samples[0]).toBeCloseTo(0.97, 3)
    expect(Array.from(p.samples.subarray(10)).every((v) => v === 0)).toBe(true)
  })
  it('nome vazio vira "IR" e o nome é cortado em 14 caracteres', () => {
    expect(parseCabSlot(buildCabSlot(decay(10), '   ', tail)).name).toBe('IR')
    expect(parseCabSlot(buildCabSlot(decay(10), 'abcdefghijklmnopq', tail)).name).toBe('abcdefghijklmn')
  })
  it('recusa IR silencioso', () => { expect(() => buildCabSlot(new Float32Array(100), 'z', tail)).toThrow() })
})

describe('parseCabSlot / slotDisplayName', () => {
  it('nome só quando é texto; lixo binário ou zeros → null', () => {
    const s = buildCabSlot(decay(10), 'Meu IR', tail)
    expect(slotDisplayName(s.subarray(0, 20))).toBe('Meu IR')
    const z = Uint8Array.from(s); z.fill(0, 4, 18); expect(slotDisplayName(z.subarray(0, 20))).toBeNull()
    const g = Uint8Array.from(s); g.set([4, 0xc3, 0, 1, 3, 0xde], 4); expect(slotDisplayName(g.subarray(0, 20))).toBeNull()
    expect(slotDisplayName(Uint8Array.from([0xff, 0xff, 0xff, 0xff]))).toBeNull()
  })
})

describe('resample', () => {
  it('48 kHz → 44,1 kHz preserva uma senoide de 1 kHz', () => {
    const x = Float32Array.from({ length: 4800 }, (_, i) => Math.sin((2 * Math.PI * 1000 * i) / 48000))
    const y = resample(x, 48000, 44100)
    expect(y.length).toBe(4410)
    for (let i = 200; i < 4200; i += 97) expect(y[i]).toBeCloseTo(Math.sin((2 * Math.PI * 1000 * i) / 44100), 2)
  })
  it('mesma taxa devolve cópia igual', () => {
    const x = decay(50); expect(Array.from(resample(x, 44100, 44100))).toEqual(Array.from(x))
  })
})

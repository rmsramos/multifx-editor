import { describe, it, expect } from 'vitest'
import { encodeNamA2, AMP_BUFFER_SIZE } from '@main/protocol/nam-a2'

/** Modelo A2 mínimo: lite com C canais, kernels `ks`, cabeça de `hk` taps; pesos = 1, 2, 3… na ordem do NAM. */
function a2(opts: { C?: number; ks?: number[]; hk?: number; patch?: (layer: Record<string, unknown>) => void } = {}) {
  const { C = 2, ks = [2, 3], hk = 2 } = opts
  const n = C * 1 + ks.reduce((s, k) => s + C * C * k + C + C + C * C + C, 0) + C * hk + 2
  const layer: Record<string, unknown> = {
    input_size: 1, condition_size: 1, channels: C, bottleneck: C, kernel_sizes: ks, dilations: ks.map((_, i) => 2 ** i),
    activation: ks.map(() => ({ type: 'LeakyReLU', negative_slope: 0.01 })),
    gating_mode: ks.map(() => 'none'), secondary_activation: ks.map(() => null),
    head: { out_channels: 1, kernel_size: hk, bias: true }, head1x1: { active: false }, layer1x1: { active: true, groups: 1 },
    conv_pre_film: { active: false }, groups_input: 1, groups_input_mixin: 1,
  }
  opts.patch?.(layer)
  const lite = { architecture: 'WaveNet', config: { layers: [layer], head: null }, weights: Array.from({ length: n }, (_, i) => (i + 1) / 100), sample_rate: 48000 }
  const full = { ...lite, weights: [] }
  return { architecture: 'SlimmableContainer', config: { submodels: [{ max_value: 1, model: full }, { max_value: 0.5, model: lite }] }, metadata: { name: 'Teste A2 com nome longo' } }
}
const f32 = (buf: Uint8Array, i: number) => new DataView(buf.buffer, buf.byteOffset).getFloat32(60 + 4 * i, true)

describe('encodeNamA2', () => {
  it('cabeçalho do "A2 Lite (Original)": NAM, nome em 13, níveis padrão e EQ fixo', () => {
    const { buffer, name } = encodeNamA2(a2())
    expect(buffer.length).toBe(AMP_BUFFER_SIZE)
    expect(Array.from(buffer.subarray(0, 4))).toEqual([0x4e, 0x41, 0x4d, 0])
    expect(name).toBe('Teste A2 com')
    expect(Buffer.from(buffer.subarray(4, 17)).toString('latin1')).toBe('Teste A2 com\0')
    expect(buffer[17]).toBe(0)
    expect(Array.from(buffer.subarray(18, 22))).toEqual([100, 100, 60, 30])
    const eq = Array.from({ length: 9 }, (_, i) => new DataView(buffer.buffer).getFloat32(24 + 4 * i, true))
    expect(eq).toEqual([150, -20, 20, 425, -15, 15, 1800, -10, 10])
  })

  it('pesos: rechannel; por camada a convolução transposta [k][in][out], bias, mixin, 1x1 transposta, bias; cabeça [k][in]', () => {
    const C = 2, k = 2
    const { buffer } = encodeNamA2(a2({ C, ks: [k], hk: 2 }))
    const w = (i: number) => (i + 1) / 100
    // ordem do NAM: rechannel(2) | conv[o][c][t](8) | bias(2) | mixin(2) | l1[c][b](4) | l1bias(2) | head[b][t](4) | headBias | headScale
    const conv = (o: number, c: number, t: number) => w(2 + o * C * k + c * k + t)
    const expected = [w(0), w(1)]
    for (let t = 0; t < k; t++) for (let c = 0; c < C; c++) for (let o = 0; o < C; o++) expected.push(conv(o, c, t))
    expected.push(w(10), w(11), w(12), w(13))
    for (let b = 0; b < C; b++) for (let c = 0; c < C; c++) expected.push(w(14 + c * C + b))
    expected.push(w(18), w(19))
    for (let t = 0; t < 2; t++) for (let b = 0; b < C; b++) expected.push(w(20 + b * 2 + t))
    expected.push(w(24), w(25))
    expected.forEach((v, i) => expect(f32(buffer, i)).toBeCloseTo(v, 6))
    // cauda: constante, 3 zeros, (camadas-1)×C resíduos (aqui 0) e a soma das ativações (C)
    const tail = expected.length
    expect(f32(buffer, tail)).toBeCloseTo(825.0821533203125, 4)
    expect([f32(buffer, tail + 1), f32(buffer, tail + 2), f32(buffer, tail + 3)]).toEqual([0, 0, 0])
    // entrada zero: ativação = LeakyReLU(bias da convolução) = bias (positivo)
    expect(f32(buffer, tail + 4)).toBeCloseTo(w(10), 6)
    expect(f32(buffer, tail + 5)).toBeCloseTo(w(11), 6)
  })

  it('estado estacionário com 2 camadas: resíduo da 1ª camada = bias do 1x1 + 1x1·ativação', () => {
    const C = 1
    const { buffer } = encodeNamA2(a2({ C, ks: [1, 1], hk: 1 }))
    const w = (i: number) => (i + 1) / 100
    // C=1,k=1: rechannel w0 | L0: conv w1, bias w2, mixin w3, l1 w4, l1b w5 | L1: conv w6, bias w7, mixin w8, l1 w9, l1b w10 | head w11 | hb w12 | hs w13
    const a0 = w(2) // x=0
    const x1 = w(5) + w(4) * a0
    const a1 = w(7) + w(6) * x1
    const tail = 14
    expect(f32(buffer, tail + 4)).toBeCloseTo(x1, 6)
    expect(f32(buffer, tail + 5)).toBeCloseTo(a0 + a1, 6)
  })

  it.each([
    ['não é A2', () => ({ architecture: 'WaveNet', config: {}, weights: [] })],
    ['FiLM ligado', () => a2({ patch: (l) => { l.conv_pre_film = { active: true } } })],
    ['gating', () => a2({ patch: (l) => { l.gating_mode = ['gated', 'none'] } })],
    ['head1x1 ativo', () => a2({ patch: (l) => { l.head1x1 = { active: true } } })],
    ['outra ativação', () => a2({ patch: (l) => { l.activation = [{ type: 'Tanh' }, { type: 'Tanh' }] } })],
    ['pesos a mais', () => { const m = a2(); m.config.submodels[1].model.weights.push(0); return m }],
    ['modelo grande demais', () => a2({ C: 8, ks: Array(23).fill(6), hk: 16 })],
  ])('recusa: %s', (_n, make) => { expect(() => encodeNamA2(make())).toThrow() })

  it('nome: metadata.name, senão o informado; acentos viram a letra base', () => {
    expect(encodeNamA2(a2(), 'Ação Plexi').name).toBe('Acao Plexi')
  })
})

describe('nome do slot', () => {
  it('withSlotName troca só os bytes 4-17 e respeita o tamanho de cada tipo', async () => {
    const { withSlotName, AMP_SLOTS, IR_SLOTS, headerName } = await import('@main/protocol/usr-slots')
    const amp = new Uint8Array(32).fill(7); amp.set([0x4e, 0x41, 0x4d, 0])
    const a = withSlotName(AMP_SLOTS, amp, '  Ação   Plexi 1968 longo ')
    expect(headerName(AMP_SLOTS, a)).toBe('Acao Plexi 19')
    expect(a[17]).toBe(0)
    expect(Array.from(a.subarray(18))).toEqual(Array(14).fill(7))
    const ir = new Uint8Array(32); ir.set([0x43, 0x41, 0x42, 0])
    expect(headerName(IR_SLOTS, withSlotName(IR_SLOTS, ir, 'Fender 52 Edge 57'))).toBe('Fender 52 Edge')
    expect(() => withSlotName(AMP_SLOTS, amp, ' ç ')).not.toThrow()
    expect(() => withSlotName(AMP_SLOTS, amp, '  ')).toThrow()
  })
})

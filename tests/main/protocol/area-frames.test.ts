import { describe, it, expect } from 'vitest'
import { buildAreaRead, buildAreaWrite, parseAreaRead, buildLoopbackRead, buildLoopbackWrite, parseLoopback, buildParamWrite } from '@main/protocol/mvave-codec'
import { packJieli } from '@main/protocol/jieli-pack'

const bytes = (s: string) => s.split(' ').map((h) => parseInt(h, 16))
const answer = (area: number, off: number, data: number[]) => {
  const body = [0, area, off & 255, (off >>> 8) & 255, (off >>> 16) & 255, (off >>> 24) & 255, data.length, 0, 0, ...data]
  const raw = [0x00, 0x59, 0x23, (body.length - 1) & 255, 0, ...body, ~body.reduce((a, b) => a + b, 0) & 255]
  return [0xf0, ...Array.from(packJieli(raw)).slice(0, Math.ceil((raw.length * 8) / 7)), 0xf7]
}

describe('quadros genéricos de área', () => {
  it('leitura da tabela inteira = frame replay do M-EFCS (antigo 60 5e)', () => {
    expect(Array.from(buildAreaRead(4, 0, 758))).toEqual(bytes('F0 00 32 0D 41 00 00 00 02 00 00 00 00 60 5E 00 00 03 00 F7'))
  })
  it('escrita genérica = escrita de knob do app', () => {
    expect(Array.from(buildAreaWrite(4, 0x10000006, 90))).toEqual(Array.from(buildParamWrite(6, 90)))
  })
  it('parseAreaRead confere a soma e devolve área, offset e dados', () => {
    expect(parseAreaRead(answer(4, 0xd0000000, [1]))).toEqual({ area: 4, off: 0xd0000000, data: [1] })
    const bad = answer(4, 0xd0000000, [1]); bad[bad.length - 2] ^= 1
    expect(parseAreaRead(bad)).toBeNull()
  })
})

describe('loopback (área 4, 0xD0000000)', () => {
  it('frames iguais aos testados no pedal', () => {
    expect(Array.from(buildLoopbackRead())).toEqual(bytes('F0 00 32 0D 41 00 00 00 02 00 00 00 00 1D 00 00 00 2A 00 F7'))
    expect(Array.from(buildLoopbackWrite(false))).toEqual(bytes('F0 00 32 09 49 00 00 00 02 00 00 00 00 1D 00 00 00 00 54 00 F7'))
    expect(Array.from(buildLoopbackWrite(true))).toEqual(bytes('F0 00 32 09 49 00 00 00 02 00 00 00 00 1D 00 00 00 01 52 00 F7'))
  })
  it('parseLoopback: 1 → true, 0 → false, outro valor ou sem resposta → null', () => {
    expect(parseLoopback([answer(4, 0xd0000000, [1])])).toBe(true)
    expect(parseLoopback([answer(4, 0xd0000000, [0])])).toBe(false)
    expect(parseLoopback([answer(4, 0xd0000000, [7])])).toBeNull()
    expect(parseLoopback([answer(4, 0x20000000, [1])])).toBeNull()
    expect(parseLoopback([])).toBeNull()
  })
})

describe('apagar setor e gravar bloco (área 5, memória USR)', () => {
  it('apagar = frames capturados do "Restore Amp/Cab" do M-EFCS', async () => {
    const { buildAreaErase } = await import('@main/protocol/mvave-codec')
    expect(Array.from(buildAreaErase(5, 0x70000000))).toEqual(bytes('F0 00 32 05 29 00 00 40 02 00 00 00 00 27 11 F7'))
    expect(Array.from(buildAreaErase(5, 0x70001000))).toEqual(bytes('F0 00 32 05 29 00 00 40 02 00 20 00 00 27 0F F7'))
  })
  it('gravar bloco: cabeçalho com área, offset e tamanho; 1 byte = escrita simples', async () => {
    const { buildAreaWriteBlock } = await import('@main/protocol/mvave-codec')
    const { unpackJieli } = await import('@main/protocol/jieli-pack')
    const data = Array.from({ length: 1015 }, (_, i) => (i * 13) & 255)
    const f = Array.from(buildAreaWriteBlock(5, 0x70024000, data))
    const r = Array.from(unpackJieli(f.slice(1, -1)))
    expect(r.slice(0, 14)).toEqual([0x00, 0x59, 0x22, 0xff, 0x03, 0x00, 0x05, 0x00, 0x40, 0x02, 0x70, 0xf7, 0x03, 0x00])
    expect(r.slice(14, 14 + 1015)).toEqual(data)
    expect(Array.from(buildAreaWriteBlock(4, 0x10000006, [90]))).toEqual(Array.from(buildParamWrite(6, 90)))
    expect(() => buildAreaWriteBlock(5, 0, new Array(1016).fill(0))).toThrow()
  })
})

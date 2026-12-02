import { describe, it, expect } from 'vitest'
import { encodeAtkg, parseAtkg, diffSlots, ATKG_SIZE } from '@main/protocol/atkg'

const slot = (i: number) => [1, 0, 0, 1, 50, i % 9, 99, 63, 63, 63, 100, 0, 0, 0, 0, 61, 0, i % 9, 255, 128, 0]
const raw = () => Uint8Array.from(Array.from({ length: 36 }, (_, i) => slot(i)).flat())

describe('atkg', () => {
  it('ida e volta: A5 5A + 36 × 21 bytes', () => {
    const file = encodeAtkg(raw())
    expect(file.length).toBe(ATKG_SIZE)
    expect([file[0], file[1]]).toEqual([0xa5, 0x5a])
    expect(parseAtkg(file)).toEqual(raw())
  })

  it('recusa tamanho e cabeçalho errados', () => {
    expect(() => parseAtkg(new Uint8Array(757))).toThrow(/758/)
    const file = encodeAtkg(raw())
    file[0] = 0
    expect(() => parseAtkg(file)).toThrow(/cabeçalho|header/i)
  })

  it.each([
    [0, 2, 'liga/desliga'],
    [6, 128, 'knob'],
    [5, 9, 'amp'],
    [17, 9, 'IR'],
  ])('recusa byte %i = %i (%s) e diz qual preset', (addr, value) => {
    const r = raw()
    r[21 * 35 + addr] = value
    expect(() => parseAtkg(encodeAtkg(r))).toThrow(/9D/)
  })

  it('aceita cores de 0 a 255', () => {
    const r = raw()
    r[18] = 255
    r[20] = 0
    expect(() => parseAtkg(encodeAtkg(r))).not.toThrow()
  })

  it('encodeAtkg recusa dados com tamanho errado', () => {
    expect(() => encodeAtkg(new Uint8Array(10))).toThrow()
  })

  it('diffSlots lista os slots diferentes', () => {
    const a = raw()
    const b = raw()
    b[21 * 3 + 6] = 1
    b[21 * 35] = 0
    expect(diffSlots(a, b)).toEqual([3, 35])
    expect(diffSlots(a, raw())).toEqual([])
  })
})

describe('tkg (um preset, formato do app oficial)', () => {
  it('ida e volta com 21 bytes, sem cabeçalho', async () => {
    const { encodeTkg, parseTkg } = await import('@main/protocol/atkg')
    const raw = Uint8Array.from(slot(4))
    expect(encodeTkg(raw)).toEqual(raw)
    expect(parseTkg(encodeTkg(raw))).toEqual(raw)
  })

  it('recusa tamanho errado e indica o backup quando o arquivo tem 758 bytes', async () => {
    const { parseTkg } = await import('@main/protocol/atkg')
    expect(() => parseTkg(new Uint8Array(20))).toThrow(/21/)
    expect(() => parseTkg(encodeAtkg(raw()))).toThrow(/backup/i)
  })

  it('recusa valores fora da faixa', async () => {
    const { parseTkg } = await import('@main/protocol/atkg')
    const bad = Uint8Array.from(slot(1)); bad[17] = 9
    expect(() => parseTkg(bad)).toThrow(/byte 17/)
  })
})

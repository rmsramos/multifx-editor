import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { parseRestoreFile, FACTORY_FILES } from '@main/protocol/restore-file'
import { encodeAtkg } from '@main/protocol/atkg'

const slot = (i: number) => [1, 0, 0, 1, 50, i % 9, 99, 63, 63, 63, 100, 0, 0, 0, 0, 61, 0, i % 9, 255, 128, 0]
const raw = () => Uint8Array.from(Array.from({ length: 36 }, (_, i) => slot(i)).flat())
const mupgrade = (slots: { index: number; data: number[] }[], over: Record<string, unknown> = {}) => {
  const sha256 = createHash('sha256').update(JSON.stringify(slots)).digest('hex')
  return Buffer.from(JSON.stringify({ format: 'm-upgrade-tank-presets', schema: 1, device: 'TANK-Gv2_096', family: 'tankG', slotCount: 36, slotSize: 21, validSlots: slots, sha256, ...over }))
}

describe('parseRestoreFile', () => {
  it('.atkg comum: os 36 presets, sem reconhecimento de fábrica', () => {
    const r = parseRestoreFile('/x/meu.atkg', Buffer.from(encodeAtkg(raw())))
    expect(r.kind).toBe('backup')
    expect([...r.slots.keys()]).toHaveLength(36)
    expect(r.slots.get(35)).toEqual(Uint8Array.from(slot(35)))
  })

  it('reconhece os arquivos de fábrica oficiais pelo SHA-256, com qualquer nome', () => {
    expect(Object.keys(FACTORY_FILES)).toEqual([
      'f395a157219c826dd7d215b271b616b8b40a5c5f0b58e043877965bd6275a102',
      '206e7f9134302bd9c5bb3d8af701111cc13588a5d17d4ba0609f071ccd4f47df',
    ])
    expect(Object.values(FACTORY_FILES)).toEqual(['factory-am3', 'factory-am4'])
  })

  it('backup.json do M-UPGRADE: confere o hash e devolve só os slots presentes', () => {
    const r = parseRestoreFile('/x/backup.json', mupgrade([{ index: 0, data: slot(0) }, { index: 35, data: slot(35) }]))
    expect(r.kind).toBe('mupgrade')
    expect([...r.slots.keys()]).toEqual([0, 35])
  })

  it.each([
    ['hash que não bate', mupgrade([{ index: 0, data: slot(0) }], { sha256: '00' })],
    ['outra família', mupgrade([{ index: 0, data: slot(0) }], { family: 'tankB' })],
    ['índice repetido', mupgrade([{ index: 3, data: slot(3) }, { index: 3, data: slot(3) }])],
    ['índice fora da faixa', mupgrade([{ index: 36, data: slot(0) }])],
    ['valor fora da faixa', mupgrade([{ index: 2, data: [2, ...slot(2).slice(1)] }])],
    ['slot com tamanho errado', mupgrade([{ index: 2, data: slot(2).slice(1) }])],
    ['JSON que não é do M-UPGRADE', Buffer.from('{"a":1}')],
  ])('recusa backup.json com %s', (_n, data) => {
    expect(() => parseRestoreFile('/x/backup.json', data)).toThrow()
  })

  it('arquivo de 758 bytes com outra extensão (.bin) é lido como .atkg', () => {
    expect(parseRestoreFile('/x/qualquer.bin', Buffer.from(encodeAtkg(raw()))).kind).toBe('backup')
  })
})

import { describe, it, expect, beforeEach } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { IrService } from '@main/services/ir-service'
import { encodeWav24Mono } from '@main/protocol/wav'
import { buildCabSlot, parseCabSlot, IR_SLOT_SIZE, IR_REGION_OFFSET } from '@main/protocol/cab-ir'

const tail = new Uint8Array(IR_SLOT_SIZE - 20 - 6144).fill(0x33)
const decay = (n: number, k = 3) => Float32Array.from({ length: n }, (_, i) => Math.exp(-i / 150) * Math.cos(i / k))
const factorySlot = (n: number) => { const s = buildCabSlot(decay(2048, n + 1), 'x', tail); s.fill(0, 4, 18); return s }

class FakePedal {
  slots = Array.from({ length: 8 }, (_, i) => Buffer.from(factorySlot(i + 1)))
  writes: number[] = []
  async readIrSlot(slot: number) { return Buffer.from(this.slots[slot - 1]) }
  async readIrHeaders() { return this.slots.map((s) => Buffer.from(s.subarray(0, 20))) }
  async writeIrSlot(slot: number, data: Uint8Array) { this.writes.push(slot); this.slots[slot - 1] = Buffer.from(data) }
}

describe('IrService', () => {
  let pedal: FakePedal, dir: string, svc: IrService
  beforeEach(() => { pedal = new FakePedal(); dir = mkdtempSync(join(tmpdir(), 'ir-')); svc = new IrService(pedal, dir) })

  it('listNames: nome gravado ou null', async () => {
    pedal.slots[4] = Buffer.from(buildCabSlot(decay(100), 'Greenback', tail))
    const names = await svc.listNames()
    expect(names).toHaveLength(8)
    expect(names[4]).toBe('Greenback')
    expect(names.filter((n) => n === null)).toHaveLength(7)
  })

  it('prepareWav: lê o WAV, reamostra, usa a sobra atual do slot e o nome do arquivo', async () => {
    const wav = encodeWav24Mono(decay(2400), 48000)
    const plan = await svc.prepareWav(3, wav, '/x/Mesa 4x12 V30.wav')
    expect(plan.name).toBe('Mesa 4x12 V30')
    expect(plan.currentName).toBeNull()
    expect(Array.from(plan.data.subarray(20 + 6144))).toEqual(Array.from(tail))
    expect(parseCabSlot(plan.data).name).toBe('Mesa 4x12 V30')
  })

  it('write: guarda o slot anterior num backup e grava; igual ao atual não grava', async () => {
    const before = Buffer.from(pedal.slots[2])
    const plan = await svc.prepareWav(3, encodeWav24Mono(decay(500, 9), 44100), 'novo.wav')
    const r = await svc.write(3, plan.data)
    expect(r.status).toBe('written')
    expect(pedal.writes).toEqual([3])
    const files = readdirSync(dir)
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^ir3-.*\.bin$/)
    expect(readFileSync(join(dir, files[0])).equals(before)).toBe(true)
    expect(plan.current.equals(before)).toBe(true)
    expect((await svc.write(3, plan.data)).status).toBe('unchanged')
    expect(pedal.writes).toEqual([3])
  })

  it('restoreData: aceita um slot de 8 KB ou o arquivo de fábrica (pelo SHA-256); recusa o resto', () => {
    const one = factorySlot(5)
    expect(svc.restoreData(2, '/b/ir2.bin', Buffer.from(one))).toEqual({ data: one, kind: 'slot' })
    const factory = Buffer.alloc(0x34000, 0xab)
    for (let i = 0; i < 8; i++) Buffer.from(factorySlot(i + 10)).copy(factory, IR_REGION_OFFSET + i * IR_SLOT_SIZE)
    const sha = createHash('sha256').update(factory).digest('hex')
    svc = new IrService(pedal, dir, sha)
    const r = svc.restoreData(4, '/f/tankG_am3_ampCab.bin', factory, sha)
    expect(r.kind).toBe('factory')
    expect(Array.from(r.data)).toEqual(Array.from(factorySlot(13)))
    expect(() => svc.restoreData(4, '/f/outro.bin', factory, 'outro-sha')).toThrow()
    expect(() => svc.restoreData(4, '/f/x.bin', Buffer.alloc(IR_SLOT_SIZE))).toThrow()
  })

  it('exportWav: 2048 amostras em 24 bits / 44,1 kHz', async () => {
    const wav = await svc.exportWav(1)
    expect(wav.readUInt32LE(24)).toBe(44100)
    expect(wav.readUInt32LE(40)).toBe(2048 * 3)
  })
})

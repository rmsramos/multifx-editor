import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BackupService } from '@main/services/backup-service'
import { encodeAtkg } from '@main/protocol/atkg'

const base = () => Uint8Array.from(Array.from({ length: 36 * 21 }, (_, i) => (i % 21 === 6 ? 60 : i % 21 < 4 ? 1 : 0)))

function fakePedal(start = base()) {
  const flash = Uint8Array.from(start)
  let ram = Uint8Array.from(start)
  const log: string[] = []
  return {
    flash, log, get ram() { return ram },
    readAllPresets: vi.fn(async () => { log.push('ler'); return Uint8Array.from(ram) }),
    writeStoredPreset: vi.fn(async (i: number, raw: Uint8Array) => { log.push(`gravar ${i}`); ram.set(raw, i * 21) }),
    commitFlash: vi.fn(async () => { log.push('commit'); flash.set(ram) }),
    selectPreset: vi.fn(async (i: number) => { log.push(`selecionar ${i}`) }),
    breakSlot(i: number) { this.writeStoredPreset.mockImplementation(async (j: number, raw: Uint8Array) => { log.push(`gravar ${j}`); ram.set(raw, j * 21); if (j === i) ram[j * 21 + 6] = 0 }) },
    reset() { ram = Uint8Array.from(flash) },
  }
}

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'backup-test-')) })

describe('BackupService', () => {
  it('exporta o que está no pedal, no formato .atkg', async () => {
    const pedal = fakePedal()
    const file = await new BackupService(pedal, dir).exportAll()
    expect(file).toEqual(encodeAtkg(base()))
  })

  it('planeja: lista só os presets diferentes', async () => {
    const pedal = fakePedal()
    const target = base(); target[21 * 5 + 6] = 90; target[21 * 35 + 7] = 1
    expect(await new BackupService(pedal, dir).planRestore(target)).toEqual([5, 35])
  })

  it('restaura: backup automático antes, grava só os diferentes, um commit, confere e recarrega o atual', async () => {
    const pedal = fakePedal()
    const target = base(); target[21 * 5 + 6] = 90; target[21 * 35 + 7] = 1
    const result = await new BackupService(pedal, dir).restore(target, 12)
    expect(pedal.log).toEqual(['ler', 'gravar 5', 'gravar 35', 'commit', 'ler', 'selecionar 12'])
    expect(result.changed).toEqual([5, 35])
    expect(Uint8Array.from(pedal.flash)).toEqual(target)
    expect(readFileSync(result.autoBackup)).toEqual(Buffer.from(encodeAtkg(base())))
    expect(result.raw).toEqual(target)
  })

  it('sem diferenças: não grava nem faz backup automático', async () => {
    const pedal = fakePedal()
    const result = await new BackupService(pedal, dir).restore(base(), 0)
    expect(pedal.writeStoredPreset).not.toHaveBeenCalled()
    expect(pedal.commitFlash).not.toHaveBeenCalled()
    expect(result.changed).toEqual([])
    expect(readdirSync(dir)).toEqual([])
  })

  it('conferência falha: não seleciona e diz quais presets ficaram diferentes', async () => {
    const pedal = fakePedal()
    pedal.breakSlot(5)
    const target = base(); target[21 * 5 + 6] = 90; target[21 * 9 + 6] = 91
    await expect(new BackupService(pedal, dir).restore(target, 0)).rejects.toThrow(/2B/)
    expect(pedal.selectPreset).not.toHaveBeenCalled()
    expect(readdirSync(dir)).toHaveLength(1) // o backup automático continua lá
  })

  it('erro numa gravação: não faz commit', async () => {
    const pedal = fakePedal()
    pedal.writeStoredPreset.mockRejectedValueOnce(new Error('sem ACK'))
    const target = base(); target[21 * 5 + 6] = 90
    await expect(new BackupService(pedal, dir).restore(target, 0)).rejects.toThrow('sem ACK')
    expect(pedal.commitFlash).not.toHaveBeenCalled()
  })

  it('mantém só os 20 backups automáticos mais recentes', async () => {
    for (let i = 0; i < 22; i++) writeFileSync(join(dir, `auto-2026-01-${String(i + 1).padStart(2, '0')}T00-00-00-000Z.atkg`), 'x')
    writeFileSync(join(dir, 'meu-arquivo.txt'), 'não mexer')
    const pedal = fakePedal()
    const target = base(); target[6] = 1
    const { autoBackup } = await new BackupService(pedal, dir).restore(target, 0)
    const files = readdirSync(dir).filter((f) => f.endsWith('.atkg'))
    expect(files).toHaveLength(20)
    expect(files).toContain(autoBackup.split('/').at(-1))
    expect(files).not.toContain('auto-2026-01-01T00-00-00-000Z.atkg')
    expect(readdirSync(dir)).toContain('meu-arquivo.txt')
  })
})

describe('BackupService: restauração parcial (backup do M-UPGRADE sem todos os slots)', () => {
  it('grava só os slots informados que diferem; os ausentes ficam como estão', async () => {
    const pedal = fakePedal()
    const slots = new Map<number, Uint8Array>([
      [2, Uint8Array.from(base().subarray(42, 63))], // igual ao pedal
      [7, Uint8Array.from({ length: 21 }, (_, k) => (k === 6 ? 99 : base()[7 * 21 + k]))],
    ])
    expect(await new BackupService(pedal, dir).planRestore(slots)).toEqual([7])
    const result = await new BackupService(pedal, dir).restore(slots, 0)
    expect(result.changed).toEqual([7])
    expect(pedal.writeStoredPreset).toHaveBeenCalledTimes(1)
    expect(pedal.ram[7 * 21 + 6]).toBe(99)
  })
})

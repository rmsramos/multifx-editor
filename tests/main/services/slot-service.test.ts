import { describe, it, expect, vi } from 'vitest'
import { SlotService } from '@main/services/slot-service'

const bytes = (n: number) => Uint8Array.from({ length: 21 }, (_, k) => (k < 4 ? 1 : k === 5 || k === 17 ? n % 9 : (n * 7 + k) % 128))

function fakePedal() {
  const stored = new Map<number, Uint8Array>([[3, bytes(3)], [20, bytes(20)]])
  const log: string[] = []
  return {
    stored, log,
    readStoredPreset: vi.fn(async (i: number) => { log.push(`ler ${i}`); return Uint8Array.from(stored.get(i)!) }),
    writeStoredPreset: vi.fn(async (i: number, raw: Uint8Array) => { log.push(`gravar ${i}`); stored.set(i, Uint8Array.from(raw)) }),
    commitFlash: vi.fn(async () => { log.push('commit') }),
  }
}

describe('SlotService.swap', () => {
  it('lê os dois, grava cruzado, um commit, relê e devolve os novos conteúdos', async () => {
    const pedal = fakePedal()
    const result = await new SlotService(pedal).swap(3, 20)
    expect(pedal.log).toEqual(['ler 3', 'ler 20', 'gravar 3', 'gravar 20', 'commit', 'ler 3', 'ler 20'])
    expect(result.a).toEqual(bytes(20))
    expect(result.b).toEqual(bytes(3))
  })

  it('conferência falha: erro dizendo os presets envolvidos', async () => {
    const pedal = fakePedal()
    pedal.writeStoredPreset.mockImplementation(async (i: number) => { pedal.log.push(`gravar ${i}`) }) // não grava de verdade
    await expect(new SlotService(pedal).swap(3, 20)).rejects.toThrow(/1D.*6A|6A.*1D/)
  })

  it('gravação falha: não faz commit', async () => {
    const pedal = fakePedal()
    pedal.writeStoredPreset.mockRejectedValueOnce(new Error('sem ACK'))
    await expect(new SlotService(pedal).swap(3, 20)).rejects.toThrow('sem ACK')
    expect(pedal.commitFlash).not.toHaveBeenCalled()
  })

  it('recusa trocar um preset com ele mesmo ou índices inválidos', async () => {
    const pedal = fakePedal()
    await expect(new SlotService(pedal).swap(3, 3)).rejects.toThrow()
    await expect(new SlotService(pedal).swap(3, 36)).rejects.toThrow()
    expect(pedal.readStoredPreset).not.toHaveBeenCalled()
  })
})

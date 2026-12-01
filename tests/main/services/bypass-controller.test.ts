import { describe, it, expect, vi } from 'vitest'
import { BypassController } from '@main/services/bypass-controller'
import type { PedalStatus, SystemMode } from '@shared/types/device'

/** Pedal simulado como o real (v99): sair do bypass recarrega o preset e cai em NORMAL. */
function fakePedal(mode: SystemMode = 'normal') {
  const log: string[] = []
  const state = { mode, bypass: false }
  return {
    log,
    state,
    readStatus: vi.fn(async (): Promise<PedalStatus> => state.bypass
      ? { bankIndex: 8, slotIndex: null, mode: null, bypass: true }
      : { bankIndex: 8, slotIndex: 2, mode: state.mode, bypass: false }),
    setBypass: vi.fn(async (on: boolean, index: number) => {
      log.push(`bypass ${on} ${index}`)
      state.bypass = on
      if (!on) state.mode = 'normal'
    }),
    setSystemMode: vi.fn(async (target: SystemMode) => {
      log.push(`modo ${target}`)
      state.mode = target
      return target
    }),
  }
}

describe('BypassController', () => {
  it('ao desligar, avisa que o buffer foi recarregado; em NORMAL não mexe no modo', async () => {
    const pedal = fakePedal('normal')
    const bypass = new BypassController(pedal, () => pedal.log.push('recarregou'))
    await bypass.set(true, 34)
    await bypass.set(false, 34)
    expect(pedal.log).toEqual(['bypass true 34', 'bypass false 34', 'recarregou'])
  })

  it('volta ao LIVE quando o bypass foi ligado a partir dele, depois de avisar a recarga', async () => {
    const pedal = fakePedal('live')
    const bypass = new BypassController(pedal, () => pedal.log.push('recarregou'))
    await bypass.set(true, 34)
    await bypass.set(false, 34)
    expect(pedal.log).toEqual(['bypass true 34', 'bypass false 34', 'recarregou', 'modo live'])
    expect(pedal.state.mode).toBe('live')
  })

  it('ligar de novo com o bypass ativo não perde o modo guardado', async () => {
    const pedal = fakePedal('live')
    const bypass = new BypassController(pedal, () => {})
    await bypass.set(true, 34)
    await bypass.set(true, 34)
    await bypass.set(false, 34)
    expect(pedal.state.mode).toBe('live')
  })

  it('não reaproveita um LIVE antigo quando o bypass seguinte já começou fora do app', async () => {
    const pedal = fakePedal('live')
    const bypass = new BypassController(pedal, () => {})
    await bypass.set(true, 34)
    await bypass.set(false, 34)
    pedal.state.mode = 'normal'
    pedal.state.bypass = true
    pedal.setSystemMode.mockClear()
    await bypass.set(false, 34)
    expect(pedal.setSystemMode).not.toHaveBeenCalled()
  })

  it('esquece o LIVE se o bypass acabou por fora (forget)', async () => {
    const pedal = fakePedal('live')
    const bypass = new BypassController(pedal, () => {})
    await bypass.set(true, 34)
    bypass.forget()
    await bypass.set(false, 34)
    expect(pedal.setSystemMode).not.toHaveBeenCalled()
  })

  it('falha só na volta ao LIVE não derruba a saída do bypass', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const pedal = fakePedal('live')
    pedal.setSystemMode.mockRejectedValueOnce(new Error('timeout'))
    const bypass = new BypassController(pedal, () => {})
    await bypass.set(true, 34)
    await expect(bypass.set(false, 34)).resolves.toBeUndefined()
    error.mockRestore()
  })

  it('propaga a falha do comando de bypass e não avisa recarga', async () => {
    const pedal = fakePedal()
    const reloaded = vi.fn()
    pedal.setBypass.mockRejectedValue(new Error('sem ACK'))
    const bypass = new BypassController(pedal, reloaded)
    await expect(bypass.set(false, 34)).rejects.toThrow('sem ACK')
    expect(reloaded).not.toHaveBeenCalled()
  })
})

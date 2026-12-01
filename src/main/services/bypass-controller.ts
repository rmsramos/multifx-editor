import type { PedalStatus, SystemMode } from '../../shared/types/device'

interface BypassPedal {
  readStatus(): Promise<PedalStatus>
  setBypass(on: boolean, index: number): Promise<void>
  setSystemMode(target: SystemMode): Promise<SystemMode>
}

/**
 * Liga/desliga o bypass compensando dois efeitos do pedal (medidos na v99, 2026-12-01):
 * sair do bypass recarrega o preset da flash (os ajustes não salvos somem do buffer) e
 * sempre cai em NORMAL, mesmo que o bypass tenha sido ligado no LIVE.
 */
export class BypassController {
  private modeBefore: SystemMode | null = null

  /** `onBufferReloaded`: o último estado aplicado ao pedal deixou de valer. */
  constructor(private pedal: BypassPedal, private onBufferReloaded: () => void) {}

  async set(on: boolean, index: number): Promise<void> {
    if (on) {
      const status = await this.pedal.readStatus()
      if (status.bypass) return // já ligado: mantém o modo guardado
      await this.pedal.setBypass(true, index)
      this.modeBefore = status.mode
      return
    }
    await this.pedal.setBypass(false, index)
    this.onBufferReloaded()
    const restoreLive = this.modeBefore === 'live'
    this.modeBefore = null
    if (!restoreLive) return
    try {
      await this.pedal.setSystemMode('live')
    } catch (error) {
      // O bypass já saiu; o monitor mostra o modo em que o pedal ficou.
      console.error('Falha ao voltar ao modo LIVE após o bypass:', error)
    }
  }

  /** O bypass acabou por fora (troca de preset, footswitch, reconexão): o modo guardado não vale mais. */
  forget(): void {
    this.modeBefore = null
  }
}

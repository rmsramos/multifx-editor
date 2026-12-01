import type { PedalStatus } from '../../shared/types/device'

/**
 * Sessão do afinador na tela. No modo afinador do pedal o áudio USB fica mudo, então a
 * sessão usa o bypass e o desfaz ao fechar, mas só se foi ela que o ligou.
 * `isOpen()` também libera a permissão de áudio do renderer (ver handlers.ts).
 */
export class ScreenTuner {
  private audioAllowed = false
  /** Preset cujo bypass a sessão ligou e ainda precisa desligar; null = nada a desfazer. */
  private ownedIndex: number | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private getAudioName: () => Promise<string | null>,
    private readStatus: () => Promise<PedalStatus>,
    private setBypass: (on: boolean, index: number) => Promise<void>
  ) {}

  isOpen(): boolean {
    return this.audioAllowed
  }

  open(index: number): Promise<{ audioName: string }> {
    return this.enqueue(async () => {
      const audioName = await this.getAudioName()
      if (!audioName) throw new Error('Placa de som do pedal não encontrada')
      const status = await this.readStatus()
      if (status.mode === 'tuner') throw new Error('Afinador do pedal ativo: o áudio USB fica mudo')
      if (!status.bypass) {
        await this.setBypass(true, index)
        this.ownedIndex = index
      }
      this.audioAllowed = true
      return { audioName }
    })
  }

  /** Devolve true se desligou o bypass (o pedal recarregou o preset salvo). */
  close(): Promise<boolean> {
    return this.enqueue(async () => {
      this.audioAllowed = false
      if (this.ownedIndex === null) return false
      const { bypass } = await this.readStatus()
      if (bypass) await this.setBypass(false, this.ownedIndex)
      this.ownedIndex = null // só depois do sucesso: se falhar, dá para tentar de novo
      return bypass
    })
  }

  /** O bypass acabou por fora ou o pedal desconectou: encerra sem tocar no pedal. */
  abandon(): void {
    this.audioAllowed = false
    this.ownedIndex = null
  }

  /** Abrir e fechar nunca se cruzam: fechar durante a abertura espera e desfaz. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn)
    this.queue = run.then(() => undefined, () => undefined)
    return run
  }
}

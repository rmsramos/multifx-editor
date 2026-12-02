import { PRESET_SLOTS } from '../../shared/constants'

interface SlotPedal {
  readStoredPreset(index: number): Promise<Uint8Array>
  writeStoredPreset(index: number, raw: Uint8Array): Promise<void>
  commitFlash(): Promise<void>
}

const label = (i: number) => `${Math.floor(i / 4) + 1}${PRESET_SLOTS[i % 4]}`
const same = (x: Uint8Array, y: Uint8Array) => x.length === y.length && x.every((v, k) => v === y[k])

/** Operações entre slots salvos: hoje, trocar dois presets de lugar (como o "Swap" do app oficial). */
export class SlotService {
  constructor(private pedal: SlotPedal) {}

  /** Troca as versões salvas de a e b, com um commit e conferência. Devolve o novo conteúdo de cada slot. */
  async swap(a: number, b: number): Promise<{ a: Uint8Array; b: Uint8Array }> {
    if (a === b || ![a, b].every((i) => Number.isInteger(i) && i >= 0 && i <= 35)) throw new Error(`Troca inválida: ${a} e ${b}`)
    const rawA = await this.pedal.readStoredPreset(a)
    const rawB = await this.pedal.readStoredPreset(b)
    await this.pedal.writeStoredPreset(a, rawB)
    await this.pedal.writeStoredPreset(b, rawA)
    await this.pedal.commitFlash()
    const newA = await this.pedal.readStoredPreset(a)
    const newB = await this.pedal.readStoredPreset(b)
    if (!same(newA, rawB) || !same(newB, rawA)) throw new Error(`A troca de ${label(a)} e ${label(b)} não foi confirmada pelo pedal`)
    return { a: newA, b: newB }
  }
}

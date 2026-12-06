import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { FACTORY_AMPCAB_SHA256 } from '../protocol/cab-ir'
import { hasMagic, headerName, slotOffset, type UsrSlotKind } from '../protocol/usr-slots'

/** O que o serviço precisa do pedal para um tipo de slot (amp ou IR). */
export interface SlotPedal {
  readSlot(slot: number): Promise<Buffer>
  readHeaders(): Promise<Buffer[]>
  writeSlot(slot: number, data: Uint8Array): Promise<void>
}

export type SlotWriteOutcome = { status: 'unchanged' } | { status: 'written'; autoBackup: string }

export type SlotUndoOutcome =
  | { status: 'none' }
  | { status: 'cancelled' }
  | { status: 'written'; autoBackup: string; date: string; name: string | null }

const STAMP = '(\\d{4}-\\d\\d-\\d\\dT\\d\\d-\\d\\d-\\d\\d-\\d{3}Z)'
const stampToIso = (stamp: string) => stamp.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, 'T$1:$2:$3.$4Z')

/**
 * Slots de modelo do pedal (amps ou IRs): nomes, cópias automáticas, voltar ao anterior e restauração.
 *
 * Cópias: `<tipo><n>-<carimbo>.bin` antes de cada troca (histórico de "voltar ao anterior");
 * `.desfeito.bin` = cópia feita ao desfazer (guardada, fora do histórico); `.usado.bin` = cópia já usada.
 * Nenhuma é apagada.
 */
export class ModelSlotService {
  private readonly regular: RegExp

  constructor(
    readonly slotKind: UsrSlotKind,
    protected readonly slots: SlotPedal,
    private readonly backupDir: string,
    private readonly factorySha256 = FACTORY_AMPCAB_SHA256,
  ) {
    this.regular = new RegExp(`^${slotKind.kind}([1-9])-${STAMP}\\.bin$`)
  }

  async listNames(): Promise<(string | null)[]> {
    return (await this.slots.readHeaders()).map((h) => headerName(this.slotKind, h))
  }

  /** O slot como está no pedal agora. */
  readSlot(slot: number): Promise<Buffer> {
    return this.slots.readSlot(slot)
  }

  /** Dados para restaurar: um slot inteiro (cópia) ou o `tankG_am3_ampCab.bin` do M-EFCS (pelo SHA-256). */
  restoreData(slot: number, _filePath: string, file: Buffer, sha256 = createHash('sha256').update(file).digest('hex')): { data: Uint8Array; kind: 'slot' | 'factory' } {
    if (file.length === this.slotKind.size && hasMagic(this.slotKind, file)) return { data: Uint8Array.from(file), kind: 'slot' }
    if (sha256 === this.factorySha256) {
      const start = slotOffset(this.slotKind, slot)
      return { data: Uint8Array.from(file.subarray(start, start + this.slotKind.size)), kind: 'factory' }
    }
    throw new Error(`Arquivo não reconhecido: use uma cópia de ${this.slotKind.kind} (${this.slotKind.size} bytes) ou o tankG_am3_ampCab.bin do M-EFCS`)
  }

  /** Cópias do histórico do slot, da mais nova para a mais antiga. */
  private async history(slot: number): Promise<{ path: string; date: string }[]> {
    const files = await fs.readdir(this.backupDir).catch(() => [] as string[])
    return files
      .map((f) => ({ f, m: this.regular.exec(f) }))
      .filter((x) => x.m && Number(x.m[1]) === slot)
      .sort((a, b) => (a.f < b.f ? 1 : -1))
      .map((x) => ({ path: join(this.backupDir, x.f), date: stampToIso(x.m![2]) }))
  }

  /** Data (ISO) da cópia mais recente de cada slot, para "Voltar ao anterior"; null = sem cópia. */
  async restoreInfo(): Promise<{ previous: (string | null)[] }> {
    const previous: (string | null)[] = []
    for (let slot = 1; slot <= this.slotKind.count; slot++) previous.push((await this.history(slot))[0]?.date ?? null)
    return { previous }
  }

  /** A cópia mais nova do histórico que difere do slot atual; as iguais são marcadas como usadas. */
  async undoTarget(slot: number, current: Buffer): Promise<{ path: string; date: string; data: Buffer } | null> {
    for (const entry of await this.history(slot)) {
      const data = await fs.readFile(entry.path)
      if (data.length === this.slotKind.size && hasMagic(this.slotKind, data) && !data.equals(current)) return { ...entry, data }
      await this.markUsed(entry.path)
    }
    return null
  }

  private markUsed(path: string): Promise<void> {
    return fs.rename(path, path.replace(/\.bin$/, '.usado.bin'))
  }

  /**
   * Volta o slot ao modelo anterior (um passo por vez). `confirm` recebe a data e o nome da cópia; false cancela.
   * A cópia usada sai do histórico e o modelo desfeito é guardado à parte, então repetir recua mais um passo.
   */
  async undo(slot: number, confirm: (date: string, name: string | null) => Promise<boolean> = async () => true): Promise<SlotUndoOutcome> {
    const current = await this.slots.readSlot(slot)
    const target = await this.undoTarget(slot, current)
    if (!target) return { status: 'none' }
    const name = headerName(this.slotKind, target.data)
    if (!(await confirm(target.date, name))) return { status: 'cancelled' }
    const outcome = await this.write(slot, target.data, current, 'desfeito')
    await this.markUsed(target.path)
    return { status: 'written', autoBackup: outcome.status === 'written' ? outcome.autoBackup : '', date: target.date, name }
  }

  /**
   * Grava o slot guardando antes o conteúdo atual numa cópia; não grava se já for igual.
   * `current` = o slot já lido do pedal (evita ler de novo; só o app grava nessa memória).
   */
  async write(slot: number, data: Uint8Array, current?: Buffer, tag?: 'desfeito'): Promise<SlotWriteOutcome> {
    current ??= await this.slots.readSlot(slot)
    if (current.equals(Buffer.from(data))) return { status: 'unchanged' }
    await fs.mkdir(this.backupDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const autoBackup = join(this.backupDir, `${this.slotKind.kind}${slot}-${stamp}${tag ? `.${tag}` : ''}.bin`)
    await fs.writeFile(autoBackup, current, { mode: 0o444 })
    await this.slots.writeSlot(slot, data)
    return { status: 'written', autoBackup }
  }
}

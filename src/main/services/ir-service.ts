import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { basename, extname, join } from 'node:path'
import { parseWav, encodeWav24Mono } from '../protocol/wav'
import {
  buildCabSlot,
  parseCabSlot,
  resample,
  slotDisplayName,
  FACTORY_AMPCAB_SHA256,
  IR_REGION_OFFSET,
  IR_SAMPLE_RATE,
  IR_SAMPLES,
  IR_SLOT_SIZE,
} from '../protocol/cab-ir'

interface IrPedal {
  readIrSlot(slot: number): Promise<Buffer>
  readIrHeaders(): Promise<Buffer[]>
  writeIrSlot(slot: number, data: Uint8Array): Promise<void>
}

export interface IrImportPlan {
  data: Uint8Array
  /** O slot como está no pedal agora (lido uma vez e reaproveitado no backup). */
  current: Buffer
  name: string
  currentName: string | null
}

export type IrWriteOutcome = { status: 'unchanged' } | { status: 'written'; autoBackup: string }

export type IrUndoOutcome =
  | { status: 'none' }
  | { status: 'cancelled' }
  | { status: 'written'; autoBackup: string; date: string; name: string | null }

/**
 * Cópias automáticas: `ir<n>-<carimbo>.bin` antes de cada troca (histórico para "voltar ao anterior");
 * `.desfeito.bin` = cópia feita ao desfazer (fica guardada, mas não entra no histórico);
 * `.usado.bin` = cópia já usada para desfazer. Nenhuma é apagada.
 */
const REGULAR = /^ir([1-8])-(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z)\.bin$/
const stampToIso = (stamp: string) => stamp.replace(/T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z$/, 'T$1:$2:$3.$4Z')

const SAMPLES_START = 20 + 3 * IR_SAMPLES
const isCab = (d: Uint8Array) => d.length === IR_SLOT_SIZE && d[0] === 0x43 && d[1] === 0x41 && d[2] === 0x42 && d[3] === 0

/** Os 8 slots de IR do pedal: nomes, importação de .wav, restauração e exportação. */
export class IrService {
  constructor(
    private readonly pedal: IrPedal,
    private readonly backupDir: string,
    private readonly factorySha256 = FACTORY_AMPCAB_SHA256,
  ) {}

  async listNames(): Promise<(string | null)[]> {
    return (await this.pedal.readIrHeaders()).map((h) => slotDisplayName(h))
  }

  /** Monta o slot a partir de um .wav, sem gravar. Mantém os bytes finais que o slot já tem. */
  async prepareWav(slot: number, wav: Buffer, filePath: string): Promise<IrImportPlan> {
    const audio = parseWav(wav)
    const samples = resample(audio.samples.subarray(0, Math.ceil(((IR_SAMPLES + 64) * audio.sampleRate) / IR_SAMPLE_RATE)), audio.sampleRate, IR_SAMPLE_RATE)
    const current = await this.pedal.readIrSlot(slot)
    const data = buildCabSlot(samples, basename(filePath, extname(filePath)), current.subarray(SAMPLES_START))
    return { data, current, name: parseCabSlot(data).name ?? 'IR', currentName: slotDisplayName(current) }
  }

  /** Dados de um slot para restaurar: um slot de 8 KB (backup) ou o `tankG_am3_ampCab.bin` do M-EFCS. */
  restoreData(slot: number, _filePath: string, file: Buffer, sha256 = createHash('sha256').update(file).digest('hex')): { data: Uint8Array; kind: 'slot' | 'factory' } {
    if (file.length === IR_SLOT_SIZE && isCab(file)) return { data: Uint8Array.from(file), kind: 'slot' }
    if (sha256 === this.factorySha256) {
      const start = IR_REGION_OFFSET + (slot - 1) * IR_SLOT_SIZE
      return { data: Uint8Array.from(file.subarray(start, start + IR_SLOT_SIZE)), kind: 'factory' }
    }
    throw new Error('Arquivo não reconhecido: use um backup de IR (.bin de 8 KB) ou o tankG_am3_ampCab.bin do M-EFCS')
  }

  /** O slot como está no pedal agora. */
  readSlot(slot: number): Promise<Buffer> {
    return this.pedal.readIrSlot(slot)
  }

  /** Cópias do histórico do slot, da mais nova para a mais antiga. */
  private async history(slot: number): Promise<{ path: string; date: string }[]> {
    const files = await fs.readdir(this.backupDir).catch(() => [] as string[])
    return files
      .map((f) => ({ f, m: REGULAR.exec(f) }))
      .filter((x) => x.m && Number(x.m[1]) === slot)
      .sort((a, b) => (a.f < b.f ? 1 : -1))
      .map((x) => ({ path: join(this.backupDir, x.f), date: stampToIso(x.m![2]) }))
  }

  /** Data (ISO) da cópia mais recente de cada slot, para "Voltar ao anterior"; null = sem cópia. */
  async restoreInfo(): Promise<{ previous: (string | null)[] }> {
    const previous: (string | null)[] = []
    for (let slot = 1; slot <= 8; slot++) previous.push((await this.history(slot))[0]?.date ?? null)
    return { previous }
  }

  /** A cópia mais nova do histórico que difere do slot atual; as iguais são marcadas como usadas. */
  async undoTarget(slot: number, current: Buffer): Promise<{ path: string; date: string; data: Buffer } | null> {
    for (const entry of await this.history(slot)) {
      const data = await fs.readFile(entry.path)
      if (data.length === IR_SLOT_SIZE && isCab(data) && !data.equals(current)) return { ...entry, data }
      await this.markUsed(entry.path)
    }
    return null
  }

  private markUsed(path: string): Promise<void> {
    return fs.rename(path, path.replace(/\.bin$/, '.usado.bin'))
  }

  /**
   * Volta o slot ao IR anterior (um passo por vez). `confirm` recebe a data e o nome da cópia; false cancela.
   * A cópia usada sai do histórico e o IR desfeito é guardado à parte, então repetir recua mais um passo.
   */
  async undo(slot: number, confirm: (date: string, name: string | null) => Promise<boolean> = async () => true): Promise<IrUndoOutcome> {
    const current = await this.pedal.readIrSlot(slot)
    const target = await this.undoTarget(slot, current)
    if (!target) return { status: 'none' }
    const name = slotDisplayName(target.data)
    if (!(await confirm(target.date, name))) return { status: 'cancelled' }
    const outcome = await this.write(slot, target.data, current, 'desfeito')
    await this.markUsed(target.path)
    return { status: 'written', autoBackup: outcome.status === 'written' ? outcome.autoBackup : '', date: target.date, name }
  }

  /**
   * Grava o slot guardando antes o conteúdo atual num backup; não grava se já for igual.
   * `current` = o slot já lido do pedal (evita ler de novo; só o app grava nessa memória).
   */
  async write(slot: number, data: Uint8Array, current?: Buffer, tag?: 'desfeito'): Promise<IrWriteOutcome> {
    current ??= await this.pedal.readIrSlot(slot)
    if (current.equals(Buffer.from(data))) return { status: 'unchanged' }
    await fs.mkdir(this.backupDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const autoBackup = join(this.backupDir, `ir${slot}-${stamp}${tag ? `.${tag}` : ''}.bin`)
    await fs.writeFile(autoBackup, current, { mode: 0o444 })
    await this.pedal.writeIrSlot(slot, data)
    return { status: 'written', autoBackup }
  }

  async exportWav(slot: number): Promise<Buffer> {
    return encodeWav24Mono(parseCabSlot(await this.pedal.readIrSlot(slot)).samples, IR_SAMPLE_RATE)
  }
}

import { basename, extname } from 'node:path'
import { parseWav, encodeWav24Mono } from '../protocol/wav'
import { buildCabSlot, parseCabSlot, resample, slotDisplayName, FACTORY_AMPCAB_SHA256, IR_SAMPLE_RATE, IR_SAMPLES } from '../protocol/cab-ir'
import { IR_SLOTS } from '../protocol/usr-slots'
import { ModelSlotService, type SlotWriteOutcome, type SlotUndoOutcome } from './model-slot-service'

interface IrPedal {
  readIrSlot(slot: number): Promise<Buffer>
  readIrHeaders(): Promise<Buffer[]>
  writeIrSlot(slot: number, data: Uint8Array): Promise<void>
}

export interface IrImportPlan {
  data: Uint8Array
  /** O slot como está no pedal agora (lido uma vez e reaproveitado na cópia). */
  current: Buffer
  name: string
  currentName: string | null
}

export type IrWriteOutcome = SlotWriteOutcome
export type IrUndoOutcome = SlotUndoOutcome

const SAMPLES_START = 20 + 3 * IR_SAMPLES

/** Os 8 slots de IR de gabinete: além do comum, importação de .wav e exportação. */
export class IrService extends ModelSlotService {
  constructor(pedal: IrPedal, backupDir: string, factorySha256 = FACTORY_AMPCAB_SHA256) {
    super(IR_SLOTS, { readSlot: (s) => pedal.readIrSlot(s), readHeaders: () => pedal.readIrHeaders(), writeSlot: (s, d) => pedal.writeIrSlot(s, d) }, backupDir, factorySha256)
  }

  /** Monta o slot a partir de um .wav, sem gravar. Mantém os bytes finais que o slot já tem. */
  async prepareWav(slot: number, wav: Buffer, filePath: string): Promise<IrImportPlan> {
    const audio = parseWav(wav)
    const samples = resample(audio.samples.subarray(0, Math.ceil(((IR_SAMPLES + 64) * audio.sampleRate) / IR_SAMPLE_RATE)), audio.sampleRate, IR_SAMPLE_RATE)
    const current = await this.readSlot(slot)
    const data = buildCabSlot(samples, basename(filePath, extname(filePath)), current.subarray(SAMPLES_START))
    return { data, current, name: parseCabSlot(data).name ?? 'IR', currentName: slotDisplayName(current) }
  }

  async exportWav(slot: number): Promise<Buffer> {
    return encodeWav24Mono(parseCabSlot(await this.readSlot(slot)).samples, IR_SAMPLE_RATE)
  }
}

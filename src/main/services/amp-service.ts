import { basename, extname } from 'node:path'
import { encodeNamA2 } from '../protocol/nam-a2'
import { FACTORY_AMPCAB_SHA256 } from '../protocol/cab-ir'
import { AMP_SLOTS, headerName, type UsrSlotKind } from '../protocol/usr-slots'
import { ModelSlotService } from './model-slot-service'

interface AmpPedal {
  readUsrSlot(k: UsrSlotKind, slot: number): Promise<Buffer>
  readUsrHeaders(k: UsrSlotKind): Promise<Buffer[]>
  writeUsrSlot(k: UsrSlotKind, slot: number, data: Uint8Array): Promise<void>
}

export interface AmpImportPlan {
  /** O slot inteiro (16 KB) como fica no pedal: o buffer do modelo e o resto FF. */
  data: Uint8Array
  current: Buffer
  name: string
  /** O modelo já inclui a caixa (captura "amp + gabinete"): o IR CAB do preset deve ficar desligado. */
  includesCab: boolean
}

/** Slot que o pedal guarda ao importar um amp: o buffer de 8 KB e o resto FF (medido no pedal v99). */
export function ampSlotFromBuffer(buffer: Uint8Array): Uint8Array {
  const slot = new Uint8Array(AMP_SLOTS.size).fill(0xff)
  slot.set(buffer)
  return slot
}

/**
 * Os 9 slots de amp. Tudo usa a gravação direta do slot (apagar + blocos + releitura), a mesma dos IRs.
 * O caminho do M-EFCS (área temporária, prévia, guardar F0) foi testado no v99: o pedal confirma o "guardar",
 * mas nem sempre grava; o slot que ele grava é o buffer de 8 KB seguido de FF, igual ao que gravamos direto.
 */
export class AmpService extends ModelSlotService {
  constructor(pedal: AmpPedal, backupDir: string, factorySha256 = FACTORY_AMPCAB_SHA256) {
    super(
      AMP_SLOTS,
      {
        readSlot: (s) => pedal.readUsrSlot(AMP_SLOTS, s),
        readHeaders: () => pedal.readUsrHeaders(AMP_SLOTS),
        // O pedal recarrega sozinho o amp em uso quando o slot dele é regravado (teste de escuta, 2026-12-06).
        writeSlot: (s, d) => pedal.writeUsrSlot(AMP_SLOTS, s, d),
      },
      backupDir,
      factorySha256,
    )
  }

  /** Converte um .nam (A2) para o slot, sem gravar. Nome: o do modelo, senão o do arquivo. */
  async prepareNam(slot: number, file: Buffer, filePath: string): Promise<AmpImportPlan> {
    let model: unknown
    try {
      model = JSON.parse(file.toString('utf8'))
    } catch {
      throw new Error('O arquivo não é um modelo NAM (.nam)')
    }
    const meta = (model as { metadata?: { name?: unknown; gear_type?: unknown } }).metadata ?? {}
    const { buffer } = encodeNamA2(model, typeof meta.name === 'string' && meta.name.trim() ? meta.name : basename(filePath, extname(filePath)))
    const current = await this.readSlot(slot)
    const data = ampSlotFromBuffer(buffer)
    return { data, current, name: headerName(AMP_SLOTS, data) ?? 'NAM', includesCab: meta.gear_type === 'amp_cab' }
  }
}

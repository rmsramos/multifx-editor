import { createHash } from 'node:crypto'
import { invalidByte, parseAtkg } from './atkg'
import { PRESET_BYTE_LENGTH } from './preset-codec'

import type { RestoreKind } from '../../shared/types/device'
export type { RestoreKind }

/**
 * SHA-256 dos arquivos de presets de fábrica que vêm na instalação do M-EFCS 3.10 para Windows
 * (`data/flutter_assets/lib/resources/bin/tankG/`). O app não inclui esses arquivos (são dados da
 * M-VAVE); só os reconhece quando o usuário escolhe a própria cópia. O am3 é igual ao TANK-G_YS.bin
 * do app Android e aos presets com que o Tank G v2 do autor veio (36/36).
 */
export const FACTORY_FILES: Record<string, RestoreKind> = {
  f395a157219c826dd7d215b271b616b8b40a5c5f0b58e043877965bd6275a102: 'factory-am3',
  '206e7f9134302bd9c5bb3d8af701111cc13588a5d17d4ba0609f071ccd4f47df': 'factory-am4',
}

export interface RestoreFile {
  kind: RestoreKind
  /** Índice (0-35) → 21 bytes. Um backup do M-UPGRADE pode não ter todos os slots. */
  slots: Map<number, Uint8Array>
}

/** Lê um arquivo para restaurar: .atkg / .bin de 758 bytes, ou o backup.json do M-UPGRADE. Lança se inválido. */
export function parseRestoreFile(path: string, data: Buffer): RestoreFile {
  if (/\.json$/i.test(path)) return parseMUpgrade(data)
  const raw = parseAtkg(new Uint8Array(data))
  const slots = new Map<number, Uint8Array>()
  for (let i = 0; i < 36; i++) slots.set(i, raw.slice(i * PRESET_BYTE_LENGTH, (i + 1) * PRESET_BYTE_LENGTH))
  const sha = createHash('sha256').update(data).digest('hex')
  return { kind: FACTORY_FILES[sha] ?? 'backup', slots }
}

interface MUpgradeBackup {
  format?: unknown
  family?: unknown
  slotSize?: unknown
  validSlots?: Array<{ index?: unknown; data?: unknown }>
  sha256?: unknown
}

/** backup.json do M-UPGRADE: sha256 = SHA-256 do JSON compacto de validSlots (conferido com o arquivo do usuário). */
function parseMUpgrade(data: Buffer): RestoreFile {
  const doc = JSON.parse(data.toString('utf-8')) as MUpgradeBackup
  if (doc.format !== 'm-upgrade-tank-presets' || doc.family !== 'tankG' || doc.slotSize !== PRESET_BYTE_LENGTH || !Array.isArray(doc.validSlots)) {
    throw new Error('Não é um backup de presets do Tank G feito pelo M-UPGRADE')
  }
  const sha = createHash('sha256').update(JSON.stringify(doc.validSlots)).digest('hex')
  if (sha !== doc.sha256) throw new Error('O backup do M-UPGRADE está corrompido (o SHA-256 não confere)')
  const slots = new Map<number, Uint8Array>()
  for (const slot of doc.validSlots) {
    const { index, data: bytes } = slot
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index > 35 || slots.has(index)) {
      throw new Error(`Backup do M-UPGRADE com índice inválido: ${String(index)}`)
    }
    if (!Array.isArray(bytes) || bytes.length !== PRESET_BYTE_LENGTH || bytes.some((b) => typeof b !== 'number' || b < 0 || b > 255)) {
      throw new Error(`Backup do M-UPGRADE com preset inválido no índice ${index}`)
    }
    if (invalidByte(bytes) !== null) throw new Error(`Backup do M-UPGRADE com valor fora da faixa no índice ${index}`)
    slots.set(index, Uint8Array.from(bytes))
  }
  return { kind: 'mupgrade', slots }
}

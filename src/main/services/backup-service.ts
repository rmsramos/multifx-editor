import fs from 'node:fs/promises'
import { join } from 'node:path'
import { diffSlots, encodeAtkg } from '../protocol/atkg'
import { PRESET_SLOTS } from '../../shared/constants'

interface BackupPedal {
  readAllPresets(): Promise<Uint8Array>
  writeStoredPreset(index: number, raw: Uint8Array): Promise<void>
  commitFlash(): Promise<void>
  selectPreset(index: number): Promise<void>
}

const KEEP_AUTO_BACKUPS = 20
const AUTO_PREFIX = 'auto-'
const label = (i: number) => `${Math.floor(i / 4) + 1}${PRESET_SLOTS[i % 4]}`

/** Os 36 presets crus, ou só alguns slots (índice → 21 bytes; os ausentes ficam como estão no pedal). */
export type RestoreSource = Uint8Array | Map<number, Uint8Array>

function toTarget(current: Uint8Array, source: RestoreSource): Uint8Array {
  if (source instanceof Uint8Array) return source
  const target = Uint8Array.from(current)
  for (const [index, raw] of source) target.set(raw, index * 21)
  return target
}

export interface RestoreResult {
  /** Presets (0-35) gravados. Vazio = o pedal já tinha esse conteúdo. */
  changed: number[]
  /** Arquivo com os presets anteriores ('' quando nada mudou). */
  autoBackup: string
  /** Os 36 presets lidos do pedal depois da restauração. */
  raw: Uint8Array
}

/**
 * Backup e restauração dos 36 presets (.atkg). A restauração grava só os presets diferentes,
 * faz um único commit, relê tudo para conferir e só então recarrega o preset atual.
 */
export class BackupService {
  constructor(private pedal: BackupPedal, private autoBackupDir: string) {}

  async exportAll(): Promise<Uint8Array> {
    return encodeAtkg(await this.pedal.readAllPresets())
  }

  async planRestore(source: RestoreSource): Promise<number[]> {
    const current = await this.pedal.readAllPresets()
    return diffSlots(current, toTarget(current, source))
  }

  async restore(source: RestoreSource, currentIndex: number): Promise<RestoreResult> {
    const before = await this.pedal.readAllPresets()
    const target = toTarget(before, source)
    const changed = diffSlots(before, target)
    if (changed.length === 0) return { changed, autoBackup: '', raw: before }

    const autoBackup = await this.saveAutoBackup(before)
    for (const i of changed) await this.pedal.writeStoredPreset(i, target.subarray(i * 21, i * 21 + 21))
    await this.pedal.commitFlash()

    const after = await this.pedal.readAllPresets()
    const wrong = diffSlots(after, target)
    if (wrong.length > 0) {
      throw new Error(`Os presets ${wrong.map(label).join(', ')} não ficaram iguais ao backup. Os anteriores estão em ${autoBackup}`)
    }
    await this.pedal.selectPreset(currentIndex) // recarrega o som do preset atual
    return { changed, autoBackup, raw: after }
  }

  private async saveAutoBackup(raw: Uint8Array): Promise<string> {
    await fs.mkdir(this.autoBackupDir, { recursive: true })
    const path = join(this.autoBackupDir, `${AUTO_PREFIX}${new Date().toISOString().replace(/[:.]/g, '-')}.atkg`)
    await fs.writeFile(path, encodeAtkg(raw), { flag: 'wx' })
    const autos = (await fs.readdir(this.autoBackupDir)).filter((f) => f.startsWith(AUTO_PREFIX) && f.endsWith('.atkg')).sort()
    for (const old of autos.slice(0, Math.max(0, autos.length - KEEP_AUTO_BACKUPS))) await fs.rm(join(this.autoBackupDir, old))
    return path
  }
}

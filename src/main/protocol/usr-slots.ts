/**
 * Slots de modelos na memória USR do Tank G (área 5, seletor 7): 9 amps de 16 KB a partir de 0 e 8 IRs de
 * gabinete de 8 KB a partir de 0x24000. O arquivo de fábrica do M-EFCS (tankG_am3_ampCab.bin) tem o mesmo layout.
 */
export interface UsrSlotKind {
  kind: 'amp' | 'ir'
  count: number
  size: number
  /** Início da região dentro da USR (e do arquivo de fábrica). */
  base: number
  /** Assinaturas aceitas no início do slot. */
  magic: string[]
  /** Caracteres de nome que o slot guarda (bytes 4-17; o amp termina com NUL). */
  nameMax: number
}

export const AMP_SLOTS: UsrSlotKind = { kind: 'amp', count: 9, size: 0x4000, base: 0, magic: ['AM2\0', 'NAM\0'], nameMax: 13 }
export const IR_SLOTS: UsrSlotKind = { kind: 'ir', count: 8, size: 0x2000, base: 0x24000, magic: ['CAB\0'], nameMax: 14 }

export const slotOffset = (k: UsrSlotKind, slot: number) => k.base + (slot - 1) * k.size

export function isValidSlot(k: UsrSlotKind, slot: number): boolean {
  return Number.isInteger(slot) && slot >= 1 && slot <= k.count
}

export function hasMagic(k: UsrSlotKind, data: ArrayLike<number>): boolean {
  return k.magic.some((m) => [...m].every((ch, i) => data[i] === ch.charCodeAt(0)))
}

/** Nome gravado no cabeçalho (bytes 4-17), se for texto ASCII imprimível; zeros ou lixo binário → null. */
export function headerName(k: UsrSlotKind, header: ArrayLike<number>): string | null {
  if (header.length < 18 || !hasMagic(k, header)) return null
  const field = Array.from(header).slice(4, 18)
  const end = field.indexOf(0)
  const used = end < 0 ? field : field.slice(0, end)
  if (used.length === 0 || used.some((b) => b < 0x20 || b > 0x7e)) return null
  if (end >= 0 && field.slice(end).some((b) => b !== 0)) return null
  return String.fromCharCode(...used).trim() || null
}

/** Nome em ASCII imprimível (acentos viram a letra base), sem espaços repetidos, cortado em `max`. */
export function sanitizeName(name: string, max: number): string {
  return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim().slice(0, max).trim()
}

/** Cópia do slot com outro nome nos bytes 4-17 (o resto não muda). Nome vazio depois de limpo é recusado. */
export function withSlotName(k: UsrSlotKind, data: Uint8Array, name: string): Uint8Array {
  const clean = sanitizeName(name, k.nameMax)
  if (!clean) throw new Error('Nome vazio')
  const out = Uint8Array.from(data)
  out.fill(0, 4, 18)
  for (let i = 0; i < clean.length; i++) out[4 + i] = clean.charCodeAt(i)
  return out
}

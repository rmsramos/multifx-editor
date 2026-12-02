import { PRESET_BYTE_LENGTH } from './preset-codec'
import { PRESET_SLOTS } from '../../shared/constants'

/** Arquivo .atkg (mesmo formato do "Share/Import all presets" do app oficial): A5 5A + 36 × 21 bytes. */
export const ATKG_SIZE = 2 + 36 * PRESET_BYTE_LENGTH
const MAGIC = [0xa5, 0x5a] as const
const RAW_SIZE = 36 * PRESET_BYTE_LENGTH

const label = (i: number) => `${Math.floor(i / 4) + 1}${PRESET_SLOTS[i % 4]}`

export function encodeAtkg(raw: Uint8Array): Uint8Array {
  if (raw.length !== RAW_SIZE) throw new Error(`Esperado ${RAW_SIZE} bytes de presets, recebido ${raw.length}`)
  const file = new Uint8Array(ATKG_SIZE)
  file.set(MAGIC, 0)
  file.set(raw, 2)
  return file
}

/** Valida o arquivo e devolve os 36 presets crus (756 bytes). Mesmas faixas que o firmware aceita. */
export function parseAtkg(file: Uint8Array): Uint8Array {
  if (file.length !== ATKG_SIZE) throw new Error(`Arquivo inválido: um backup .atkg tem ${ATKG_SIZE} bytes, este tem ${file.length}`)
  if (file[0] !== MAGIC[0] || file[1] !== MAGIC[1]) throw new Error('Arquivo inválido: cabeçalho diferente de A5 5A')
  const raw = file.slice(2)
  for (let i = 0; i < 36; i++) {
    const bad = invalidByte(raw.subarray(i * PRESET_BYTE_LENGTH, (i + 1) * PRESET_BYTE_LENGTH))
    if (bad !== null) throw new Error(`Arquivo inválido: preset ${label(i)}, byte ${bad.addr} = ${bad.value} fora da faixa`)
  }
  return raw
}

/** Primeiro byte fora da faixa que o firmware aceita, ou null. Liga/desliga 0-1, amp e IR 0-8, knobs 0-127. */
export function invalidByte(p: ArrayLike<number>): { addr: number; value: number } | null {
  const addr =
    [0, 1, 2, 3].find((a) => p[a] > 1) ??
    [5, 17].find((a) => p[a] > 8) ??
    Array.from({ length: 14 }, (_, k) => k + 4).find((a) => p[a] > 127)
  return addr === undefined ? null : { addr, value: p[addr] }
}

/** Um preset no formato .tkg do app oficial ("Share current preset"): os 21 bytes, sem cabeçalho. */
export function encodeTkg(raw: Uint8Array): Uint8Array {
  if (raw.length !== PRESET_BYTE_LENGTH) throw new Error(`Um preset tem ${PRESET_BYTE_LENGTH} bytes, recebido ${raw.length}`)
  return Uint8Array.from(raw)
}

export function parseTkg(file: Uint8Array): Uint8Array {
  if (file.length === ATKG_SIZE) throw new Error('Este arquivo é um backup com os 36 presets: use "Restaurar backup"')
  if (file.length !== PRESET_BYTE_LENGTH) throw new Error(`Arquivo inválido: um preset .tkg tem ${PRESET_BYTE_LENGTH} bytes, este tem ${file.length}`)
  const bad = invalidByte(file)
  if (bad !== null) throw new Error(`Arquivo inválido: byte ${bad.addr} = ${bad.value} fora da faixa`)
  return Uint8Array.from(file)
}

/** Índices (0-35) dos presets que diferem entre dois conjuntos crus. */
export function diffSlots(a: Uint8Array, b: Uint8Array): number[] {
  const out: number[] = []
  for (let i = 0; i < 36; i++) {
    for (let k = 0; k < PRESET_BYTE_LENGTH; k++) {
      if (a[i * PRESET_BYTE_LENGTH + k] !== b[i * PRESET_BYTE_LENGTH + k]) { out.push(i); break }
    }
  }
  return out
}

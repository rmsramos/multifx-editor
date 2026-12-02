/**
 * Slot de IR do Tank G (memória USR, 8 KB por slot). Formato lido dos IRs de fábrica (pedal v99):
 * `CAB\0`, nome 14 B, +0x12 formato (2 = 2048 amostras), +0x13 nível, 2048 amostras int24 LE mono 44,1 kHz,
 * depois 2028 B que não dependem do IR (mantidos como estão no slot).
 */
export const IR_SLOT_SIZE = 0x2000
export const IR_SAMPLES = 2048
export const IR_SAMPLE_RATE = 44100
const HEADER = 20
const FORMAT_2048 = 2
/** Nível e energia do IR 1 de fábrica: o IR importado fica com volume parecido com os originais. */
const REFERENCE_LEVEL = 31
export const REFERENCE_ENERGY = 2.156
const PEAK_LIMIT = 0.97
const FADE = 64

/** SHA-256 do `tankG_am3_ampCab.bin` do M-EFCS 3.10 (9 amps + 8 IRs de fábrica; o app não inclui o arquivo). */
export const FACTORY_AMPCAB_SHA256 = '47c28e67069bd5922deb0fa44081df358eb0c15c270945454b1b08346d066899'
/** Início dos IRs dentro da memória USR e no arquivo de fábrica. */
export const IR_REGION_OFFSET = 0x24000
export const irSlotOffset = (slot: number) => IR_REGION_OFFSET + (slot - 1) * IR_SLOT_SIZE

/** Reamostragem por sinc janelado (Blackman, 32 lóbulos), com corte na menor das duas metades de banda. */
export function resample(x: Float32Array, from: number, to: number): Float32Array {
  if (from === to) return Float32Array.from(x)
  const ratio = to / from, n = Math.max(1, Math.round(x.length * ratio)), cutoff = Math.min(1, ratio), half = 32
  const y = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / ratio, center = Math.floor(t)
    let acc = 0
    for (let k = center - half + 1; k <= center + half; k++) {
      if (k < 0 || k >= x.length) continue
      const d = t - k, a = Math.PI * d * cutoff
      const sinc = d === 0 ? 1 : Math.sin(a) / a
      const w = 0.42 + 0.5 * Math.cos((Math.PI * d) / half) + 0.08 * Math.cos((2 * Math.PI * d) / half)
      acc += x[k] * sinc * cutoff * (Math.abs(d) < half ? w : 0)
    }
    y[i] = acc
  }
  return y
}

/** Nome em ASCII imprimível (acentos viram a letra base), espaços simples, até 14 caracteres. */
function asciiName(name: string): string {
  const clean = name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '').replace(/\s+/g, ' ').trim()
  return (clean || 'IR').slice(0, 14)
}

/** Monta os 8 KB do slot a partir de amostras já em 44,1 kHz. `tail` = os bytes finais atuais do slot. */
export function buildCabSlot(samples44k: Float32Array, name: string, tail: Uint8Array): Uint8Array {
  const ir = new Float32Array(IR_SAMPLES)
  ir.set(samples44k.subarray(0, IR_SAMPLES))
  if (samples44k.length > IR_SAMPLES) for (let i = 0; i < FADE; i++) ir[IR_SAMPLES - 1 - i] *= i / FADE
  const energy = Math.sqrt(ir.reduce((a, v) => a + v * v, 0))
  const peak = ir.reduce((a, v) => Math.max(a, Math.abs(v)), 0)
  if (energy < 1e-6 || peak < 1e-6) throw new Error('O IR está em silêncio')
  const gain = Math.min(REFERENCE_ENERGY / energy, PEAK_LIMIT / peak)
  const slot = new Uint8Array(IR_SLOT_SIZE)
  slot.set([0x43, 0x41, 0x42, 0x00])
  const n = asciiName(name)
  for (let i = 0; i < n.length; i++) slot[4 + i] = n.charCodeAt(i)
  slot[18] = FORMAT_2048
  slot[19] = REFERENCE_LEVEL
  for (let i = 0; i < IR_SAMPLES; i++) {
    const v = Math.max(-8388608, Math.min(8388607, Math.round(ir[i] * gain * 8388608)))
    slot[HEADER + 3 * i] = v & 0xff; slot[HEADER + 3 * i + 1] = (v >> 8) & 0xff; slot[HEADER + 3 * i + 2] = (v >> 16) & 0xff
  }
  slot.set(tail.subarray(0, IR_SLOT_SIZE - HEADER - 3 * IR_SAMPLES), HEADER + 3 * IR_SAMPLES)
  return slot
}

export interface CabSlot {
  name: string | null
  format: number
  level: number
  samples: Float32Array
}

/** Nome gravado no cabeçalho, se for texto ASCII imprimível; zeros ou lixo binário → null. */
export function slotDisplayName(header: Uint8Array): string | null {
  if (header.length < 18 || header[0] !== 0x43 || header[1] !== 0x41 || header[2] !== 0x42 || header[3] !== 0) return null
  const field = Array.from(header.subarray(4, 18)), end = field.indexOf(0)
  const used = end < 0 ? field : field.slice(0, end)
  if (used.length === 0 || used.some((b) => b < 0x20 || b > 0x7e)) return null
  if (end >= 0 && field.slice(end).some((b) => b !== 0)) return null
  const s = String.fromCharCode(...used).trim()
  return s || null
}

export function parseCabSlot(slot: Uint8Array): CabSlot {
  if (slot.length !== IR_SLOT_SIZE || slot[0] !== 0x43 || slot[1] !== 0x41 || slot[2] !== 0x42 || slot[3] !== 0) {
    throw new Error('Não é um slot de IR (CAB)')
  }
  // Formato 1 (curto, visto em IRs AM4 e no envio do M-EFCS): 1358 amostras.
  const samples = new Float32Array(slot[18] === FORMAT_2048 ? IR_SAMPLES : 1358)
  for (let i = 0; i < samples.length; i++) {
    let v = slot[HEADER + 3 * i] | (slot[HEADER + 3 * i + 1] << 8) | (slot[HEADER + 3 * i + 2] << 16)
    if (v & 0x800000) v -= 0x1000000
    samples[i] = v / 8388608
  }
  return { name: slotDisplayName(slot), format: slot[18], level: slot[19], samples }
}

/**
 * Modelo NAM A2 (.nam, SlimmableContainer) → buffer de amp "A2 Lite (Original)" do Tank G (8192 bytes).
 *
 * Formato descrito pelo projeto mefcs-mcp (MIT), que o conferiu contra os envios do M-EFCS 3.11:
 * o pedal recebe os pesos do submodelo LITE (o de menor max_value), com as convoluções transpostas, e um
 * estado estacionário calculado com entrada zero para iniciar os buffers das convoluções dilatadas.
 *
 *   0   "NAM\0"
 *   4   nome, 13 bytes ASCII + NUL
 *   18  64 64 3C 1E  (níveis 100/100, faixa de entrada 60..30: padrões do M-EFCS)
 *   24  EQ fixo, 9 float32: 150,-20,20, 425,-15,15, 1800,-10,10
 *   60  pesos float32 LE, depois 825.0821533, 3 zeros, resíduos das camadas 0..L-2 e soma das ativações
 */
import { sanitizeName } from './usr-slots'

export const AMP_BUFFER_SIZE = 8192
const AMP_PAYLOAD_LIMIT = 8120
const TAIL_CONSTANT = 825.0821533203125
const EQ_DEFINITION = [150, -20, 20, 425, -15, 15, 1800, -10, 10]
const LEAKY_SLOPE = 0.01

export interface NamA2Result {
  buffer: Uint8Array
  /** Nome gravado no slot (até 13 caracteres). */
  name: string
}

type Json = Record<string, unknown>
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {})
const reject = (why: string): never => {
  throw new Error(`Modelo NAM não suportado: ${why}`)
}

function liteSubmodel(model: Json): Json {
  if (model.architecture !== 'SlimmableContainer') reject('não é um modelo A2 (o pedal só aceita a versão lite de modelos A2)')
  const subs = (obj(model.config).submodels as Json[] | undefined) ?? []
  if (subs.length === 0) reject('A2 sem submodelos')
  const lite = [...subs].sort((a, b) => Number(a.max_value) - Number(b.max_value))[0]
  return obj(lite.model)
}

/** Confere que a camada só usa o que o pedal implementa: sem FiLM, gating, head1x1 nem grupos. */
function checkLayer(layer: Json, count: number): void {
  for (const [key, value] of Object.entries(layer)) {
    if (key.includes('film') && obj(value).active) reject(`${key} ligado`)
  }
  if (obj(layer.head1x1).active) reject('head1x1 ligado')
  if (layer.layer1x1 !== undefined && !obj(layer.layer1x1).active) reject('layer1x1 desligado')
  if (Number(layer.groups_input ?? 1) !== 1 || Number(layer.groups_input_mixin ?? 1) !== 1 || Number(obj(layer.layer1x1).groups ?? 1) !== 1) reject('convolução em grupos')
  const gating = layer.gating_mode
  if (gating === true || (Array.isArray(gating) && gating.some((g) => g && g !== 'none')) || (typeof gating === 'string' && gating !== 'none')) reject('gating')
  const acts = Array.isArray(layer.activation) ? layer.activation : Array(count).fill(layer.activation)
  if (acts.length !== count || acts.some((a) => obj(a).type !== 'LeakyReLU' || Number(obj(a).negative_slope ?? LEAKY_SLOPE) !== LEAKY_SLOPE)) reject('ativação diferente de LeakyReLU 0,01')
  if (Array.isArray(layer.secondary_activation) && layer.secondary_activation.some((a) => a !== null)) reject('ativação secundária')
  if (!layer.head || Number(obj(layer.head).out_channels) !== 1) reject('cabeça diferente de 1 saída')
}

const asciiName = (name: string) => sanitizeName(name, 13) || 'NAM'

export function encodeNamA2(model: unknown, displayName?: string): NamA2Result {
  const root = obj(model)
  const lite = liteSubmodel(root)
  if (lite.architecture !== 'WaveNet') reject(`submodelo lite ${String(lite.architecture)}`)
  const layers = (obj(lite.config).layers as Json[] | undefined) ?? []
  if (layers.length !== 1) reject(`${layers.length} blocos de camadas (o pedal usa 1)`)
  const la = layers[0]
  const C = Number(la.channels)
  const B = Number(la.bottleneck ?? la.channels)
  const inputSize = Number(la.input_size)
  const condSize = Number(la.condition_size)
  const dilations = (la.dilations as number[] | undefined) ?? []
  const ks = (la.kernel_sizes as number[] | undefined) ?? dilations.map(() => Number(la.kernel_size ?? 3))
  if (ks.length === 0 || ks.length !== dilations.length) reject('camadas sem kernels')
  checkLayer(la, ks.length)
  const hk = Number(obj(la.head).kernel_size)

  const w = (lite.weights as number[] | undefined) ?? []
  let pos = 0
  const take = (n: number): number[] => {
    if (pos + n > w.length) reject('menos pesos do que o formato exige')
    const out = w.slice(pos, pos + n)
    pos += n
    return out
  }
  const rechannel = take(C * inputSize)
  const parsed = ks.map((k) => ({
    k,
    conv: take(B * C * k), // NAM: [saída B][entrada C][tap k]
    convBias: take(B),
    mixin: take(B * condSize),
    l1: take(C * B), // NAM: [saída C][entrada B]
    l1Bias: take(C),
  }))
  const head = take(B * hk) // NAM: [1][entrada B][tap]
  const headBias = take(1)
  const headScale = take(1)
  if (pos !== w.length) reject(`${w.length - pos} pesos a mais`)

  // Ordem do pedal: convoluções [tap][entrada][saída], 1x1 [entrada][saída], cabeça [tap][entrada].
  const floats: number[] = [...rechannel]
  for (const L of parsed) {
    for (let t = 0; t < L.k; t++) for (let c = 0; c < C; c++) for (let o = 0; o < B; o++) floats.push(L.conv[o * C * L.k + c * L.k + t])
    floats.push(...L.convBias, ...L.mixin)
    for (let b = 0; b < B; b++) for (let c = 0; c < C; c++) floats.push(L.l1[c * B + b])
    floats.push(...L.l1Bias)
  }
  for (let t = 0; t < hk; t++) for (let b = 0; b < B; b++) floats.push(head[b * hk + t])
  floats.push(...headBias, ...headScale)

  // Estado estacionário com entrada zero: a convolução vê o mesmo valor em todos os taps.
  let x: number[] = new Array(C).fill(0)
  const residuals: number[][] = []
  const headSum: number[] = new Array(B).fill(0)
  for (const L of parsed) {
    const act: number[] = []
    for (let o = 0; o < B; o++) {
      let s = L.convBias[o]
      for (let c = 0; c < C; c++) {
        let taps = 0
        for (let t = 0; t < L.k; t++) taps += L.conv[o * C * L.k + c * L.k + t]
        s += taps * x[c]
      }
      act.push(s > 0 ? s : LEAKY_SLOPE * s)
    }
    x = x.map((xc, c) => {
      let s = L.l1Bias[c]
      for (let b = 0; b < B; b++) s += L.l1[c * B + b] * act[b]
      return xc + s
    })
    residuals.push(x)
    act.forEach((a, b) => (headSum[b] += a))
  }
  floats.push(TAIL_CONSTANT, 0, 0, 0, ...residuals.slice(0, -1).flat(), ...headSum)
  if (60 + 4 * floats.length > AMP_PAYLOAD_LIMIT) reject(`modelo grande demais para o pedal (${floats.length} valores)`)

  const name = asciiName(displayName ?? String(obj(root.metadata).name ?? 'NAM'))
  const buffer = new Uint8Array(AMP_BUFFER_SIZE)
  const view = new DataView(buffer.buffer)
  buffer.set([0x4e, 0x41, 0x4d, 0x00], 0)
  for (let i = 0; i < name.length; i++) buffer[4 + i] = name.charCodeAt(i)
  buffer.set([100, 100, 60, 30], 18)
  EQ_DEFINITION.forEach((v, i) => view.setFloat32(24 + 4 * i, v, true))
  floats.forEach((v, i) => view.setFloat32(60 + 4 * i, v, true))
  return { buffer, name }
}

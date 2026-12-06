import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Transport } from './transport'
import type { ConnectionStatus, DeviceInfo, DiscoveredDevice, PedalStatus, SystemMode } from '../../shared/types/device'
import type { Preset } from '../../shared/types/preset'
import {
  buildDiscovery,
  buildFlashCommit,
  buildParamWrite,
  buildPresetSave,
  buildStoredWrite,
  buildStoredPresetRead,
  parseStoredPresets,
  parseSysexFrames,
  isAck,
  buildStatusRead,
  parsePedalStatus,
  buildActivePresetRead,
  parseActivePreset,
  buildCcClick,
  nextClickToward,
  buildBypass,
  buildLoopbackRead,
  buildLoopbackWrite,
  parseLoopback,
  parseDiscoveryReply,
  buildAreaRead,
  buildAreaWriteBlock,
  buildAreaErase,
  parseAreaRead,
  AREA_WRITE_MAX,
  USR_AREA,
  USR_BASE,
  USR_SECTOR,
} from '../protocol/mvave-codec'
import { IR_SLOTS, hasMagic, isValidSlot, slotOffset, type UsrSlotKind } from '../protocol/usr-slots'

const execFileAsync = promisify(execFile)

/**
 * Espaço entre as leituras em lote da região 50 02 (sem ele o pedal ignora a rajada).
 * A v96 responde as 36 com 30 ms; a v99 é mais lenta e descarta pedidos: 22-23/36 com 30 ms,
 * 29-30 com 40, 35-36 com 50 e 36/36 a partir de 60 (4 rodadas por intervalo, 2026-12-01).
 * 80 ms dá folga; cada resposta perdida custaria uma releitura de ~1 s.
 */
const STORED_READ_INTERVAL_MS = 80

// O Tank G é USB-MIDI class-compliant; o kernel o expõe como porta ALSA rawmidi.
// Falamos com ele via `amidi` (alsa-utils) — sem dependência nativa, validado contra
// o hardware em 2026-06-10. Ver docs/protocol/usb-sysex.md.
const TANK_G_PORT_PATTERN = /USB Composite Device|TANK/i
// O -t do amidi é timeout de INATIVIDADE: ele só encerra após esse tempo de silêncio,
// então a janela inteira é paga em TODA chamada. O pedal responde em poucos ms — 0.3s
// dá folga e mantém cada write rápido (medido no hardware: roundtrip 0,30s).
const RESPONSE_TIMEOUT_S = 0.3

// Leitura em lote da memória de amps/IRs. O amidi envia todos os pedidos antes de ler, e o buffer
// de entrada do ALSA guarda ~4 KB: no máximo 3 respostas de 1 KB por chamada. Medido no pedal v99
// (2026-12-02): 3 por chamada com 60 ms = slot de 8 KB em 0,85 s sem perdas; com 40 ms o pedal perde.
const AREA_READ_BATCH = 3
const AREA_READ_INTERVAL_MS = 70
const AREA_READ_TIMEOUT_S = 0.2
// ACK de apagar/gravar chega em ~60 ms (captura do M-EFCS).
const AREA_WRITE_TIMEOUT_S = 0.15
const CLICK_PRESS_HOLD_MS = 220 // ~200ms entre press e release (clique mais rápido o firmware ignora)
const CLICK_SETTLE_MS = 320     // acomodação após o release antes da próxima leitura
const SET_MODE_MAX_STEPS = 8
const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

const hex = (bytes: ArrayLike<number>): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ')

/** Converte a saída de texto do `amidi -d` (hex contínuo) em bytes. */
function parseAmidiDump(stdout: string): number[] {
  const clean = stdout.replace(/[^0-9a-fA-F]/g, '')
  const out: number[] = []
  for (let i = 0; i + 1 < clean.length; i += 2) out.push(parseInt(clean.slice(i, i + 2), 16))
  return out
}

export class AlsaMidiTransport implements Transport {
  private port: string | null = null
  private info: DeviceInfo | null = null
  private status: ConnectionStatus = 'disconnected'
  private statusCallback?: (status: ConnectionStatus) => void
  private opQueue: Promise<unknown> = Promise.resolve()

  private setStatus(status: ConnectionStatus): void {
    this.status = status
    this.statusCallback?.(status)
  }

  onStatusChange(callback: (status: ConnectionStatus) => void): void {
    this.statusCallback = callback
  }

  getStatus(): ConnectionStatus {
    return this.status
  }

  /**
   * Lista as portas ALSA rawmidi que parecem ser um Tank G. Silencioso quanto ao
   * status de conexão — é usado como sonda periódica de reconexão pelo renderer.
   */
  async scan(): Promise<DiscoveredDevice[]> {
    try {
      const { stdout } = await execFileAsync('amidi', ['-l'])
      const devices: DiscoveredDevice[] = []
      for (const line of stdout.split('\n')) {
        const m = line.match(/(hw:\d+,\d+(?:,\d+)?)\s+(.+?)\s*$/)
        if (m && TANK_G_PORT_PATTERN.test(line)) {
          devices.push({ id: m[1], name: m[2].trim() })
        }
      }
      return devices
    } catch (error) {
      throw new Error(`Failed to list MIDI ports (is amidi installed?): ${(error as Error).message}`)
    }
  }

  async connect(deviceId?: string): Promise<DeviceInfo> {
    this.setStatus('connecting')
    try {
      this.port = deviceId ?? (await this.scan())[0]?.id ?? null
      if (!this.port) throw new Error('No compatible pedal found on the MIDI ports')

      // Handshake: discovery deve retornar um frame com cmd 0x45 0x58.
      const frames = await this.sendAndReceive(buildDiscovery())
      const reply = frames.find((f) => f[3] === 0x45 && f[4] === 0x58)
      if (!reply) throw new Error('The pedal did not answer the discovery request')

      const { model, firmware } = parseDiscoveryReply(reply)
      this.info = {
        id: this.port,
        name: 'Tank G',
        serialNumber: hex(reply.slice(8, 18)),
        model,
        ...(firmware !== null ? { firmware } : {}),
      }
      this.setStatus('connected')
      return this.info
    } catch (error) {
      this.setStatus('error')
      throw error
    }
  }

  /** Info do último handshake (sem tráfego MIDI); null quando desconectado. */
  getInfo(): DeviceInfo | null {
    return this.port ? this.info : null
  }

  /** Porta ALSA conectada (ex.: `hw:5,0,0`); null quando desconectado. */
  getPort(): string | null {
    return this.port
  }

  async disconnect(): Promise<void> {
    this.port = null
    this.info = null
    this.setStatus('disconnected')
  }

  /** Serializa operações amidi: a porta rawmidi é exclusiva — uma de cada vez. */
  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.opQueue.then(fn, fn)
    this.opQueue = run.then(() => undefined, () => undefined)
    return run
  }

  /**
   * Executa o `amidi` com retry em "Device or resource busy" — a porta rawmidi é
   * exclusiva e demora alguns ms para liberar entre processos amidi sucessivos.
   * Serializado via opQueue para evitar contenção entre chamadas concorrentes.
   */
  private async amidiExec(extraArgs: string[], timeoutMs = 4000): Promise<string> {
    return this.enqueue(async () => {
      if (!this.port) throw new Error('Não conectado')
      const args = ['-p', this.port, ...extraArgs]
      let lastErr: unknown
      for (let attempt = 0; attempt < 8; attempt++) {
        try {
          const { stdout } = await execFileAsync('amidi', args, { timeout: timeoutMs })
          return stdout
        } catch (e) {
          lastErr = e
          const msg = (e as { stderr?: string }).stderr ?? ''
          if (!/busy|resource/i.test(msg)) throw e
          await new Promise((r) => setTimeout(r, 60))
        }
      }
      throw lastErr
    })
  }

  /** Envia um frame SysEx e devolve os frames recebidos durante a janela de resposta. */
  private async sendAndReceive(frame: Uint8Array, timeoutS = RESPONSE_TIMEOUT_S): Promise<number[][]> {
    const stdout = await this.amidiExec(['-S', hex(frame), '-d', '-t', String(timeoutS)], (timeoutS + 2) * 1000)
    return parseSysexFrames(parseAmidiDump(stdout))
  }

  /** Seleciona o preset ativo via MIDI Program Change (índice 0-35). Silencioso (sem ACK). */
  async selectPreset(index: number): Promise<void> {
    const prog = Math.max(0, Math.min(35, index)) & 0x7f
    const pc = `C0 ${prog.toString(16).padStart(2, '0').toUpperCase()}`
    await this.amidiExec(['-S', pc])
  }

  /**
   * Lê o status do pedal (banco/slot/modo/bypass) da região 0x42. Timeout 1s:
   * é a leitura de polling do monitor, a janela cobre o pacing lento do pedal.
   */
  async readStatus(): Promise<PedalStatus> {
    const frames = await this.sendAndReceive(buildStatusRead(), 1)
    const status = parsePedalStatus(frames)
    if (!status) throw new Error('Pedal não respondeu à leitura de status (região 0x42)')
    return status
  }

  /** Lê o preset ativo (21 bytes live-order) ou null (sem resposta / bypass). */
  async readActivePreset(): Promise<Uint8Array | null> {
    const frames = await this.sendAndReceive(buildActivePresetRead(), 1)
    return parseActivePreset(frames)
  }

  /**
   * Emula um clique de footswitch (press 127 + release 0) com o pacing que o firmware exige.
   * A contenção de porta é serializada pela opQueue; o tempo MÍNIMO de hold (CLICK_PRESS_HOLD_MS)
   * é garantido pelo delay, não pela ausência de outras operações. Se uma escrita ao vivo se
   * intercalar entre press e release, o hold só fica MAIOR — o firmware lê como clique longo,
   * o que é inofensivo (o que ele ignora é clique curto demais).
   */
  async sendCcClick(cc: number): Promise<void> {
    const { press, release } = buildCcClick(cc)
    await this.amidiExec(['-S', press])
    await delay(CLICK_PRESS_HOLD_MS)
    await this.amidiExec(['-S', release])
    await delay(CLICK_SETTLE_MS)
  }

  /** Navega até `target` em malha fechada: lê, clica em direção ao alvo, relê, repete. */
  async setSystemMode(target: SystemMode): Promise<SystemMode> {
    for (let step = 0; step < SET_MODE_MAX_STEPS; step++) {
      const status = await this.readStatus()
      if (status.mode === null) throw new Error('Pedal em bypass — não é possível navegar de modo')
      const current = status.mode
      if (current === target) return current
      const cc = nextClickToward(current, target)
      if (cc === null) return current
      await this.sendCcClick(cc)
    }
    const final = (await this.readStatus()).mode
    if (final !== target) throw new Error(`Não alcançou o modo ${target} (parou em ${final})`)
    return final
  }

  /** Liga/desliga o bypass do preset `index` (0-35) e confirma o ACK do device. */
  async setBypass(on: boolean, index: number): Promise<void> {
    const frames = await this.sendAndReceive(buildBypass(on, index))
    if (!frames.some(isAck)) throw new Error(`Sem ACK ao ${on ? 'ligar' : 'desligar'} o bypass`)
  }

  /** Lê o loopback (o áudio do computador volta na gravação USB), com até 3 tentativas. */
  async readLoopback(): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const value = parseLoopback(await this.sendAndReceive(buildLoopbackRead(), 1))
      if (value !== null) return value
    }
    throw new Error('Pedal não respondeu à leitura do loopback')
  }

  /** Liga/desliga o loopback: exige ACK e relê para conferir. */
  async setLoopback(on: boolean): Promise<void> {
    const frames = await this.sendAndReceive(buildLoopbackWrite(on))
    if (!frames.some(isAck)) throw new Error(`Sem ACK ao ${on ? 'ligar' : 'desligar'} o loopback`)
    if ((await this.readLoopback()) !== on) throw new Error('Não foi possível conferir o loopback no pedal')
  }

  /**
   * Lê `length` bytes da área/offset em blocos de até 1 KB, AREA_READ_BATCH pedidos por amidi,
   * espaçados por AREA_READ_INTERVAL_MS; blocos sem resposta são pedidos de novo, até 4 rodadas.
   */
  async readArea(area: number, offset: number, length: number): Promise<Buffer> {
    const out = Buffer.alloc(length)
    const size = (pos: number) => Math.min(0x400, length - pos)
    let missing = Array.from({ length: Math.ceil(length / 0x400) }, (_, i) => i * 0x400)
    for (let round = 0; round < 4 && missing.length > 0; round++) {
      const done = new Set<number>()
      for (let g = 0; g < missing.length; g += AREA_READ_BATCH) {
        const batch = missing.slice(g, g + AREA_READ_BATCH)
        const replies = await this.readAreaBatch(batch.map((pos) => buildAreaRead(area, (offset + pos) >>> 0, size(pos))))
        for (const r of replies) {
          const pos = (r.off - offset) >>> 0
          if (r.area === area && batch.includes(pos) && r.data.length === size(pos)) {
            out.set(r.data, pos)
            done.add(pos)
          }
        }
      }
      missing = missing.filter((m) => !done.has(m))
    }
    if (missing.length > 0) throw new Error(`Pedal não respondeu à leitura da área ${area} em 0x${((offset + missing[0]) >>> 0).toString(16)}`)
    return out
  }

  /** Envia vários pedidos de leitura de área num único amidi, espaçados, e devolve as respostas válidas. */
  private async readAreaBatch(requests: Uint8Array[]): Promise<{ area: number; off: number; data: number[] }[]> {
    const stdout = await this.amidiExec(
      ['-i', String(AREA_READ_INTERVAL_MS), '-S', requests.map(hex).join(' '), '-d', '-t', String(AREA_READ_TIMEOUT_S)],
      requests.length * AREA_READ_INTERVAL_MS + AREA_READ_TIMEOUT_S * 1000 + 3000
    )
    return parseSysexFrames(parseAmidiDump(stdout)).flatMap((f) => {
      const r = parseAreaRead(f)
      return r ? [r] : []
    })
  }


  /** Lê um slot inteiro de amp ou de IR da memória USR. */
  async readUsrSlot(k: UsrSlotKind, slot: number): Promise<Buffer> {
    checkSlot(k, slot)
    return this.readArea(USR_AREA, USR_BASE + slotOffset(k, slot), k.size)
  }

  /** Lê os 20 bytes de cabeçalho (assinatura, nome, níveis) de todos os slots do tipo, num único amidi. */
  async readUsrHeaders(k: UsrSlotKind): Promise<Buffer[]> {
    const heads: (Buffer | null)[] = Array(k.count).fill(null)
    for (let round = 0; round < 4 && heads.includes(null); round++) {
      const want = heads.flatMap((h, i) => (h ? [] : [i + 1]))
      for (const r of await this.readAreaBatch(want.map((slot) => buildAreaRead(USR_AREA, USR_BASE + slotOffset(k, slot), 20)))) {
        const slot = (((r.off - USR_BASE) >>> 0) - slotOffset(k, 1)) / k.size + 1
        if (r.area === USR_AREA && r.data.length === 20 && want.includes(slot)) heads[slot - 1] = Buffer.from(r.data)
      }
    }
    if (heads.includes(null)) throw new Error(`Pedal não respondeu à leitura dos nomes (${k.kind})`)
    return heads as Buffer[]
  }

  /**
   * Grava um slot de amp ou de IR: apaga os setores de 4 KB do slot e grava em blocos de 1015 bytes, exigindo
   * ACK em cada passo (mesma sequência do "Restore Amp/Cab" do M-EFCS), e relê para conferir.
   * Só os slots de modelo podem ser gravados, e só com dados que tenham a assinatura do tipo.
   */
  async writeUsrSlot(k: UsrSlotKind, slot: number, data: Uint8Array): Promise<void> {
    checkSlot(k, slot)
    if (data.length !== k.size || !hasMagic(k, data)) {
      throw new Error(`Dados inválidos para o slot (${k.kind}): ${data.length} bytes, assinatura esperada ${k.magic.join('/')}`)
    }
    const base = USR_BASE + slotOffset(k, slot)
    for (let pos = 0; pos < k.size; pos += USR_SECTOR) await this.areaWriteAck(buildAreaErase(USR_AREA, base + pos), `apagar o slot ${slot}`)
    for (let pos = 0; pos < k.size; pos += AREA_WRITE_MAX) {
      await this.areaWriteAck(buildAreaWriteBlock(USR_AREA, base + pos, data.subarray(pos, Math.min(pos + AREA_WRITE_MAX, k.size))), `gravar o slot ${slot}`)
    }
    const back = await this.readUsrSlot(k, slot)
    if (!back.equals(Buffer.from(data))) throw new Error(`O slot ${slot} gravado não confere com o enviado`)
  }

  /**
   * Volta a carregar no som o amp do preset ativo (o slot regravado só é lido de novo quando o amp é
   * escolhido). Sem preset ativo (bypass) não faz nada.
   */
  async reloadLiveAmp(): Promise<void> {
    const active = await this.readActivePreset()
    if (active) await this.writeParam(5, active[5])
  }

  private async areaWriteAck(frame: Uint8Array, what: string, timeoutS = AREA_WRITE_TIMEOUT_S): Promise<void> {
    for (let attempt = 0; attempt < 3; attempt++) if ((await this.sendAndReceive(frame, timeoutS)).some(isAck)) return
    throw new Error(`Sem ACK ao ${what}`)
  }

  /** Atalhos dos IRs de gabinete. */
  readIrSlot(slot: number): Promise<Buffer> {
    return this.readUsrSlot(IR_SLOTS, slot)
  }
  readIrHeaders(): Promise<Buffer[]> {
    return this.readUsrHeaders(IR_SLOTS)
  }
  writeIrSlot(slot: number, data: Uint8Array): Promise<void> {
    return this.writeUsrSlot(IR_SLOTS, slot, data)
  }

  /** Escreve um byte de parâmetro no preset ativo e confirma o ACK do device. */
  async writeParam(addr: number, value: number): Promise<void> {
    const frames = await this.sendAndReceive(buildParamWrite(addr, value))
    if (!frames.some(isAck)) {
      throw new Error(`Sem ACK ao escrever addr 0x${addr.toString(16)} = ${value}`)
    }
  }

  /**
   * Salva o preset no slot da FLASH (persiste após desligar): 09 69 (registro
   * Jieli-packed no storage do slot) + 09 41 (commit). Ambos exigem ACK.
   * Mecanismo e checksum decifrados em 2026-06-11 (ver docs/protocol/usb-sysex.md).
   */
  async savePreset(index: number, preset: Preset): Promise<void> {
    const save = await this.sendAndReceive(buildPresetSave(index, preset))
    if (!save.some(isAck)) throw new Error(`Sem ACK ao gravar preset no slot ${index}`)
    await this.commitFlash()
  }

  /** Lê um preset salvo (21 bytes crus), com até 3 tentativas: o pedal às vezes perde uma resposta. */
  async readStoredPreset(index: number): Promise<Uint8Array> {
    for (let attempt = 0; attempt < 3; attempt++) {
      const raw = parseStoredPresets(await this.sendAndReceive(buildStoredPresetRead(index), 1)).get(index)
      if (raw) return raw
    }
    throw new Error(`Pedal não respondeu à leitura do preset ${index} (região 50 02)`)
  }

  /** Grava os 21 bytes crus de um slot no storage (persiste só depois de commitFlash). */
  async writeStoredPreset(index: number, raw: Uint8Array): Promise<void> {
    const frames = await this.sendAndReceive(buildStoredWrite(index, raw))
    if (!frames.some(isAck)) throw new Error(`Sem ACK ao gravar preset no slot ${index}`)
  }

  /** Commit (09 41): grava na flash o que as escritas 09 69 deixaram no storage. */
  async commitFlash(): Promise<void> {
    const commit = await this.sendAndReceive(buildFlashCommit())
    if (!commit.some(isAck)) throw new Error('Sem ACK no commit da flash (09 41)')
  }

  /**
   * Lê os 36 presets da flash (região 0x5e60): resposta 0d 71 com payload
   * Jieli-packed que desempacota para A5 5A + 36×21 bytes (mesmo formato do .atkg).
   * Decifrado contra o hardware em 2026-06-11.
   */
  async readAllPresets(): Promise<Uint8Array> {
    // As 36 leituras vão num único amidi, espaçadas (-i): sem intervalo o pedal descarta
    // a rajada inteira. Com 80 ms, a v99 responde as 36 em ~3,9 s (ver STORED_READ_INTERVAL_MS).
    const all = Array.from({ length: 36 }, (_, i) => hex(buildStoredPresetRead(i))).join(' ')
    const stdout = await this.amidiExec(
      ['-i', String(STORED_READ_INTERVAL_MS), '-S', all, '-d', '-t', '1'],
      12_000
    )
    const found = parseStoredPresets(parseSysexFrames(parseAmidiDump(stdout)))
    // Resposta perdida: relê só os slots que faltaram, um a um.
    for (let i = 0; i < 36; i++) {
      if (found.has(i)) continue
      const retry = parseStoredPresets(await this.sendAndReceive(buildStoredPresetRead(i), 1))
      const raw = retry.get(i)
      if (raw) found.set(i, raw)
    }
    const missing = Array.from({ length: 36 }, (_, i) => i).filter((i) => !found.has(i))
    if (missing.length > 0) {
      throw new Error(`Pedal não respondeu à leitura dos presets ${missing.join(', ')} (região 50 02)`)
    }
    const blob = new Uint8Array(36 * 21)
    for (const [i, raw] of found) blob.set(raw, i * 21)
    return blob
  }

}

function checkSlot(k: UsrSlotKind, slot: number): void {
  if (!isValidSlot(k, slot)) throw new Error(`Slot ${k.kind === 'amp' ? 'de amp' : 'de IR'} inválido: ${slot}`)
}

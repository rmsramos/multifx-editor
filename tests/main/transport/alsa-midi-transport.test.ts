import { describe, it, expect, vi } from 'vitest'
import { AlsaMidiTransport } from '../../../src/main/transport/alsa-midi-transport'
import { packJieli } from '../../../src/main/protocol/jieli-pack'
import { parseSysexFrames } from '../../../src/main/protocol/mvave-codec'
import type { PedalStatus, SystemMode } from '../../../src/shared/types/device'

/** Monta um PedalStatus mínimo válido para os testes de navegação de modo. */
const statusOf = (mode: SystemMode): PedalStatus => ({ bankIndex: 0, slotIndex: 0, mode, bypass: false })

describe('AlsaMidiTransport.setSystemMode (navegação em malha fechada)', () => {
  it('clica CC26 depois CC27 para ir de normal a tuner', async () => {
    const t = new AlsaMidiTransport()
    const reads: SystemMode[] = ['normal', 'live', 'tuner']
    vi.spyOn(t, 'readStatus').mockImplementation(async () => statusOf(reads.shift()!))
    const clicks: number[] = []
    vi.spyOn(t, 'sendCcClick').mockImplementation(async (cc: number) => { clicks.push(cc) })

    const final = await t.setSystemMode('tuner')

    expect(final).toBe('tuner')
    expect(clicks).toEqual([26, 27])
  })

  it('não clica se já está no alvo', async () => {
    const t = new AlsaMidiTransport()
    vi.spyOn(t, 'readStatus').mockResolvedValue(statusOf('tuner'))
    const click = vi.spyOn(t, 'sendCcClick').mockResolvedValue()

    const final = await t.setSystemMode('tuner')

    expect(final).toBe('tuner')
    expect(click).not.toHaveBeenCalled()
  })

  it('clica CC27 depois CC26 para sair de tuner a normal', async () => {
    const t = new AlsaMidiTransport()
    const reads: SystemMode[] = ['tuner', 'live', 'normal']
    vi.spyOn(t, 'readStatus').mockImplementation(async () => statusOf(reads.shift()!))
    const clicks: number[] = []
    vi.spyOn(t, 'sendCcClick').mockImplementation(async (cc: number) => { clicks.push(cc) })

    const final = await t.setSystemMode('normal')

    expect(final).toBe('normal')
    expect(clicks).toEqual([27, 26])
  })

  it('lança se não alcançar o alvo após MAX_STEPS', async () => {
    const t = new AlsaMidiTransport()
    vi.spyOn(t, 'readStatus').mockResolvedValue(statusOf('normal')) // nunca muda
    vi.spyOn(t, 'sendCcClick').mockResolvedValue()

    await expect(t.setSystemMode('tuner')).rejects.toThrow('Não alcançou o modo tuner')
  })
})

describe('AlsaMidiTransport.setBypass', () => {
  const ACK = [0xf0, 0x00, 0x32, 0x01, 0x08, 0x00, 0x00, 0x00, 0x00, 0x7f, 0x01, 0xf7]

  it('envia o frame de bypass on com o índice do preset e resolve com ACK', async () => {
    const t = new AlsaMidiTransport()
    const spy = vi.spyOn(t as unknown as { sendAndReceive: (f: Uint8Array) => Promise<number[][]> }, 'sendAndReceive')
      .mockResolvedValue([ACK])

    await expect(t.setBypass(true, 5)).resolves.toBeUndefined()
    const sent = Array.from(spy.mock.calls[0][0] as Uint8Array)
    expect(sent[9]).toBe(5)     // addr[0] = índice do preset
    expect(sent[12]).toBe(0x08) // addr[3] = 08 → bypass ON
  })

  it('lança se não houver ACK', async () => {
    const t = new AlsaMidiTransport()
    vi.spyOn(t as unknown as { sendAndReceive: (f: Uint8Array) => Promise<number[][]> }, 'sendAndReceive')
      .mockResolvedValue([])

    await expect(t.setBypass(false, 0)).rejects.toThrow('Sem ACK')
  })
})

describe('AlsaMidiTransport.readAllPresets (região 50 02)', () => {
  // Resposta 0d 69 sintética no formato real: header 17 B + 24 B packed + ck ck F7.
  const reply = (index: number, raw: number[]): string => {
    const addr = 2 + 21 * index
    const bytes = [0xf0, 0x00, 0x32, 0x0d, 0x69, 0x01, 0x00, 0x00, 0x02, addr & 0x7f, (addr >> 7) & 0x7f, 0, 0,
      0x50, 0x02, 0x00, 0x00, ...packJieli(raw), 0x00, 0x00, 0xf7]
    return bytes.map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ')
  }
  const rawOf = (i: number) => Array.from({ length: 21 }, (_, k) => (i + k) & 0x7f)

  it('lê os 36 em lote espaçado e relê só o que faltou', async () => {
    const t = new AlsaMidiTransport()
    const exec = vi.spyOn(t as any, 'amidiExec').mockImplementation(async (args: unknown) => {
      const a = args as string[]
      if (a.includes('-i')) return Array.from({ length: 36 }, (_, i) => i).filter((i) => i !== 7).map((i) => reply(i, rawOf(i))).join('\n')
      return reply(7, rawOf(7)) // releitura individual do slot que faltou
    })
    const blob = await t.readAllPresets()
    expect(blob.length).toBe(36 * 21)
    expect(Array.from(blob.subarray(7 * 21, 8 * 21))).toEqual(rawOf(7))
    expect(Array.from(blob.subarray(35 * 21, 36 * 21))).toEqual(rawOf(35))
    expect(exec).toHaveBeenCalledTimes(2)
    // v99: 30 ms perde ~1/3 das respostas; 60 ms já responde tudo (medido em 2026-12-01)
    const args = exec.mock.calls[0][0] as string[]
    expect(Number(args[args.indexOf('-i') + 1])).toBeGreaterThanOrEqual(60)
  })

  it('falha explicitamente se algum slot não responde (nunca completa com fábrica)', async () => {
    const t = new AlsaMidiTransport()
    vi.spyOn(t as any, 'amidiExec').mockImplementation(async (args: unknown) =>
      (args as string[]).includes('-i') ? reply(0, rawOf(0)) : '')
    await expect(t.readAllPresets()).rejects.toThrow(/presets 1, 2/)
  })
})

describe('AlsaMidiTransport: loopback', () => {
  const ACK = [0xf0, 0x00, 0x32, 0x01, 0x08, 0x00, 0x00, 0x00, 0x00, 0x7f, 0x01, 0xf7]
  const answer = (value: number) => {
    const body = [0, 4, 0, 0, 0, 0xd0, 1, 0, 0, value]
    const raw = [0x00, 0x59, 0x23, body.length - 1, 0, ...body, ~body.reduce((a, b) => a + b, 0) & 255]
    return [0xf0, ...Array.from(packJieli(raw)).slice(0, Math.ceil((raw.length * 8) / 7)), 0xf7]
  }
  const spyOn = (t: AlsaMidiTransport) =>
    vi.spyOn(t as unknown as { sendAndReceive: (f: Uint8Array) => Promise<number[][]> }, 'sendAndReceive')

  it('readLoopback lê o valor e tenta de novo quando a resposta se perde', async () => {
    const t = new AlsaMidiTransport()
    const spy = spyOn(t).mockResolvedValueOnce([]).mockResolvedValueOnce([answer(0)])
    await expect(t.readLoopback()).resolves.toBe(false)
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('readLoopback lança depois de 3 tentativas sem resposta', async () => {
    const t = new AlsaMidiTransport()
    spyOn(t).mockResolvedValue([])
    await expect(t.readLoopback()).rejects.toThrow(/loopback/)
  })

  it('setLoopback exige ACK e confere relendo', async () => {
    const t = new AlsaMidiTransport()
    const spy = spyOn(t).mockResolvedValueOnce([ACK]).mockResolvedValueOnce([answer(0)])
    await expect(t.setLoopback(false)).resolves.toBeUndefined()
    expect(Array.from(spy.mock.calls[0][0] as Uint8Array).slice(4, 6)).toEqual([0x49, 0x00])
  })

  it('setLoopback lança sem ACK ou se a releitura não confere', async () => {
    const t = new AlsaMidiTransport()
    spyOn(t).mockResolvedValueOnce([])
    await expect(t.setLoopback(true)).rejects.toThrow('Sem ACK')
    const t2 = new AlsaMidiTransport()
    spyOn(t2).mockResolvedValueOnce([ACK]).mockResolvedValueOnce([answer(0)])
    await expect(t2.setLoopback(true)).rejects.toThrow(/conferir/)
  })
})

describe('AlsaMidiTransport: slots de IR (memória USR)', () => {
  const ACK = [0xf0, 0x00, 0x32, 0x01, 0x08, 0x00, 0x00, 0x00, 0x00, 0x7f, 0x01, 0xf7]
  /** Pedal simulado: interpreta leitura (0x23), escrita (0x22) e apagamento (0x21) sobre 256 KB de USR. */
  async function fakePedal(t: AlsaMidiTransport, opts: { dropWriteAt?: number; storeFails?: boolean } = {}) {
    const { unpackJieli } = await import('../../../src/main/protocol/jieli-pack')
    const usr = Buffer.alloc(0x40000, 0x5a)
    const log: string[] = []
    const calls: string[] = []
    const reply = (off: number, data: number[]) => {
      const body = [0, 5, off & 255, (off >>> 8) & 255, (off >>> 16) & 255, (off >>> 24) & 255, data.length & 255, data.length >> 8, 0, ...data]
      const raw = [0x00, 0x59, 0x23, (body.length - 1) & 255, (body.length - 1) >> 8, ...body, ~body.reduce((a, b) => a + b, 0) & 255]
      return [0xf0, ...Array.from(packJieli(raw)).slice(0, Math.ceil((raw.length * 8) / 7)), 0xf7]
    }
    const staging = Buffer.alloc(0x2000)
    const answer = (f: number[]): number[] | null => {
      const r = Array.from(unpackJieli(f.slice(1, -1)))
      const raw = (r[7] | (r[8] << 8) | (r[9] << 16) | (r[10] << 24)) >>> 0
      if (r[2] === 0x22 && raw < 0x2000) { Buffer.from(r.slice(14, 14 + (r[11] | (r[12] << 8)))).copy(staging, raw); log.push(`temp ${raw.toString(16)}`); return ACK }
      if (r[2] === 0x22 && raw === 0xa0000000) { log.push('previa'); return ACK }
      if (r[2] === 0x22 && raw >= 0xf0000000 && raw < 0xf0000009) {
        const slot = raw - 0xf0000000; log.push(`guardar ${slot + 1}`)
        if (opts.storeFails) return ACK
        usr.fill(0xff, slot * 0x4000, (slot + 1) * 0x4000); staging.copy(usr, slot * 0x4000); return ACK
      }
      const off = raw - 0x70000000
      if (r[2] === 0x21) { log.push(`apagar ${off.toString(16)}`); usr.fill(0xff, off, off + 0x1000); return ACK }
      const n = r[11] | (r[12] << 8)
      if (r[2] === 0x22) {
        log.push(`gravar ${off.toString(16)} ${n}`)
        if (opts.dropWriteAt === off) return null
        Buffer.from(r.slice(14, 14 + n)).copy(usr, off); return ACK
      }
      log.push(`ler ${off.toString(16)} ${n}`)
      return reply(off + 0x70000000, Array.from(usr.subarray(off, off + n)))
    }
    // Como o amidi real: envia todos os -S antes de ler; o buffer do ALSA guarda ~4 KB e o resto se perde.
    vi.spyOn(t as unknown as { amidiExec: (a: string[]) => Promise<string> }, 'amidiExec').mockImplementation(async (args) => {
      const i = args.indexOf('-S'); const bytes: number[] = []
      for (let k = i + 1; k < args.length && !args[k].startsWith('-'); k++) bytes.push(...args[k].split(' ').map((h) => parseInt(h, 16)))
      calls.push(args.includes('-i') ? 'lote' : 'um')
      const out = parseSysexFrames(bytes).flatMap((f) => answer(f) ?? []).slice(0, 4096)
      return out.map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ')
    })
    return { usr, log, calls }
  }
  const slotData = (seed: number) => { const b = Buffer.alloc(0x2000, seed); b.write('CAB\0', 0, 'latin1'); return b }

  it('writeIrSlot: apaga os 2 setores do slot, grava em blocos de 1015 e confere relendo', async () => {
    const t = new AlsaMidiTransport()
    const { usr, log } = await fakePedal(t)
    await t.writeIrSlot(3, slotData(7))
    expect(log.filter((l) => l.startsWith('apagar'))).toEqual(['apagar 28000', 'apagar 29000'])
    expect(log.filter((l) => l.startsWith('gravar')).map((l) => Number(l.split(' ')[2]))).toEqual([1015, 1015, 1015, 1015, 1015, 1015, 1015, 1015, 72])
    expect(usr.subarray(0x28000, 0x2a000).equals(slotData(7))).toBe(true)
    expect(usr[0x27fff]).toBe(0x5a); expect(usr[0x2a000]).toBe(0x5a)
  })

  it('writeIrSlot recusa slot fora de 1-8 e dados que não são um slot CAB de 8 KB', async () => {
    const t = new AlsaMidiTransport()
    const { log } = await fakePedal(t)
    await expect(t.writeIrSlot(0, slotData(1))).rejects.toThrow()
    await expect(t.writeIrSlot(9, slotData(1))).rejects.toThrow()
    await expect(t.writeIrSlot(1, Buffer.alloc(0x2000))).rejects.toThrow(/CAB/)
    await expect(t.writeIrSlot(1, slotData(1).subarray(0, 100))).rejects.toThrow()
    expect(log).toEqual([])
  })

  it('writeIrSlot lança se um bloco não tiver ACK depois de 3 tentativas', async () => {
    const t = new AlsaMidiTransport()
    await fakePedal(t, { dropWriteAt: 0x24000 + 1015 })
    await expect(t.writeIrSlot(1, slotData(2))).rejects.toThrow(/Sem ACK/)
  })

  it('readIrSlot e readIrHeaders leem a memória USR', async () => {
    const t = new AlsaMidiTransport()
    const { usr, calls } = await fakePedal(t)
    slotData(9).copy(usr, 0x24000 + 7 * 0x2000)
    expect((await t.readIrSlot(8)).equals(slotData(9))).toBe(true)
    // 8 blocos de 1 KB em 3 chamadas (3+3+2): cabe no buffer de ~4 KB, nada a pedir de novo
    expect(calls).toEqual(['lote', 'lote', 'lote'])
    calls.length = 0
    const heads = await t.readIrHeaders()
    expect(calls).toEqual(['lote'])
    expect(heads).toHaveLength(8)
    expect(Buffer.from(heads[7].subarray(0, 4)).toString('latin1')).toBe('CAB\0')
  })

  const ampData = (seed: number) => { const b = Buffer.alloc(0x4000, seed); b.write('AM2\0', 0, 'latin1'); return b }

  it('writeUsrSlot(amp): apaga os 4 setores do amp e grava 16 KB sem tocar nos vizinhos', async () => {
    const { AMP_SLOTS } = await import('../../../src/main/protocol/usr-slots')
    const t = new AlsaMidiTransport()
    const { usr, log } = await fakePedal(t)
    await t.writeUsrSlot(AMP_SLOTS, 5, ampData(3))
    expect(log.filter((l) => l.startsWith('apagar'))).toEqual(['apagar 10000', 'apagar 11000', 'apagar 12000', 'apagar 13000'])
    expect(usr.subarray(0x10000, 0x14000).equals(ampData(3))).toBe(true)
    expect(usr[0xffff]).toBe(0x5a); expect(usr[0x14000]).toBe(0x5a)
    await expect(t.writeUsrSlot(AMP_SLOTS, 10, ampData(3))).rejects.toThrow()
    await expect(t.writeUsrSlot(AMP_SLOTS, 1, Buffer.alloc(0x4000))).rejects.toThrow(/assinatura/)
    await expect(t.writeUsrSlot(AMP_SLOTS, 1, slotData(1))).rejects.toThrow()
  })
})

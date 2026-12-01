import { describe, it, expect, vi } from 'vitest'
import { ScreenTuner } from '@main/services/screen-tuner'
import type { PedalStatus } from '@shared/types/device'

const NORMAL: PedalStatus = { bankIndex: 8, slotIndex: 2, mode: 'normal', bypass: false }
const BYPASS: PedalStatus = { bankIndex: 8, slotIndex: null, mode: null, bypass: true }

function setup(initial: PedalStatus = NORMAL, audioName: string | null = 'TANK-Gv2') {
  const pedal = { status: initial }
  const setBypass = vi.fn(async (on: boolean, _index: number) => { pedal.status = on ? BYPASS : NORMAL })
  const readStatus = vi.fn(async () => pedal.status)
  const tuner = new ScreenTuner(async () => audioName, readStatus, setBypass)
  return { tuner, pedal, setBypass, readStatus }
}

describe('ScreenTuner', () => {
  it('abre ligando o bypass e devolve o nome da placa do pedal; fecha desligando', async () => {
    const { tuner, setBypass } = setup()
    expect(await tuner.open(34)).toEqual({ audioName: 'TANK-Gv2' })
    expect(tuner.isOpen()).toBe(true)
    expect(await tuner.close()).toBe(true)
    expect(setBypass.mock.calls).toEqual([[true, 34], [false, 34]])
    expect(tuner.isOpen()).toBe(false)
  })

  it('sem placa de som do pedal, não envia nada e não abre', async () => {
    const { tuner, setBypass, readStatus } = setup(NORMAL, null)
    await expect(tuner.open(34)).rejects.toThrow()
    expect(readStatus).not.toHaveBeenCalled()
    expect(setBypass).not.toHaveBeenCalled()
    expect(tuner.isOpen()).toBe(false)
  })

  it('com o bypass já ligado antes, não mexe nele ao abrir nem ao fechar', async () => {
    const { tuner, setBypass } = setup(BYPASS)
    await tuner.open(34)
    expect(await tuner.close()).toBe(false)
    expect(setBypass).not.toHaveBeenCalled()
  })

  it('recusa abrir com o afinador do pedal ativo (o áudio USB fica mudo)', async () => {
    const { tuner, setBypass } = setup({ ...NORMAL, mode: 'tuner' })
    await expect(tuner.open(34)).rejects.toThrow()
    expect(setBypass).not.toHaveBeenCalled()
    expect(tuner.isOpen()).toBe(false)
  })

  it('se o bypass acabou por fora, fechar não envia nada', async () => {
    const { tuner, pedal, setBypass } = setup()
    await tuner.open(34)
    pedal.status = NORMAL
    setBypass.mockClear()
    expect(await tuner.close()).toBe(false)
    expect(setBypass).not.toHaveBeenCalled()
  })

  it('abandon encerra a sessão sem tocar no pedal', async () => {
    const { tuner, setBypass } = setup()
    await tuner.open(34)
    setBypass.mockClear()
    tuner.abandon()
    expect(tuner.isOpen()).toBe(false)
    await tuner.close()
    expect(setBypass).not.toHaveBeenCalled()
  })

  it('falha ao ligar o bypass não deixa a sessão (nem o microfone) liberada', async () => {
    const { tuner, setBypass } = setup()
    setBypass.mockRejectedValueOnce(new Error('sem ACK'))
    await expect(tuner.open(34)).rejects.toThrow('sem ACK')
    expect(tuner.isOpen()).toBe(false)
  })

  it('se fechar falhar, o áudio é bloqueado mas dá para tentar desligar o bypass de novo', async () => {
    const { tuner, setBypass } = setup()
    await tuner.open(34)
    setBypass.mockRejectedValueOnce(new Error('sem ACK'))
    await expect(tuner.close()).rejects.toThrow('sem ACK')
    expect(tuner.isOpen()).toBe(false)
    await tuner.close()
    expect(setBypass).toHaveBeenLastCalledWith(false, 34)
    expect(setBypass).toHaveBeenCalledTimes(3)
  })

  it('close pedido durante a abertura espera e desfaz o bypass', async () => {
    const { tuner, pedal, setBypass } = setup()
    const opening = tuner.open(34)
    const closing = tuner.close()
    await Promise.all([opening, closing])
    expect(setBypass.mock.calls).toEqual([[true, 34], [false, 34]])
    expect(pedal.status).toEqual(NORMAL)
    expect(tuner.isOpen()).toBe(false)
  })
})

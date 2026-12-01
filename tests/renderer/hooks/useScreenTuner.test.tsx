import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { usePresetStore } from '@renderer/stores/preset-store'

const startTunerAudio = vi.fn()
vi.mock('@renderer/audio/tunerAudio', () => ({ startTunerAudio: (...args: unknown[]) => startTunerAudio(...args) }))

import { useScreenTuner } from '@renderer/hooks/useScreenTuner'

const log: string[] = []
const open = vi.fn()
const close = vi.fn()
const abandon = vi.fn()
const stopAudio = vi.fn()
const reapply = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  log.length = 0
  open.mockImplementation(async () => { log.push('main abre'); return { audioName: 'TANK-Gv2' } })
  close.mockImplementation(async () => { log.push('main fecha'); return true })
  abandon.mockImplementation(async () => { log.push('abandona') })
  stopAudio.mockImplementation(() => { log.push('para áudio') })
  reapply.mockImplementation(() => { log.push('reaplica') })
  startTunerAudio.mockImplementation(async () => { log.push('abre áudio'); return stopAudio })
  ;(window as any).tankGApi = { screenTuner: { open, close, abandon } }
  usePresetStore.setState({
    connectionStatus: 'connected', currentBank: 9, currentSlot: 'C', bypass: false,
    systemMode: 'normal', screenTuner: 'closed', toastMessage: null,
  })
})

const setup = () => renderHook(() => useScreenTuner(reapply))

describe('useScreenTuner', () => {
  it('liga o bypass antes de abrir o áudio', async () => {
    const { result } = setup()
    await act(() => result.current.open())
    expect(open).toHaveBeenCalledWith(34)
    expect(log).toEqual(['main abre', 'abre áudio'])
    expect(startTunerAudio.mock.calls[0][0]).toBe('TANK-Gv2')
    expect(result.current.phase).toBe('open')
    expect(usePresetStore.getState().bypass).toBe(true)
  })

  it('ao fechar, para o áudio, restaura o pedal e só então reaplica', async () => {
    const { result } = setup()
    await act(() => result.current.open())
    log.length = 0
    await act(() => result.current.close())
    expect(log).toEqual(['para áudio', 'main fecha', 'reaplica'])
    expect(result.current.phase).toBe('closed')
    expect(usePresetStore.getState().bypass).toBe(false)
  })

  it('com o bypass já ligado antes, continua ligado ao fechar e nada é reaplicado', async () => {
    usePresetStore.setState({ bypass: true })
    close.mockResolvedValue(false) // o main não ligou o bypass, então não desliga
    const { result } = setup()
    await act(() => result.current.open())
    await act(() => result.current.close())
    expect(usePresetStore.getState().bypass).toBe(true)
    expect(reapply).not.toHaveBeenCalled()
  })

  it('se o áudio falhar, restaura o pedal, reaplica e avisa', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    startTunerAudio.mockRejectedValue(new Error('sem entrada'))
    const { result } = setup()
    await act(() => result.current.open())
    expect(log).toEqual(['main abre', 'main fecha', 'reaplica'])
    expect(result.current.phase).toBe('closed')
    expect(usePresetStore.getState().bypass).toBe(false)
    expect(usePresetStore.getState().toastMessage).not.toBeNull()
    error.mockRestore()
  })

  it('se o main recusar abrir, o áudio nem é aberto', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    open.mockRejectedValue(new Error('sem placa'))
    const { result } = setup()
    await act(() => result.current.open())
    expect(startTunerAudio).not.toHaveBeenCalled()
    expect(result.current.phase).toBe('closed')
    expect(usePresetStore.getState().toastMessage).not.toBeNull()
    error.mockRestore()
  })

  it('clique duplo não abre duas vezes', async () => {
    const { result } = setup()
    await act(async () => { await Promise.all([result.current.open(), result.current.open()]) })
    expect(open).toHaveBeenCalledOnce()
  })

  it('bypass desligado por fora (troca de preset) fecha a tela sem desfazer a ação', async () => {
    const { result } = setup()
    await act(() => result.current.open())
    log.length = 0
    act(() => usePresetStore.getState().setBypass(false))
    expect(log).toEqual(['para áudio', 'abandona'])
    expect(close).not.toHaveBeenCalled()
    expect(reapply).not.toHaveBeenCalled()
    expect(result.current.phase).toBe('closed')
  })

  it('pedal desconectado fecha a tela e para o áudio', async () => {
    const { result } = setup()
    await act(() => result.current.open())
    act(() => usePresetStore.getState().setConnectionStatus('disconnected'))
    expect(stopAudio).toHaveBeenCalledOnce()
    expect(abandon).toHaveBeenCalledOnce()
    expect(result.current.phase).toBe('closed')
  })

  it('bypass encerrado por fora durante a abertura do áudio cancela a abertura', async () => {
    let finish!: () => void
    startTunerAudio.mockImplementation((_n: string, _p: unknown, _e: unknown, signal: AbortSignal) =>
      new Promise((_res, rej) => { finish = () => (signal.aborted ? rej(signal.reason) : undefined) }))
    const { result } = setup()
    let opening!: Promise<void>
    await act(async () => { opening = result.current.open(); await Promise.resolve(); await Promise.resolve() })
    act(() => usePresetStore.getState().setBypass(false))
    await act(async () => { finish(); await opening })
    expect(result.current.phase).toBe('closed')
    expect(abandon).toHaveBeenCalledOnce()
    expect(close).not.toHaveBeenCalled()
    expect(usePresetStore.getState().toastMessage).toBeNull()
  })

  it('se a restauração falhar, avisa e mostra o editor travado com a saída do bypass', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    close.mockRejectedValue(new Error('sem ACK'))
    const { result } = setup()
    await act(() => result.current.open())
    await act(() => result.current.close())
    expect(result.current.phase).toBe('closed')
    expect(usePresetStore.getState().bypass).toBe(true)
    expect(reapply).not.toHaveBeenCalled()
    expect(usePresetStore.getState().toastMessage).not.toBeNull()
    error.mockRestore()
  })

  it('desmontar para o áudio', async () => {
    const { result, unmount } = setup()
    await act(() => result.current.open())
    unmount()
    expect(stopAudio).toHaveBeenCalledOnce()
  })
})

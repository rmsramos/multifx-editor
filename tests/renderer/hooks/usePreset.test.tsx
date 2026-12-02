import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { usePreset } from '@renderer/hooks/usePreset'
import { usePresetStore } from '@renderer/stores/preset-store'

const applyLive = vi.fn().mockResolvedValue(undefined)
const select = vi.fn().mockResolvedValue(undefined)

beforeEach(() => {
  vi.useFakeTimers()
  applyLive.mockClear()
  select.mockClear()
  ;(window as any).tankGApi = { preset: { applyLive, select } }
  usePresetStore.setState({
    currentBank: 1, currentSlot: 'A',
    dirtyIndices: new Set<number>(), isDirty: false, isCurrentDirty: false,
  })
})
afterEach(() => vi.useRealTimers())

describe('usePreset: live apply', () => {
  it('edição agenda applyLive com throttle de 150ms', () => {
    const { result } = renderHook(() => usePreset())
    act(() => result.current.updateAmp({ gain: 90 }))
    expect(applyLive).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(150))
    expect(applyLive).toHaveBeenCalledTimes(1)
    expect(applyLive.mock.calls[0][0].amp.gain).toBe(90)
  })

  it('várias edições dentro da janela disparam um único applyLive (com o último valor)', () => {
    const { result } = renderHook(() => usePreset())
    act(() => {
      result.current.updateAmp({ gain: 70 })
      result.current.updateAmp({ gain: 80 })
      result.current.updateAmp({ gain: 99 })
    })
    act(() => vi.advanceTimersByTime(150))
    expect(applyLive).toHaveBeenCalledTimes(1)
    expect(applyLive.mock.calls[0][0].amp.gain).toBe(99)
  })

  it('selectPreset envia Program Change e NÃO reaplica preset limpo', async () => {
    const { result } = renderHook(() => usePreset())
    await act(async () => result.current.selectPreset(2, 'B'))
    expect(select).toHaveBeenCalledWith(5) // (2-1)*4 + 1
    act(() => vi.advanceTimersByTime(300))
    expect(applyLive).not.toHaveBeenCalled()
  })

  it('selectPreset silencia a sync por 1,5 s a partir da troca CONCLUÍDA, não do clique', async () => {
    // PC demora 3 s (fila atrás do polling): o silêncio tem de valer depois disso.
    select.mockImplementationOnce(async () => { vi.advanceTimersByTime(3000) })
    const { result } = renderHook(() => usePreset())
    await act(async () => result.current.selectPreset(2, 'B'))
    expect(usePresetStore.getState().pedalSyncMutedUntil).toBeGreaterThanOrEqual(Date.now() + 1400)
  })

  it('selectPreset reaplica preset que estava modificado', async () => {
    usePresetStore.setState({ dirtyIndices: new Set([5]) })
    const { result } = renderHook(() => usePreset())
    await act(async () => result.current.selectPreset(2, 'B'))
    act(() => vi.advanceTimersByTime(150))
    expect(applyLive).toHaveBeenCalledTimes(1)
  })
})

describe('usePreset: descartar edições', () => {
  it('reverte o slot atual à baseline e reaplica a versão salva ao pedal', () => {
    const { result } = renderHook(() => usePreset())
    act(() => result.current.updateAmp({ gain: 99 }))
    act(() => vi.advanceTimersByTime(150))
    applyLive.mockClear()

    act(() => result.current.discardEdits())
    expect(usePresetStore.getState().currentPreset.amp.gain).toBe(64) // baseline
    expect(usePresetStore.getState().isCurrentDirty).toBe(false)

    act(() => vi.advanceTimersByTime(150))
    expect(applyLive).toHaveBeenCalledTimes(1)
    expect(applyLive.mock.calls[0][0].amp.gain).toBe(64) // pedal recebe a versão salva
  })

  it('não faz nada nem reaplica quando não há edição', () => {
    const { result } = renderHook(() => usePreset())
    act(() => result.current.discardEdits())
    act(() => vi.advanceTimersByTime(150))
    expect(applyLive).not.toHaveBeenCalled()
  })
})

describe('usePreset: afinador (otimista)', () => {
  it('entra no afinador otimisticamente antes do pedal confirmar e reconcilia depois', async () => {
    let resolveTuner: (mode: string) => void = () => {}
    const tunerSet = vi.fn(() => new Promise((r) => { resolveTuner = r }))
    ;(window as any).tankGApi = { preset: { applyLive, select }, tuner: { set: tunerSet } }
    usePresetStore.setState({ systemMode: 'normal', previousMode: 'normal' })

    const { result } = renderHook(() => usePreset())
    let pending: Promise<void>
    act(() => { pending = result.current.toggleTuner() })

    // Otimista: systemMode já é 'tuner' e o botão está pendente, mesmo sem o pedal responder.
    expect(usePresetStore.getState().systemMode).toBe('tuner')
    expect(result.current.tunerPending).toBe(true)
    expect(tunerSet).toHaveBeenCalledWith('tuner')

    await act(async () => { resolveTuner('tuner'); await pending })
    expect(usePresetStore.getState().systemMode).toBe('tuner')
    expect(result.current.tunerPending).toBe(false)
  })

  it('reverte a mudança otimista se o pedal falhar', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const tunerSet = vi.fn().mockRejectedValue(new Error('sem ACK'))
    const realShowToast = usePresetStore.getState().showToast
    const showToast = vi.fn()
    ;(window as any).tankGApi = { preset: { applyLive, select }, tuner: { set: tunerSet } }
    usePresetStore.setState({ systemMode: 'normal', previousMode: 'normal', showToast })
    onTestFinished(() => usePresetStore.setState({ showToast: realShowToast })) // não vazar o falso para os próximos testes

    const { result } = renderHook(() => usePreset())
    await act(async () => { await result.current.toggleTuner() })

    expect(usePresetStore.getState().systemMode).toBe('normal') // revertido
    expect(result.current.tunerPending).toBe(false)
    expect(showToast).toHaveBeenCalled()
    consoleError.mockRestore()
  })
})

describe('usePreset: import/export', () => {
  const imported = {
    bank: 9, slot: 'D',
    noiseGate: 10,
    amp: { enabled: true, type: '1J120_CL · JC-120 Jazz Chorus', gain: 12, treble: 1, middle: 2, bass: 3, volume: 4 },
    mod: { enabled: false, speed: 5, fx: 6 },
    delay: { enabled: false, time: 7, mix: 8 },
    reverb: { enabled: false, mix: 9, decay: 11 },
    irCab: 3,
    color: { r: 1, g: 2, b: 3 },
  }

  it('importa herdando o slot atual (descarta bank/slot do arquivo) e aplica ao vivo', async () => {
    const importFile = vi.fn().mockResolvedValue(imported)
    ;(window as any).tankGApi = { preset: { applyLive, select, importFile } }
    usePresetStore.setState({ currentBank: 3, currentSlot: 'C' })

    const { result } = renderHook(() => usePreset())
    await act(async () => { await result.current.importPreset() })

    const cur = usePresetStore.getState().currentPreset
    expect(cur.bank).toBe(3)       // slot atual, não o 9D do arquivo
    expect(cur.slot).toBe('C')
    expect(cur.amp.gain).toBe(12)  // conteúdo veio do arquivo
    expect(cur.irCab).toBe(3)
    act(() => vi.advanceTimersByTime(150))
    expect(applyLive).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['backup', /backup with all 36 presets/],
    ['format', /not a valid preset/],
  ])('arquivo recusado (%s): avisa o motivo e não altera nada', async (reason, text) => {
    const importFile = vi.fn().mockResolvedValue({ invalid: reason })
    ;(window as any).tankGApi = { preset: { applyLive, select, importFile } }
    const before = usePresetStore.getState().currentPreset
    const { result } = renderHook(() => usePreset())
    await act(async () => { await result.current.importPreset() })
    act(() => vi.advanceTimersByTime(150))
    expect(applyLive).not.toHaveBeenCalled()
    expect(usePresetStore.getState().currentPreset).toBe(before)
    expect(usePresetStore.getState().toastMessage).toMatch(text)
    expect(usePresetStore.getState().toastVariant).toBe('error')
  })

  it('import cancelado (null) não altera nada nem aplica ao vivo', async () => {
    const importFile = vi.fn().mockResolvedValue(null)
    ;(window as any).tankGApi = { preset: { applyLive, select, importFile } }
    const { result } = renderHook(() => usePreset())
    await act(async () => { await result.current.importPreset() })
    act(() => vi.advanceTimersByTime(150))
    expect(applyLive).not.toHaveBeenCalled()
  })
})

describe('usePreset: bypass (o pedal recarrega o preset salvo ao sair)', () => {
  const setBypassOnPedal = vi.fn().mockResolvedValue(undefined)
  beforeEach(() => {
    setBypassOnPedal.mockClear()
    ;(window as any).tankGApi.bypass = { set: setBypassOnPedal }
  })
  afterEach(() => usePresetStore.setState({ bypass: false }))

  it('ao desligar, reaplica os ajustes não salvos e ignora leituras do pedal até lá', async () => {
    const { result } = renderHook(() => usePreset())
    act(() => result.current.updateAmp({ gain: 70 }))
    act(() => vi.advanceTimersByTime(150))
    usePresetStore.setState({ bypass: true })
    applyLive.mockClear()
    // A operação pode demorar (volta ao LIVE): o silêncio vale a partir do fim dela.
    setBypassOnPedal.mockImplementationOnce(async () => { vi.advanceTimersByTime(3000) })

    await act(async () => result.current.toggleBypass())
    expect(usePresetStore.getState().applyPending).toBe(true)
    expect(usePresetStore.getState().pedalSyncMutedUntil).toBeGreaterThanOrEqual(Date.now() + 1400)
    act(() => vi.advanceTimersByTime(150))
    expect(applyLive).toHaveBeenCalledTimes(1)
    expect(applyLive.mock.calls[0][0].amp.gain).toBe(70)
  })

  it('sem ajustes, desligar não reaplica nada', async () => {
    usePresetStore.setState({ bypass: true })
    const { result } = renderHook(() => usePreset())
    await act(async () => result.current.toggleBypass())
    act(() => vi.advanceTimersByTime(300))
    expect(applyLive).not.toHaveBeenCalled()
  })

  it('ligar não reaplica', async () => {
    usePresetStore.setState({ dirtyIndices: new Set([0]), isDirty: true, isCurrentDirty: true })
    const { result } = renderHook(() => usePreset())
    await act(async () => result.current.toggleBypass())
    act(() => vi.advanceTimersByTime(300))
    expect(usePresetStore.getState().bypass).toBe(true)
    expect(applyLive).not.toHaveBeenCalled()
  })
})

describe('usePreset: salvar em outro preset e trocar de lugar', () => {
  const save = vi.fn()
  const swap = vi.fn()
  beforeEach(() => {
    save.mockReset().mockResolvedValue(undefined)
    swap.mockReset()
    ;(window as any).tankGApi = { preset: { applyLive, select, save, swap } }
    usePresetStore.setState({ toastMessage: null, backupBusy: false })
  })

  it('salvar em: grava o preset da tela no destino, vai para ele e avisa', async () => {
    const { result } = renderHook(() => usePreset())
    act(() => result.current.updateAmp({ gain: 99 }))
    await act(async () => { await result.current.saveTo(3, 'B') })
    expect(save).toHaveBeenCalledOnce()
    expect(save.mock.calls[0][0]).toBe(9)
    expect(save.mock.calls[0][1]).toMatchObject({ bank: 3, slot: 'B', amp: { gain: 99 } })
    expect(select).toHaveBeenCalledWith(9)
    const st = usePresetStore.getState()
    expect([st.currentBank, st.currentSlot]).toEqual([3, 'B'])
    expect(st.currentPreset.amp.gain).toBe(99)
    expect(st.presets[0].amp.gain).toBe(64) // origem voltou ao salvo
    expect(st.isDirty).toBe(false)
    expect(st.toastMessage).toMatch(/3B/)
    act(() => vi.advanceTimersByTime(300))
    expect(applyLive).not.toHaveBeenCalled() // nada a reaplicar: o destino já está salvo
  })

  it('salvar em: falha não muda a tela nem troca de preset', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    save.mockRejectedValue(new Error('sem ACK'))
    const { result } = renderHook(() => usePreset())
    await act(async () => { await result.current.saveTo(3, 'B') })
    expect(select).not.toHaveBeenCalled()
    expect(usePresetStore.getState().currentBank).toBe(1)
    expect(usePresetStore.getState().toastVariant).toBe('error')
    error.mockRestore()
  })

  it('trocar: atualiza os dois slots com o que o pedal confirmou e vai para o destino', async () => {
    const base = usePresetStore.getState().presets
    swap.mockResolvedValue([{ ...base[9], amp: { ...base[9].amp, gain: 11 } }, { ...base[0], amp: { ...base[0].amp, gain: 22 } }])
    const { result } = renderHook(() => usePreset())
    await act(async () => { await result.current.swapWith(3, 'B') })
    expect(swap).toHaveBeenCalledWith(0, 9)
    expect(select).toHaveBeenCalledWith(9)
    const st = usePresetStore.getState()
    expect(st.presets[0].amp.gain).toBe(11)
    expect(st.currentPreset.amp.gain).toBe(22)
    expect([st.currentBank, st.currentSlot]).toEqual([3, 'B'])
    expect(st.toastMessage).toMatch(/1A.*3B/)
  })

  it('trocar: falha não muda nada', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    swap.mockRejectedValue(new Error('não confirmada'))
    const before = usePresetStore.getState().presets
    const { result } = renderHook(() => usePreset())
    await act(async () => { await result.current.swapWith(3, 'B') })
    expect(select).not.toHaveBeenCalled()
    expect(usePresetStore.getState().presets).toBe(before)
    expect(usePresetStore.getState().toastVariant).toBe('error')
    error.mockRestore()
  })

  it('trava a tela durante a operação e ignora clique duplo', async () => {
    let busy = false
    save.mockImplementation(async () => { busy = usePresetStore.getState().backupBusy })
    const { result } = renderHook(() => usePreset())
    await act(async () => { await Promise.all([result.current.saveTo(3, 'B'), result.current.swapWith(2, 'A')]) })
    expect(busy).toBe(true)
    expect(swap).not.toHaveBeenCalled()
    expect(usePresetStore.getState().backupBusy).toBe(false)
  })
})

describe('usePreset: operações entre slots esperam os envios ao vivo terminarem', () => {
  it('não grava enquanto a fila ainda está aplicando ajustes', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    ;(window as any).tankGApi = { preset: { applyLive, select, save } }
    usePresetStore.setState({ syncState: 'applying', backupBusy: false })
    const { result } = renderHook(() => usePreset())
    let done = false
    act(() => { void result.current.saveTo(3, 'B').then(() => { done = true }) })
    await act(async () => { await vi.advanceTimersByTimeAsync(1000) })
    expect(save).not.toHaveBeenCalled()
    act(() => usePresetStore.setState({ syncState: 'synced' }))
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(save).toHaveBeenCalledOnce()
    await act(async () => { await vi.advanceTimersByTimeAsync(300) })
    expect(done).toBe(true)
  })

  it('desiste e avisa se os envios não terminarem a tempo', async () => {
    const save = vi.fn()
    ;(window as any).tankGApi = { preset: { applyLive, select, save } }
    usePresetStore.setState({ syncState: 'applying', backupBusy: false, toastMessage: null })
    const { result } = renderHook(() => usePreset())
    act(() => { void result.current.saveTo(3, 'B') })
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
    expect(save).not.toHaveBeenCalled()
    expect(usePresetStore.getState().toastVariant).toBe('error')
    expect(usePresetStore.getState().backupBusy).toBe(false)
    act(() => usePresetStore.setState({ syncState: 'synced' }))
  })
})

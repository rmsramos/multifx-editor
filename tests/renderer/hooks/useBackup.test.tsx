import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { usePresetStore } from '@renderer/stores/preset-store'
import { useSettingsStore } from '@renderer/stores/settings-store'
import { useBackup } from '@renderer/hooks/useBackup'

const exportAll = vi.fn()
const restore = vi.fn()
const presets = Array.from({ length: 36 }, (_, i) => ({ ...usePresetStore.getState().presets[i], noiseGate: 99 }))

beforeEach(() => {
  vi.clearAllMocks()
  ;(window as any).tankGApi = { backup: { exportAll, restore } }
  useSettingsStore.setState({ locale: 'en' })
  usePresetStore.setState({ currentBank: 2, currentSlot: 'C', isDirty: false, backupBusy: false, toastMessage: null, dirtyIndices: new Set() })
})

describe('useBackup', () => {
  it('salvar: avisa onde o arquivo ficou e trava a tela enquanto lê', async () => {
    let busyDuring = false
    exportAll.mockImplementation(async () => { busyDuring = usePresetStore.getState().backupBusy; return '/tmp/x.atkg' })
    const { result } = renderHook(() => useBackup())
    await act(() => result.current.exportAll())
    expect(busyDuring).toBe(true)
    expect(usePresetStore.getState().backupBusy).toBe(false)
    expect(usePresetStore.getState().toastMessage).toContain('/tmp/x.atkg')
  })

  it('salvar cancelado: sem aviso', async () => {
    exportAll.mockResolvedValue(null)
    const { result } = renderHook(() => useBackup())
    await act(() => result.current.exportAll())
    expect(usePresetStore.getState().toastMessage).toBeNull()
  })

  it('restaurar: manda o preset atual e se há ajustes não salvos, e troca os presets da tela pelos do pedal', async () => {
    usePresetStore.setState({ isDirty: true, dirtyIndices: new Set([3]) })
    restore.mockResolvedValue({ status: 'restored', changed: 2, autoBackup: '/b/auto.atkg', presets })
    const { result } = renderHook(() => useBackup())
    await act(() => result.current.restore())
    expect(restore).toHaveBeenCalledWith(6, true) // 2C
    const s = usePresetStore.getState()
    expect(s.presets[0].noiseGate).toBe(99)
    expect(s.isDirty).toBe(false)
    expect(s.toastVariant).toBe('success')
    expect(s.toastMessage).toContain('/b/auto.atkg')
    expect(s.pedalSyncMutedUntil).toBeGreaterThan(Date.now())
  })

  it.each([
    ['unchanged', { status: 'unchanged' }, 'success'],
    ['invalid', { status: 'invalid', reason: 'x' }, 'error'],
  ])('restaurar %s: avisa sem mexer nos presets', async (_n, value, variant) => {
    const before = usePresetStore.getState().presets
    restore.mockResolvedValue(value)
    const { result } = renderHook(() => useBackup())
    await act(() => result.current.restore())
    expect(usePresetStore.getState().presets).toBe(before)
    expect(usePresetStore.getState().toastVariant).toBe(variant)
  })

  it('falha na restauração: aviso de erro e destrava', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    restore.mockRejectedValue(new Error('sem ACK'))
    const { result } = renderHook(() => useBackup())
    await act(() => result.current.restore())
    expect(usePresetStore.getState().toastVariant).toBe('error')
    expect(usePresetStore.getState().backupBusy).toBe(false)
    error.mockRestore()
  })

  it('clique duplo não abre duas operações', async () => {
    restore.mockResolvedValue({ status: 'cancelled' })
    const { result } = renderHook(() => useBackup())
    await act(async () => { await Promise.all([result.current.restore(), result.current.restore(), result.current.exportAll()]) })
    expect(restore).toHaveBeenCalledOnce()
    expect(exportAll).not.toHaveBeenCalled()
  })
})

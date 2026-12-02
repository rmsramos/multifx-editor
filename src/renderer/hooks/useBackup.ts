import { useCallback, useRef } from 'react'
import { PRESET_SLOTS } from '@shared/constants'
import { usePresetStore } from '../stores/preset-store'
import { tr } from '../i18n'

/** Backup e restauração dos 36 presets do pedal (.atkg). Trava a tela enquanto fala com o pedal. */
export function useBackup() {
  const busy = useRef(false)

  const run = useCallback(async (job: () => Promise<void>) => {
    if (busy.current) return
    busy.current = true
    usePresetStore.getState().setBackupBusy(true)
    try {
      await job()
    } finally {
      busy.current = false
      usePresetStore.getState().setBackupBusy(false)
    }
  }, [])

  const exportAll = useCallback(() => run(async () => {
    try {
      const path = await window.tankGApi.backup.exportAll()
      if (path) usePresetStore.getState().showToast(tr('toast.backupSaved', { path }), 'success')
    } catch (error) {
      console.error('Falha ao salvar o backup:', error)
      usePresetStore.getState().showToast(tr('toast.backupFailed'))
    }
  }), [run])

  const restore = useCallback((mode: 'backup' | 'factory' = 'backup') => run(async () => {
    const { currentBank, currentSlot, isDirty, showToast } = usePresetStore.getState()
    const index = (currentBank - 1) * 4 + PRESET_SLOTS.indexOf(currentSlot)
    try {
      const result = await window.tankGApi.backup.restore(index, isDirty, mode)
      if (result.status === 'unchanged') showToast(tr('toast.backupUnchanged'), 'success')
      if (result.status === 'invalid') {
        console.error('Backup inválido:', result.reason)
        showToast(tr('toast.backupInvalid'))
      }
      if (result.status === 'restored') {
        const store = usePresetStore.getState()
        store.mutePedalSync(1500) // o pedal acabou de recarregar o preset atual
        store.setAllPresets(result.presets)
        const factory = result.kind === 'factory-am3' || result.kind === 'factory-am4'
        showToast(tr(factory ? 'toast.factoryRestored' : 'toast.backupRestored', { count: result.changed, path: result.autoBackup }), 'success')
      }
    } catch (error) {
      console.error('Falha ao restaurar o backup:', error)
      showToast(tr('toast.backupRestoreFailed'))
    }
  }), [run])

  return { exportAll, restore }
}

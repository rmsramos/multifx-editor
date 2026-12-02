import { useCallback, useRef, useState } from 'react'
import { usePresetStore } from '../stores/preset-store'
import { tr } from '../i18n'

export type IrNamesState = 'idle' | 'reading' | 'failed' | 'ready'

/** Slots de IR do pedal: lê os nomes, importa .wav, restaura e exporta. Trava a tela enquanto grava. */
export function useIrs() {
  const [state, setState] = useState<IrNamesState>('idle')
  const [busySlot, setBusySlot] = useState<number | null>(null)
  const busy = useRef(false)

  const reload = useCallback(async () => {
    setState('reading')
    try {
      usePresetStore.getState().setIrNames(await window.tankGApi.ir.list())
      setState('ready')
    } catch (error) {
      console.error('Falha ao ler os IRs:', error)
      setState('failed')
    }
  }, [])

  const run = useCallback(async (slot: number, lock: boolean, job: () => Promise<void>) => {
    if (busy.current) return
    busy.current = true
    setBusySlot(slot)
    if (lock) usePresetStore.getState().setBackupBusy(true)
    try {
      await job()
    } finally {
      busy.current = false
      setBusySlot(null)
      if (lock) usePresetStore.getState().setBackupBusy(false)
    }
  }, [])

  const write = useCallback((slot: number, kind: 'import' | 'restore') => run(slot, true, async () => {
    const { showToast } = usePresetStore.getState()
    try {
      const result = kind === 'import' ? await window.tankGApi.ir.import(slot) : await window.tankGApi.ir.restore(slot)
      if (result.status === 'invalid') {
        console.error('Arquivo de IR recusado:', result.reason)
        showToast(tr(kind === 'import' ? 'toast.irWavInvalid' : 'toast.irRestoreInvalid'))
      }
      if (result.status === 'unchanged') showToast(tr('toast.irUnchanged', { slot }), 'success')
      if (result.status === 'written') {
        const store = usePresetStore.getState()
        const names = store.irNames.length === 8 ? [...store.irNames] : Array<string | null>(8).fill(null)
        names[slot - 1] = result.name
        store.setIrNames(names)
        showToast(tr('toast.irWritten', { slot, path: result.autoBackup }), 'success')
      }
    } catch (error) {
      console.error('Falha ao gravar o IR:', error)
      showToast(tr('toast.irFailed'))
    }
  }), [run])

  const exportWav = useCallback((slot: number, name: string) => run(slot, false, async () => {
    try {
      const path = await window.tankGApi.ir.export(slot, name)
      if (path) usePresetStore.getState().showToast(tr('toast.irExported', { path }), 'success')
    } catch (error) {
      console.error('Falha ao exportar o IR:', error)
      usePresetStore.getState().showToast(tr('toast.irExportFailed'))
    }
  }), [run])

  return {
    state,
    busySlot,
    reload,
    importWav: (slot: number) => write(slot, 'import'),
    restore: (slot: number) => write(slot, 'restore'),
    exportWav,
  }
}

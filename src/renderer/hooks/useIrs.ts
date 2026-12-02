import { useCallback, useRef, useState } from 'react'
import type { IrRestoreInfo } from '@shared/types/device'
import { usePresetStore } from '../stores/preset-store'
import { tr } from '../i18n'

export type IrNamesState = 'idle' | 'reading' | 'failed' | 'ready'

/** Slots de IR do pedal: lê os nomes, importa .wav, restaura e exporta. Trava a tela enquanto grava. */
export function useIrs() {
  const [state, setState] = useState<IrNamesState>('idle')
  const [busySlot, setBusySlot] = useState<number | null>(null)
  const [restoreInfo, setRestoreInfo] = useState<IrRestoreInfo>({ previous: Array(8).fill(null), factoryKnown: false })
  const busy = useRef(false)

  // Só arquivos locais: rápido e sem falar com o pedal.
  const loadRestoreInfo = useCallback(async () => {
    try {
      setRestoreInfo(await window.tankGApi.ir.restoreInfo())
    } catch (error) {
      console.error('Falha ao listar as cópias dos IRs:', error)
    }
  }, [])

  const reload = useCallback(async () => {
    setState('reading')
    void loadRestoreInfo()
    try {
      usePresetStore.getState().setIrNames(await window.tankGApi.ir.list())
      setState('ready')
    } catch (error) {
      console.error('Falha ao ler os IRs:', error)
      setState('failed')
    }
  }, [loadRestoreInfo])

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

  const write = useCallback((slot: number, kind: 'import' | 'previous' | 'factory' | 'file') => run(slot, true, async () => {
    const { showToast } = usePresetStore.getState()
    try {
      const result = kind === 'import' ? await window.tankGApi.ir.import(slot) : await window.tankGApi.ir.restore(slot, kind)
      if (result.status === 'invalid') {
        console.error('Arquivo de IR recusado:', result.reason)
        if (kind === 'import') showToast(tr('toast.irWavInvalid'))
        else if (result.code === 'none') showToast(tr('toast.irNoPrevious', { slot }))
        else if (result.code === 'factory') showToast(tr('toast.irFactoryInvalid'))
        else showToast(tr('toast.irRestoreInvalid'))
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
    await loadRestoreInfo()
  }), [run, loadRestoreInfo])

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
    restoreInfo,
    restore: (slot: number, mode: 'previous' | 'factory' | 'file') => write(slot, mode),
    exportWav,
  }
}

import { useCallback, useRef, useState } from 'react'
import type { IrRestoreInfo, IrWriteResult, ModelImportPreview } from '@shared/types/device'
import { usePresetStore } from '../stores/preset-store'
import { tr } from '../i18n'

export type SlotNamesState = 'idle' | 'reading' | 'failed' | 'ready'
export type SlotKind = 'amp' | 'ir'

const COUNT: Record<SlotKind, number> = { amp: 9, ir: 8 }
const TOASTS = {
  ir: { invalid: 'toast.irWavInvalid', none: 'toast.irNoPrevious', restoreInvalid: 'toast.irRestoreInvalid', unchanged: 'toast.irUnchanged', written: 'toast.irWritten', failed: 'toast.irFailed' },
  amp: { invalid: 'toast.ampNamInvalid', none: 'toast.ampNoPrevious', restoreInvalid: 'toast.ampRestoreInvalid', unchanged: 'toast.ampUnchanged', written: 'toast.ampWritten', failed: 'toast.ampFailed' },
} as const

const setNames = (kind: SlotKind, names: (string | null)[]) =>
  kind === 'ir' ? usePresetStore.getState().setIrNames(names) : usePresetStore.getState().setAmpNames(names)

/** Slots de amp ou de IR do pedal: lê os nomes, importa, restaura e (IR) exporta. Trava a tela enquanto fala com o pedal. */
export function useModelSlots(kind: SlotKind) {
  const api = kind === 'ir' ? window.tankGApi.ir : window.tankGApi.amp
  const [state, setState] = useState<SlotNamesState>('idle')
  const [busySlot, setBusySlot] = useState<number | null>(null)
  const [restoreInfo, setRestoreInfo] = useState<IrRestoreInfo>({ previous: Array(COUNT[kind]).fill(null), factoryKnown: false })
  const busy = useRef(false)

  // Só arquivos locais: rápido e sem falar com o pedal.
  const loadRestoreInfo = useCallback(async () => {
    try {
      setRestoreInfo(await api.restoreInfo())
    } catch (error) {
      console.error(`Falha ao listar as cópias (${kind}):`, error)
    }
  }, [api, kind])

  const reload = useCallback(async () => {
    setState('reading')
    void loadRestoreInfo()
    try {
      setNames(kind, await api.list())
      setState('ready')
    } catch (error) {
      console.error(`Falha ao ler os nomes (${kind}):`, error)
      setState('failed')
    }
  }, [api, kind, loadRestoreInfo])

  const run = useCallback(async (slot: number, job: () => Promise<void>) => {
    if (busy.current || usePresetStore.getState().backupBusy) return
    busy.current = true
    setBusySlot(slot)
    usePresetStore.getState().setBackupBusy(true)
    try {
      await job()
    } finally {
      busy.current = false
      setBusySlot(null)
      usePresetStore.getState().setBackupBusy(false)
    }
  }, [])

  /** Avisos e nomes depois de uma gravação (importar ou restaurar). */
  const report = useCallback((slot: number, mode: 'import' | 'previous' | 'factory' | 'file', result: IrWriteResult) => {
    const { showToast } = usePresetStore.getState()
    const msg = TOASTS[kind]
    if (result.status === 'invalid') {
      console.error('Arquivo recusado:', result.reason)
      if (mode === 'import') showToast(tr(msg.invalid))
      else if (result.code === 'none') showToast(tr(msg.none, { slot }))
      else if (result.code === 'factory') showToast(tr('toast.irFactoryInvalid'))
      else showToast(tr(msg.restoreInvalid))
    }
    if (result.status === 'unchanged') showToast(tr(msg.unchanged, { slot }), 'success')
    if (result.status === 'written') {
      const store = usePresetStore.getState()
      const current = kind === 'ir' ? store.irNames : store.ampNames
      const names = current.length === COUNT[kind] ? [...current] : Array<string | null>(COUNT[kind]).fill(null)
      names[slot - 1] = result.name
      setNames(kind, names)
      showToast(tr(msg.written, { slot, path: result.autoBackup }), 'success')
    }
  }, [kind])

  const failed = useCallback((error: unknown) => {
    console.error(`Falha ao gravar (${kind}):`, error)
    usePresetStore.getState().showToast(tr(TOASTS[kind].failed))
  }, [kind])

  const restore = useCallback((slot: number, mode: 'previous' | 'factory' | 'file') => run(slot, async () => {
    try {
      report(slot, mode, await api.restore(slot, mode))
    } catch (error) {
      failed(error)
    }
    await loadRestoreInfo()
  }), [api, run, report, failed, loadRestoreInfo])

  // Importar: 1) escolhe e converte o arquivo; 2) a tela pede o nome; 3) grava com o nome escolhido.
  const [pending, setPending] = useState<(Extract<ModelImportPreview, { status: 'ready' }> & { slot: number }) | null>(null)

  const importFile = useCallback((slot: number) => run(slot, async () => {
    try {
      const preview = await api.import(slot)
      if (preview.status === 'ready') setPending({ ...preview, slot })
      else if (preview.status === 'invalid') report(slot, 'import', preview)
    } catch (error) {
      failed(error)
    }
  }), [api, run, report, failed])

  const confirmImport = useCallback((name: string) => {
    const target = pending
    setPending(null)
    if (!target) return Promise.resolve()
    return run(target.slot, async () => {
      try {
        report(target.slot, 'import', await api.importConfirm(target.slot, name))
      } catch (error) {
        failed(error)
      }
      await loadRestoreInfo()
    })
  }, [api, pending, run, report, failed, loadRestoreInfo])

  const cancelImport = useCallback(() => {
    if (pending) void api.importConfirm(pending.slot, null).catch(() => {})
    setPending(null)
  }, [api, pending])

  const exportWav = useCallback((slot: number, name: string) => run(slot, async () => {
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
    importFile,
    pending,
    confirmImport,
    cancelImport,
    restoreInfo,
    restore,
    exportWav,
  }
}

import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS } from '../shared/ipc-channels'
import type {
  ConnectionStatus,
  DeviceInfo,
  DiscoveredDevice,
  PedalStatus,
  SyncState,
  SystemMode,
  BackupRestoreResult,
  IrWriteResult,
  ModelImportPreview,
  IrRestoreInfo,
  PresetImportResult,
} from '../shared/types/device'
import type { Preset, PresetSlot } from '../shared/types/preset'
import type { Locale } from '../shared/i18n'

let unsavedChecker: (() => boolean) | null = null

const api = {
  app: {
    hasUnsaved: (): boolean => unsavedChecker?.() ?? false,
    onCheckUnsaved: (checker: () => boolean): void => {
      unsavedChecker = checker
    },
    setLocale: (locale: Locale): void => ipcRenderer.send(IPC_CHANNELS.APP_SET_LOCALE, locale),
  },
  device: {
    scan: (): Promise<DiscoveredDevice[]> => ipcRenderer.invoke(IPC_CHANNELS.DEVICE_SCAN),
    connect: (deviceId?: string): Promise<DeviceInfo> =>
      ipcRenderer.invoke(IPC_CHANNELS.DEVICE_CONNECT, deviceId),
    disconnect: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.DEVICE_DISCONNECT),
    getStatus: (): Promise<ConnectionStatus> => ipcRenderer.invoke(IPC_CHANNELS.DEVICE_STATUS),
    getInfo: (): Promise<DeviceInfo | null> => ipcRenderer.invoke(IPC_CHANNELS.DEVICE_INFO),
    onStatusChanged: (callback: (status: ConnectionStatus) => void) => {
      const listener = (_event: any, status: ConnectionStatus) => callback(status)
      ipcRenderer.on(IPC_CHANNELS.DEVICE_STATUS_CHANGED, listener)
      return (): void => {
        ipcRenderer.removeListener(IPC_CHANNELS.DEVICE_STATUS_CHANGED, listener)
      }
    },
    onPedalStateChanged: (callback: (status: PedalStatus) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, status: PedalStatus) => callback(status)
      ipcRenderer.on(IPC_CHANNELS.PEDAL_STATE_CHANGED, listener)
      return (): void => {
        ipcRenderer.removeListener(IPC_CHANNELS.PEDAL_STATE_CHANGED, listener)
      }
    },
  },
  preset: {
    readAll: (): Promise<Preset[]> => ipcRenderer.invoke(IPC_CHANNELS.PRESET_READ_ALL),
    applyLive: (preset: Preset): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.PRESET_APPLY_LIVE, preset),
    select: (index: number): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.PRESET_SELECT, index),
    save: (index: number, preset: Preset): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.PRESET_SAVE, index, preset),
    /** Troca dois presets salvos de lugar; devolve o novo conteúdo de [a, b]. */
    swap: (a: number, b: number): Promise<[Preset, Preset]> => ipcRenderer.invoke(IPC_CHANNELS.PRESET_SWAP, a, b),
    importFile: (): Promise<PresetImportResult> => ipcRenderer.invoke(IPC_CHANNELS.PRESET_IMPORT),
    exportFile: (preset: Preset): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.PRESET_EXPORT, preset),
    onLiveChanged: (callback: (preset: Preset) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, preset: Preset) => callback(preset)
      ipcRenderer.on(IPC_CHANNELS.PRESET_LIVE_CHANGED, listener)
      return (): void => {
        ipcRenderer.removeListener(IPC_CHANNELS.PRESET_LIVE_CHANGED, listener)
      }
    },
  },
  sync: {
    retry: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.SYNC_RETRY),
    onStateChanged: (callback: (state: SyncState) => void) => {
      const listener = (_event: any, state: SyncState) => callback(state)
      ipcRenderer.on(IPC_CHANNELS.SYNC_STATE_CHANGED, listener)
      return (): void => {
        ipcRenderer.removeListener(IPC_CHANNELS.SYNC_STATE_CHANGED, listener)
      }
    },
  },
  tuner: {
    set: (target: SystemMode): Promise<SystemMode> =>
      ipcRenderer.invoke(IPC_CHANNELS.TUNER_SET, target),
  },
  loopback: {
    /** Lê o loopback: o que o computador toca no pedal volta na gravação USB. */
    get: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.LOOPBACK_GET),
    set: (on: boolean): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.LOOPBACK_SET, on),
  },
  bypass: {
    set: (on: boolean, index: number): Promise<void> =>
      ipcRenderer.invoke(IPC_CHANNELS.BYPASS_SET, on, index),
  },
  backup: {
    /** Lê os 36 presets do pedal e salva num .atkg; devolve o caminho ou null (cancelado). */
    exportAll: (): Promise<string | null> => ipcRenderer.invoke(IPC_CHANNELS.BACKUP_EXPORT),
    /** Escolhe um .atkg, confirma e grava no pedal; currentIndex é recarregado no fim. */
    restore: (currentIndex: number, hasUnsaved: boolean, mode: 'backup' | 'factory' = 'backup'): Promise<BackupRestoreResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.BACKUP_RESTORE, currentIndex, hasUnsaved, mode),
  },
  ir: {
    /** Nomes gravados nos 8 slots de IR (null = sem nome, usar o do manual). */
    list: (): Promise<(string | null)[]> => ipcRenderer.invoke(IPC_CHANNELS.IR_LIST),
    /** Escolhe um .wav e prepara o slot (1-8); grava só em importConfirm, com o nome escolhido. */
    import: (slot: number): Promise<ModelImportPreview> => ipcRenderer.invoke(IPC_CHANNELS.IR_IMPORT, slot),
    /** Grava o IR preparado com `name` (null = desistir), guardando antes uma cópia do slot. */
    importConfirm: (slot: number, name: string | null): Promise<IrWriteResult> => ipcRenderer.invoke(IPC_CHANNELS.IR_IMPORT_CONFIRM, slot, name),
    /** Restaura o slot: IR anterior (desfazer), original de fábrica ou uma cópia escolhida. */
    restore: (slot: number, mode: 'previous' | 'factory' | 'file'): Promise<IrWriteResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.IR_RESTORE, slot, mode),
    /** Cópias anteriores de cada slot e se o arquivo de fábrica já é conhecido (só arquivos locais). */
    restoreInfo: (): Promise<IrRestoreInfo> => ipcRenderer.invoke(IPC_CHANNELS.IR_RESTORE_INFO),
    /** Salva o IR do slot num .wav; devolve o caminho ou null. */
    export: (slot: number, name: string): Promise<string | null> => ipcRenderer.invoke(IPC_CHANNELS.IR_EXPORT, slot, name),
  },
  amp: {
    /** Nomes gravados nos 9 slots de amp (null = sem nome, usar o do manual). */
    list: (): Promise<(string | null)[]> => ipcRenderer.invoke(IPC_CHANNELS.AMP_LIST),
    /** Escolhe um .nam (A2) e converte para o slot (1-9); grava só em importConfirm, com o nome escolhido. */
    import: (slot: number): Promise<ModelImportPreview> => ipcRenderer.invoke(IPC_CHANNELS.AMP_IMPORT, slot),
    /** Grava o amp preparado com `name` (null = desistir), guardando antes uma cópia do slot. */
    importConfirm: (slot: number, name: string | null): Promise<IrWriteResult> => ipcRenderer.invoke(IPC_CHANNELS.AMP_IMPORT_CONFIRM, slot, name),
    /** Restaura o slot: amp anterior (desfazer), original de fábrica ou uma cópia escolhida. */
    restore: (slot: number, mode: 'previous' | 'factory' | 'file'): Promise<IrWriteResult> =>
      ipcRenderer.invoke(IPC_CHANNELS.AMP_RESTORE, slot, mode),
    restoreInfo: (): Promise<IrRestoreInfo> => ipcRenderer.invoke(IPC_CHANNELS.AMP_RESTORE_INFO),
  },
  screenTuner: {
    /** Liga o bypass (se preciso), libera o áudio e devolve o nome da placa de som do pedal. */
    open: (index: number): Promise<{ audioName: string }> =>
      ipcRenderer.invoke(IPC_CHANNELS.SCREEN_TUNER_OPEN, index),
    /** Bloqueia o áudio e volta ao estado anterior; true se desligou o bypass. */
    close: (): Promise<boolean> => ipcRenderer.invoke(IPC_CHANNELS.SCREEN_TUNER_CLOSE),
    /** Bloqueia o áudio sem tocar no pedal (o bypass acabou por fora). */
    abandon: (): Promise<void> => ipcRenderer.invoke(IPC_CHANNELS.SCREEN_TUNER_ABANDON),
  },
}

export type TankGApi = typeof api

contextBridge.exposeInMainWorld('tankGApi', api)

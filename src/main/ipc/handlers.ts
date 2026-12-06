import { app, ipcMain, dialog } from 'electron'
import { IPC_CHANNELS } from '../../shared/ipc-channels'
import { AlsaMidiTransport } from '../transport/alsa-midi-transport'
import { PresetService } from '../services/preset-service'
import { ParamWriteQueue } from '../services/param-write-queue'
import type { Preset } from '../../shared/types/preset'
import { DeviceStateMonitor } from '../services/device-state-monitor'
import { BypassController } from '../services/bypass-controller'
import { ScreenTuner } from '../services/screen-tuner'
import { readAlsaCardName } from '../audio/alsa-card-name'
import { restrictPermissions } from '../audio/permissions'
import { liveBytesToPreset } from '../protocol/mvave-codec'
import { PRESET_SLOTS } from '../../shared/constants'
import type { SystemMode } from '../../shared/types/device'
import fs from 'fs/promises'
import { basename, join } from 'path'
import { BackupService } from '../services/backup-service'
import { SlotService } from '../services/slot-service'
import { decodePreset } from '../protocol/preset-codec'
import { parseRestoreFile, type RestoreFile } from '../protocol/restore-file'
import { decodeAllPresets } from '../protocol/preset-codec'
import { translate, type Locale, type MessageKey } from '../../shared/i18n'
import type { BackupRestoreResult, IrWriteResult, ModelImportPreview, PresetImportResult } from '../../shared/types/device'
import { IrService } from '../services/ir-service'
import { AmpService } from '../services/amp-service'
import { ModelSlotService } from '../services/model-slot-service'
import { IR_SLOTS, headerName, isValidSlot, withSlotName } from '../protocol/usr-slots'
import { ATKG_SIZE } from '../protocol/atkg'

// Transporte: USB-MIDI via ALSA (validado contra o hardware em 2026-06-10).
let transport: AlsaMidiTransport
let presetService: PresetService
let writeQueue: ParamWriteQueue
let stateMonitor: DeviceStateMonitor
let bypassController: BypassController
let screenTuner: ScreenTuner

/** Pausa o polling durante a operação: nenhuma leitura no meio de um estado transitório. */
async function withMonitorPaused<T>(fn: () => Promise<T>): Promise<T> {
  stateMonitor.pause()
  try {
    return await fn()
  } finally {
    stateMonitor.resume()
  }
}

/** Desfaz o bypass do afinador na tela, se estiver aberto (usado ao fechar a janela). */
export function closeScreenTuner(): Promise<boolean> {
  return withMonitorPaused(() => screenTuner.close())
}

export function registerIpcHandlers(mainWindow: Electron.BrowserWindow, getLocale: () => Locale): void {
  transport = new AlsaMidiTransport()
  writeQueue = new ParamWriteQueue((addr, value) => transport.writeParam(addr, value))
  // Sair do bypass recarrega o preset da flash: o próximo apply precisa reescrever tudo.
  bypassController = new BypassController(transport, () => writeQueue.invalidate())
  screenTuner = new ScreenTuner(
    async () => {
      const port = transport.getPort()
      return port ? readAlsaCardName(port) : null
    },
    () => transport.readStatus(),
    (on, index) => bypassController.set(on, index)
  )
  restrictPermissions(mainWindow.webContents.session, () => screenTuner.isOpen())
  stateMonitor = new DeviceStateMonitor(
    () => transport.readStatus(),
    () => transport.readActivePreset(),
    () => transport.getStatus() === 'connected',
    (status) => {
      if (!status.bypass) {
        // O bypass acabou (pelo app ou por fora): não há mais nada a desfazer.
        bypassController.forget()
        screenTuner.abandon()
      }
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.PEDAL_STATE_CHANGED, status)
    },
    (live, status, readStartedAt) => {
      writeQueue.observe(live, readStartedAt) // o que o pedal tem de fato (inclui mudanças feitas no próprio pedal)
      if (mainWindow.isDestroyed() || status.slotIndex === null) return
      const preset = liveBytesToPreset(live, status.bankIndex + 1, PRESET_SLOTS[status.slotIndex])
      mainWindow.webContents.send(IPC_CHANNELS.PRESET_LIVE_CHANGED, preset)
    }
  )
  stateMonitor.start()
  // Para o polling ao fechar a janela — evita send() em janela destruída e timer pendente.
  mainWindow.on('closed', () => stateMonitor.stop())
  writeQueue.onStateChange((state) => {
    if (state === 'applying') stateMonitor.pause()
    else stateMonitor.resume()
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.SYNC_STATE_CHANGED, state)
  })
  transport.onStatusChange((status) => {
    // Ao (re)conectar, o buffer do pedal é desconhecido — próximo apply escreve tudo.
    if (status === 'connected') writeQueue.invalidate()
    console.log(`[device] status: ${status}`)
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send(IPC_CHANNELS.DEVICE_STATUS_CHANGED, status)
  })
  presetService = new PresetService(transport)
  const slotService = new SlotService(transport)
  const backupService = new BackupService(transport, join(app.getPath('userData'), 'backups'))
  const irService = new IrService(transport, join(app.getPath('userData'), 'backups', 'ir'))
  const ampService = new AmpService(transport, join(app.getPath('userData'), 'backups', 'amp'))
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => translate(getLocale(), key, params)

  // Diagnóstico do ciclo de conexão: o scan roda a cada 4s (sonda do renderer),
  // então só logamos quando o resultado muda — aparição/sumiço do pedal na porta.
  let lastScanIds = ''
  ipcMain.handle(IPC_CHANNELS.DEVICE_SCAN, async () => {
    const devices = await transport.scan()
    const ids = devices.map((d) => d.id).join(',')
    if (ids !== lastScanIds) {
      console.log(`[device] portas MIDI: ${ids || '(nenhuma)'}`)
      lastScanIds = ids
    }
    return devices
  })

  ipcMain.handle(IPC_CHANNELS.DEVICE_CONNECT, async (_event, deviceId?: string) => {
    console.log(`[device] conectando em ${deviceId ?? '(auto)'}...`)
    try {
      const info = await transport.connect(deviceId)
      console.log(`[device] conectado: ${info.id}`)
      return info
    } catch (error) {
      console.error(`[device] falha ao conectar: ${(error as Error).message}`)
      throw error
    }
  })

  ipcMain.handle(IPC_CHANNELS.DEVICE_DISCONNECT, async () => transport.disconnect())

  ipcMain.handle(IPC_CHANNELS.DEVICE_STATUS, () => transport.getStatus())
  ipcMain.handle(IPC_CHANNELS.DEVICE_INFO, () => transport.getInfo())

  ipcMain.handle(IPC_CHANNELS.PRESET_READ_ALL, async () => presetService.readAll())

  ipcMain.handle(IPC_CHANNELS.PRESET_APPLY_LIVE, (_event, preset: Preset) => {
    writeQueue.enqueuePreset(preset)
  })

  ipcMain.handle(IPC_CHANNELS.PRESET_SELECT, async (_event, index: number) => {
    // Antes do PC, interrompe os envios ao vivo: o resto da rodada cairia no preset novo. O cancel
    // também esquece o estado aplicado, porque o PC recarrega o preset da flash. Os ajustes não salvos
    // continuam no app e são reenviados quando o usuário volta ao preset.
    await writeQueue.cancel()
    await transport.selectPreset(index)
    bypassController.forget() // o Program Change também tira o pedal do bypass
  })

  ipcMain.handle(IPC_CHANNELS.PRESET_SAVE, async (_event, index: number, preset: Preset) =>
    withMonitorPaused(() => transport.savePreset(index, preset))
  )

  ipcMain.handle(IPC_CHANNELS.PRESET_SWAP, async (_event, a: number, b: number) =>
    withMonitorPaused(async () => {
      const result = await slotService.swap(a, b)
      const at = (i: number) => [Math.floor(i / 4) + 1, PRESET_SLOTS[i % 4]] as const
      return [decodePreset(result.a, ...at(a)), decodePreset(result.b, ...at(b))]
    })
  )

  ipcMain.handle(IPC_CHANNELS.TUNER_SET, async (_event, target: SystemMode) =>
    withMonitorPaused(() => transport.setSystemMode(target))
  )

  ipcMain.handle(IPC_CHANNELS.LOOPBACK_GET, async () => withMonitorPaused(() => transport.readLoopback()))
  ipcMain.handle(IPC_CHANNELS.LOOPBACK_SET, async (_event, on: boolean) => withMonitorPaused(() => transport.setLoopback(on === true)))

  ipcMain.handle(IPC_CHANNELS.BYPASS_SET, async (_event, on: boolean, index: number) =>
    withMonitorPaused(() => bypassController.set(on, index))
  )

  ipcMain.handle(IPC_CHANNELS.SCREEN_TUNER_OPEN, async (_event, index: number) =>
    withMonitorPaused(() => screenTuner.open(index))
  )
  ipcMain.handle(IPC_CHANNELS.SCREEN_TUNER_CLOSE, async () => closeScreenTuner())
  ipcMain.handle(IPC_CHANNELS.SCREEN_TUNER_ABANDON, () => screenTuner.abandon())

  ipcMain.handle(IPC_CHANNELS.SYNC_RETRY, async () => writeQueue.retry())

  ipcMain.handle(IPC_CHANNELS.BACKUP_EXPORT, async () => {
    const date = new Date().toISOString().slice(0, 10)
    const { filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: `tank-g-presets-${date}.atkg`,
      filters: [{ name: 'Tank G presets', extensions: ['atkg'] }],
    })
    if (!filePath) return null
    const file = await withMonitorPaused(() => backupService.exportAll())
    await fs.writeFile(filePath, file)
    return filePath
  })

  ipcMain.handle(IPC_CHANNELS.BACKUP_RESTORE, async (_event, currentIndex: number, hasUnsaved: boolean, mode: 'backup' | 'factory' = 'backup'): Promise<BackupRestoreResult> => {
    const { filePaths } = await dialog.showOpenDialog(mainWindow, {
      filters: mode === 'factory'
        ? [{ name: t('file.factory'), extensions: ['bin', 'atkg'] }]
        : [{ name: t('file.backup'), extensions: ['atkg', 'json', 'bin'] }],
      properties: ['openFile'],
    })
    if (filePaths.length === 0) return { status: 'cancelled' }
    let file: RestoreFile
    try {
      file = parseRestoreFile(filePaths[0], await fs.readFile(filePaths[0]))
    } catch (error) {
      return { status: 'invalid', reason: (error as Error).message }
    }
    const kindDetail = {
      'factory-am3': t('dialog.restoreKindAm3'),
      'factory-am4': t('dialog.restoreKindAm4'),
      mupgrade: t('dialog.restoreKindMUpgrade', { count: file.slots.size }),
      backup: mode === 'factory' ? t('dialog.restoreKindNotFactory') : '',
    }[file.kind]
    return withMonitorPaused(async () => {
      const changed = await backupService.planRestore(file.slots)
      if (changed.length === 0) return { status: 'unchanged', kind: file.kind } as const
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: [t('dialog.restoreConfirm'), t('dialog.cancel')],
        defaultId: 1,
        cancelId: 1,
        title: t(mode === 'factory' ? 'factory.title' : 'dialog.restoreTitle'),
        message: t('dialog.restoreMessage', { count: changed.length }),
        detail: [kindDetail, t(hasUnsaved ? 'dialog.restoreDetailUnsaved' : 'dialog.restoreDetail')].filter(Boolean).join('\n\n'),
      })
      if (response !== 0) return { status: 'cancelled' } as const
      const result = await backupService.restore(file.slots, currentIndex)
      // O pedal recarregou o preset atual: o último estado aplicado deixou de valer.
      writeQueue.invalidate()
      bypassController.forget()
      return { status: 'restored', kind: file.kind, changed: result.changed.length, autoBackup: result.autoBackup, presets: decodeAllPresets(result.raw) } as const
    })
  })

  // Onde está o tankG_am3_ampCab.bin do usuário (pedido uma vez, lembrado depois; vale para amps e IRs).
  const factoryPathFile = join(app.getPath('userData'), 'ir-factory.json')
  const readFactoryPath = async (): Promise<string | null> => {
    try {
      return (JSON.parse(await fs.readFile(factoryPathFile, 'utf8')) as { path?: string }).path ?? null
    } catch {
      return null
    }
  }
  const formatDate = (iso: string) =>
    new Date(iso).toLocaleString(getLocale(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

  /**
   * Handlers de um tipo de slot de modelo (amp ou IR): listar nomes, importar, restaurar (anterior, fábrica,
   * cópia) e o que o menu Restaurar oferece. Os textos vêm das chaves `<grupo>.<tipo><Sufixo>`.
   */
  const registerModelSlots = (cfg: {
    kind: 'ir' | 'amp'
    service: ModelSlotService
    channels: { list: string; import: string; importConfirm: string; restore: string; restoreInfo: string }
    importFilter: { name: string; extensions: string[] }
    prepare: (slot: number, file: Buffer, path: string) => Promise<{ data: Uint8Array; current: Buffer; name: string; includesCab?: boolean }>
  }) => {
    const { kind, service } = cfg
    const k = (group: string, suffix: string) => `${group}.${kind}${suffix}` as MessageKey
    const validSlot = (slot: number) => isValidSlot(service.slotKind, slot)

    /** Confirma, guarda o slot atual numa cópia e grava. `slotName` = nome que fica no slot. */
    const confirmAndWrite = async (slot: number, data: Uint8Array, current: Buffer, slotName: string | null, detail: string): Promise<IrWriteResult> => {
      if (current.equals(Buffer.from(data))) return { status: 'unchanged' }
      const { response } = await dialog.showMessageBox(mainWindow, {
        type: 'warning',
        buttons: [t(k('dialog', 'Confirm')), t('dialog.cancel')],
        defaultId: 1,
        cancelId: 1,
        title: t(k('dialog', 'Title')),
        message: t(k('dialog', 'Message'), { slot }),
        detail: [detail, t(k('dialog', 'Detail'))].join('\n\n'),
      })
      if (response !== 0) return { status: 'cancelled' }
      const outcome = await withMonitorPaused(() => service.write(slot, data, current))
      return outcome.status === 'unchanged' ? outcome : { status: 'written', name: slotName, autoBackup: outcome.autoBackup }
    }

    ipcMain.handle(cfg.channels.list, async () => withMonitorPaused(() => service.listNames()))

    // Importação em duas etapas: o arquivo é lido e convertido aqui; a gravação espera o nome escolhido na tela.
    let pending: { slot: number; data: Uint8Array; current: Buffer } | null = null

    ipcMain.handle(cfg.channels.import, async (_event, slot: number): Promise<ModelImportPreview> => {
      pending = null
      if (!validSlot(slot)) return { status: 'invalid', reason: 'slot' }
      const { filePaths } = await dialog.showOpenDialog(mainWindow, { filters: [cfg.importFilter], properties: ['openFile'] })
      if (filePaths.length === 0) return { status: 'cancelled' }
      try {
        const file = await fs.readFile(filePaths[0])
        const plan = await withMonitorPaused(() => cfg.prepare(slot, file, filePaths[0]))
        pending = { slot, data: plan.data, current: plan.current }
        return {
          status: 'ready',
          name: plan.name,
          nameMax: service.slotKind.nameMax,
          currentName: headerName(service.slotKind, plan.current),
          fileName: basename(filePaths[0]),
          includesCab: plan.includesCab ?? false,
        }
      } catch (error) {
        return { status: 'invalid', reason: (error as Error).message }
      }
    })

    /** Segunda etapa: grava o que foi preparado com o nome escolhido (null = desistiu). */
    ipcMain.handle(cfg.channels.importConfirm, async (_event, slot: number, name: string | null): Promise<IrWriteResult> => {
      const plan = pending
      pending = null
      if (name === null) return { status: 'cancelled' }
      if (!plan || plan.slot !== slot) return { status: 'invalid', reason: 'importação expirada' }
      let data: Uint8Array
      try {
        data = withSlotName(service.slotKind, plan.data, name)
      } catch (error) {
        return { status: 'invalid', reason: (error as Error).message }
      }
      if (plan.current.equals(Buffer.from(data))) return { status: 'unchanged' }
      const outcome = await withMonitorPaused(() => service.write(slot, data, plan.current))
      return outcome.status === 'unchanged' ? outcome : { status: 'written', name: headerName(service.slotKind, data), autoBackup: outcome.autoBackup }
    })

    ipcMain.handle(cfg.channels.restoreInfo, async () => {
      const path = await readFactoryPath()
      const factoryKnown = path !== null && (await fs.access(path).then(() => true, () => false))
      return { ...(await service.restoreInfo()), factoryKnown }
    })

    ipcMain.handle(cfg.channels.restore, async (_event, slot: number, mode: 'previous' | 'factory' | 'file' = 'file'): Promise<IrWriteResult> => {
      if (!validSlot(slot)) return { status: 'invalid', reason: 'slot' }

      if (mode === 'previous') {
        const outcome = await withMonitorPaused(() =>
          service.undo(slot, async (date, name) => {
            const { response } = await dialog.showMessageBox(mainWindow, {
              type: 'warning',
              buttons: [t(k('dialog', 'Confirm')), t('dialog.cancel')],
              defaultId: 1,
              cancelId: 1,
              title: t(k('dialog', 'Title')),
              message: t(k('dialog', 'Message'), { slot }),
              detail: [t(k('dialog', 'RestorePrevious'), { date: formatDate(date), name: name ?? t(k('dialog', 'NoName')) }), t(k('dialog', 'Detail'))].join('\n\n'),
            })
            return response === 0
          })
        )
        if (outcome.status === 'none') return { status: 'invalid', reason: 'sem cópia anterior', code: 'none' }
        if (outcome.status === 'cancelled') return outcome
        return { status: 'written', name: outcome.name, autoBackup: outcome.autoBackup }
      }

      let source: ReturnType<ModelSlotService['restoreData']>
      if (mode === 'factory') {
        // Usa o arquivo lembrado; se não houver (ou sumiu/mudou), pede uma vez e lembra.
        let path = await readFactoryPath()
        let file = path ? await fs.readFile(path).catch(() => null) : null
        let parsed = file ? (() => { try { return service.restoreData(slot, path!, file!) } catch { return null } })() : null
        if (!parsed || parsed.kind !== 'factory') {
          const { filePaths } = await dialog.showOpenDialog(mainWindow, {
            title: t('dialog.irFactoryPick'),
            filters: [{ name: t('file.irFactory'), extensions: ['bin'] }],
            properties: ['openFile'],
          })
          if (filePaths.length === 0) return { status: 'cancelled' }
          path = filePaths[0]
          file = await fs.readFile(path)
          try {
            parsed = service.restoreData(slot, path, file)
          } catch {
            parsed = null
          }
          if (!parsed || parsed.kind !== 'factory') return { status: 'invalid', reason: 'não é o arquivo de fábrica', code: 'factory' }
          await fs.writeFile(factoryPathFile, JSON.stringify({ path }))
        }
        source = parsed
      } else {
        const { filePaths } = await dialog.showOpenDialog(mainWindow, {
          defaultPath: join(app.getPath('userData'), 'backups', kind),
          filters: [{ name: t(k('file', 'Backup')), extensions: ['bin'] }],
          properties: ['openFile'],
        })
        if (filePaths.length === 0) return { status: 'cancelled' }
        try {
          source = service.restoreData(slot, filePaths[0], await fs.readFile(filePaths[0]))
        } catch (error) {
          return { status: 'invalid', reason: (error as Error).message }
        }
      }
      const name = headerName(service.slotKind, source.data)
      const current = await withMonitorPaused(() => service.readSlot(slot))
      return confirmAndWrite(slot, source.data, current, name, t(k('dialog', source.kind === 'factory' ? 'RestoreFactory' : 'RestoreSlot')))
    })
  }

  registerModelSlots({
    kind: 'ir',
    service: irService,
    channels: { list: IPC_CHANNELS.IR_LIST, import: IPC_CHANNELS.IR_IMPORT, importConfirm: IPC_CHANNELS.IR_IMPORT_CONFIRM, restore: IPC_CHANNELS.IR_RESTORE, restoreInfo: IPC_CHANNELS.IR_RESTORE_INFO },
    importFilter: { name: t('file.wav'), extensions: ['wav'] },
    prepare: (slot, file, path) => irService.prepareWav(slot, file, path),
  })

  registerModelSlots({
    kind: 'amp',
    service: ampService,
    channels: { list: IPC_CHANNELS.AMP_LIST, import: IPC_CHANNELS.AMP_IMPORT, importConfirm: IPC_CHANNELS.AMP_IMPORT_CONFIRM, restore: IPC_CHANNELS.AMP_RESTORE, restoreInfo: IPC_CHANNELS.AMP_RESTORE_INFO },
    importFilter: { name: t('file.nam'), extensions: ['nam'] },
    prepare: (slot, file, path) => ampService.prepareNam(slot, file, path),
  })

  ipcMain.handle(IPC_CHANNELS.IR_EXPORT, async (_event, slot: number, name: string): Promise<string | null> => {
    if (!isValidSlot(IR_SLOTS, slot)) return null
    const { filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: `ir${slot}-${name.replace(/[^\w .-]+/g, '_')}.wav`,
      filters: [{ name: t('file.wav'), extensions: ['wav'] }],
    })
    if (!filePath) return null
    const wav = await withMonitorPaused(() => irService.exportWav(slot))
    await fs.writeFile(filePath, wav)
    return filePath
  })

  ipcMain.handle(IPC_CHANNELS.PRESET_EXPORT, async (_event, preset: Preset) => {
    const { filePath } = await dialog.showSaveDialog(mainWindow, {
      defaultPath: `multifx-preset-${preset.bank}${preset.slot}.tkg`,
      filters: [
        { name: t('file.tkg'), extensions: ['tkg'] },
        { name: 'JSON', extensions: ['json'] },
      ],
    })
    if (!filePath) return
    const path = presetService.presetFilePath(filePath)
    await fs.writeFile(path, presetService.exportPresetFile(preset, path))
  })

  ipcMain.handle(IPC_CHANNELS.PRESET_IMPORT, async (): Promise<PresetImportResult> => {
    const { filePaths } = await dialog.showOpenDialog(mainWindow, {
      filters: [
        { name: t('file.anyPreset'), extensions: ['tkg', 'json'] },
        { name: t('file.tkg'), extensions: ['tkg'] },
        { name: 'JSON', extensions: ['json'] },
      ],
      properties: ['openFile'],
    })
    if (filePaths.length === 0) return null
    const data = await fs.readFile(filePaths[0])
    try {
      return presetService.importPresetFile(filePaths[0], data)
    } catch (error) {
      console.error(`[preset] arquivo recusado: ${(error as Error).message}`)
      return { invalid: data.length === ATKG_SIZE ? 'backup' : 'format' }
    }
  })
}

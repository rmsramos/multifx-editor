export type ConnectionStatus = 'disconnected' | 'scanning' | 'connecting' | 'connected' | 'error'

export interface DeviceInfo {
  serialNumber?: string
  id: string
  name: string
  /** Modelo reportado pelo pedal no discovery (ex.: "TANK-Gv2"). */
  model?: string
  /** Versão do firmware reportada no discovery (ex.: 96). */
  firmware?: number
}

export interface DiscoveredDevice {
  id: string
  name: string
}

/**
 * Estado da fila de escrita ao vivo (main → renderer via sync:state-changed).
 * - 'synced': fila vazia, última escrita confirmada (ACK)
 * - 'applying': fila drenando — há escritas a caminho do pedal
 * - 'error': uma escrita falhou; pendentes ficam retidos até retry()
 */
export type SyncState = 'synced' | 'applying' | 'error'

/** Importar um preset: o preset, null (cancelado) ou o motivo da recusa. */
export type PresetImportResult = import('./preset').Preset | null | { invalid: 'backup' | 'format' }

/** Origem do arquivo restaurado; factory-*: presets de fábrica do app oficial (arquivo do usuário). */
export type RestoreKind = 'backup' | 'mupgrade' | 'factory-am3' | 'factory-am4'

/** Resultado de "Restaurar backup". presets vem do pedal, relido depois da gravação. */
export type BackupRestoreResult =
  | { status: 'cancelled' }
  | { status: 'invalid'; reason: string }
  | { status: 'unchanged'; kind: RestoreKind }
  | { status: 'restored'; kind: RestoreKind; changed: number; autoBackup: string; presets: import('./preset').Preset[] }

/** Resultado de importar ou restaurar um slot de IR. */
export type IrWriteResult =
  | { status: 'cancelled' }
  | { status: 'invalid'; reason: string; code?: 'none' | 'factory' }
  | { status: 'unchanged' }
  | { status: 'written'; name: string | null; autoBackup: string }

/** Primeira etapa de importar um amp ou IR: arquivo lido e convertido, falta confirmar o nome. */
export type ModelImportPreview =
  | { status: 'cancelled' }
  | { status: 'invalid'; reason: string }
  | {
      status: 'ready'
      /** Nome sugerido (do modelo ou do arquivo), já em ASCII e no tamanho do slot. */
      name: string
      nameMax: number
      /** Nome gravado hoje no slot (null = original sem nome). */
      currentName: string | null
      fileName: string
      /** Modelo NAM que já inclui a caixa: o IR CAB dos presets deve ficar desligado. */
      includesCab: boolean
    }

/** O que o menu Restaurar de um IR pode oferecer. */
export interface IrRestoreInfo {
  /** Data (ISO) da cópia anterior de cada slot (índice 0 = slot 1); null = nada a desfazer. */
  previous: (string | null)[]
  /** O app já sabe onde está o arquivo de fábrica do app oficial. */
  factoryKnown: boolean
}

/** Modo de sistema do pedal (funções do footswitch B+C). Lido na região SysEx 0x42. */
export type SystemMode = 'normal' | 'live' | 'tuner'

/** Status do pedal lido na região 0x42 (decodificado em hardware 2026-07-05). */
export interface PedalStatus {
  /** 0-8 = bancos 1-9. Válido mesmo durante bypass. */
  bankIndex: number
  /** 0-3 = slots A-D. `null` durante bypass (padrão 7C 0F sobrepõe o campo). */
  slotIndex: number | null
  /** `null` durante bypass. */
  mode: SystemMode | null
  bypass: boolean
}

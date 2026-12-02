import { useEffect } from 'react'
import { IR_CAB_SLOTS } from '@shared/constants'
import { MODULE_COLORS } from '../theme'
import { usePresetStore } from '../stores/preset-store'
import { useIrs } from '../hooks/useIrs'
import { useTranslation } from '../i18n'
import { useSettingsStore } from '../stores/settings-store'
import ActionMenu from './ActionMenu'

interface IrViewProps {
  connected: boolean
  /** IR CAB do preset atual (0 = off) e o rótulo do preset, para marcar o slot em uso. */
  currentIr: number
  presetLabel: string
}

const ACTION = 'px-2.5 py-1 text-xs rounded border border-tank-border bg-tank-raised text-tank-text hover:border-tank-muted cursor-pointer disabled:opacity-40 disabled:cursor-default'

/** Os 8 slots de IR de gabinete do pedal, com importar .wav, exportar e restaurar. */
export default function IrView({ connected, currentIr, presetLabel }: IrViewProps) {
  const { t } = useTranslation()
  const names = usePresetStore((s) => s.irNames)
  const locale = useSettingsStore((s) => s.locale)
  const { state, busySlot, reload, importWav, restore, restoreInfo, exportWav } = useIrs()
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

  useEffect(() => {
    if (connected) void reload()
  }, [connected, reload])

  const disabled = !connected || state !== 'ready' || busySlot !== null

  return (
    <div className="h-full overflow-y-auto p-4">
      <section className="flex flex-col gap-3">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-base font-semibold">{t('ir.title')}</h1>
            <p className="mt-1 max-w-[42rem] text-xs leading-relaxed text-tank-muted">{t('ir.hint')}</p>
          </div>
          <button className={ACTION} onClick={() => void reload()} disabled={!connected || state === 'reading' || busySlot !== null}>
            {t('ir.reload')}
          </button>
        </div>

        {!connected && <p className="text-sm text-tank-muted">{t('ir.disconnected')}</p>}
        {connected && state === 'reading' && <p role="status" className="text-sm text-tank-muted">{t('ir.reading')}</p>}
        {connected && state === 'failed' && <p role="alert" className="text-sm text-red-400">{t('ir.readFailed')}</p>}

        <ol aria-label={t('ir.title')} className="rounded-md border border-tank-border bg-tank-card divide-y divide-tank-border">
          {IR_CAB_SLOTS.filter((s) => s.id > 0).map((slot) => {
            const stored = names[slot.id - 1] ?? null
            const inUse = slot.id === currentIr
            const name = stored ?? `${slot.name} (${slot.size})`
            return (
              <li
                key={slot.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5"
                style={inUse ? { boxShadow: `inset 3px 0 0 ${MODULE_COLORS.irCab}` } : undefined}
              >
                <span className="w-6 text-right font-display text-lg font-bold tabular-nums" style={{ color: MODULE_COLORS.irCab }}>
                  {slot.id}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm" title={name}>{name}</div>
                  {(stored || inUse) && (
                    <div className="flex flex-wrap gap-x-3 text-[11px] text-tank-muted">
                      {stored && <span>{t('ir.manualName', { name: `${slot.name} (${slot.size})` })}</span>}
                      {inUse && <span style={{ color: MODULE_COLORS.irCab }}>{t('ir.inUse', { preset: presetLabel })}</span>}
                    </div>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {busySlot === slot.id && <span role="status" className="text-xs text-tank-muted">{t('ir.working')}</span>}
                  <button className={ACTION} disabled={disabled} onClick={() => importWav(slot.id)}>{t('ir.import')}</button>
                  <button className={ACTION} disabled={disabled} onClick={() => exportWav(slot.id, stored ?? slot.name.split(' ')[0])}>{t('ir.export')}</button>
                  <ActionMenu
                    disabled={disabled}
                    title={t('ir.restoreTitle')}
                    buttonClassName={ACTION}
                    items={[
                      restoreInfo.previous[slot.id - 1]
                        ? { label: t('ir.restorePrevious', { date: when(restoreInfo.previous[slot.id - 1]!) }), onSelect: () => restore(slot.id, 'previous') }
                        : { label: t('ir.restorePreviousNone'), onSelect: () => {}, disabled: true },
                      { label: t(restoreInfo.factoryKnown ? 'ir.restoreFactory' : 'ir.restoreFactoryFirst'), onSelect: () => restore(slot.id, 'factory') },
                      { label: t('ir.restoreFile'), onSelect: () => restore(slot.id, 'file') },
                    ]}
                  >
                    {t('ir.restore')} ▾
                  </ActionMenu>
                </div>
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}

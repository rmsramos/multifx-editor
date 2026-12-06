import { useEffect, useState } from 'react'
import { AMP_TYPES, IR_CAB_SLOTS } from '@shared/constants'
import { MODULE_COLORS } from '../theme'
import { usePresetStore } from '../stores/preset-store'
import { useModelSlots, type SlotKind } from '../hooks/useModelSlots'
import { useTranslation } from '../i18n'
import { useSettingsStore } from '../stores/settings-store'
import ActionMenu from './ActionMenu'
import ImportNameDialog from './ImportNameDialog'

interface ModelsViewProps {
  connected: boolean
  /** Amp (1-9) e IR CAB (0 = off) do preset atual e o rótulo do preset, para marcar os slots em uso. */
  currentAmp: number
  currentIr: number
  presetLabel: string
}

const ACTION = 'px-2.5 py-1 text-xs rounded border border-tank-border bg-tank-raised text-tank-text hover:border-tank-muted cursor-pointer disabled:opacity-40 disabled:cursor-default'

/** Slots do manual: id 1.., nome de fábrica (código · equipamento) e o nome usado ao exportar. */
const FACTORY: Record<SlotKind, { id: number; name: string; code: string }[]> = {
  amp: AMP_TYPES.map((name, i) => ({ id: i + 1, name, code: name.split(' · ')[0] })),
  ir: IR_CAB_SLOTS.filter((s) => s.id > 0).map((s) => ({ id: s.id, name: `${s.name} (${s.size})`, code: s.name.split(' ')[0] })),
}

// Busca no site já filtrada (amps e amp + caixa, A2, versão lite). O usuário baixa e importa pelo fluxo normal.
const TONE3000_SEARCH = {
  amp: 'https://www.tone3000.com/search?gears=amp_amp-cab&sizes=lite&architecture=2',
  ir: 'https://www.tone3000.com/search?gears=cab',
} as const

const TEXT = {
  amp: { title: 'models.ampTitle', hint: 'models.ampHint', search: 'models.ampSearch', searchHint: 'models.ampSearchHint', readFailed: 'models.ampReadFailed', import: 'models.ampImport', restoreTitle: 'models.ampRestoreTitle', color: MODULE_COLORS.amp },
  ir: { title: 'ir.title', hint: 'ir.hint', search: 'ir.search', searchHint: 'ir.searchHint', readFailed: 'ir.readFailed', import: 'ir.import', restoreTitle: 'ir.restoreTitle', color: MODULE_COLORS.irCab },
} as const

/** Aba Modelos: os 9 amps ou os 8 IRs de gabinete do pedal (um por vez), com importar, restaurar e (IR) exportar. */
export default function ModelsView({ connected, currentAmp, currentIr, presetLabel }: ModelsViewProps) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<SlotKind>('amp')
  const amps = useModelSlots('amp')
  const irs = useModelSlots('ir')
  const { reload: reloadAmps } = amps
  const { reload: reloadIrs } = irs

  // Lê os dois tipos (os nomes também aparecem no editor). Uma leitura por vez na porta.
  useEffect(() => {
    if (connected) void reloadAmps().then(reloadIrs)
  }, [connected, reloadAmps, reloadIrs])

  const slots = kind === 'amp' ? amps : irs
  const reading = amps.state === 'reading' || irs.state === 'reading'
  const working = amps.busySlot !== null || irs.busySlot !== null

  return (
    <div className="h-full overflow-y-auto p-4">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label={t('models.show')} className="flex items-center gap-0.5 rounded bg-tank-raised border border-tank-border p-0.5">
            {(['amp', 'ir'] as const).map((k) => (
              <button
                key={k}
                onClick={() => setKind(k)}
                aria-pressed={kind === k}
                className={`px-3 py-1 text-xs rounded transition-colors cursor-pointer ${kind === k ? 'bg-tank-card text-tank-text' : 'text-tank-muted hover:text-tank-text'}`}
              >
                <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle" style={{ background: TEXT[k].color }} aria-hidden />
                {t(k === 'amp' ? 'models.tabAmps' : 'models.tabIrs')}
              </button>
            ))}
          </div>
          <button className={ACTION} onClick={() => void reloadAmps().then(reloadIrs)} disabled={!connected || reading || working}>
            {t('ir.reload')}
          </button>
        </div>
        {!connected && <p className="text-sm text-tank-muted">{t('models.disconnected')}</p>}
        {connected && slots.state === 'reading' && <p role="status" className="text-sm text-tank-muted">{t('ir.reading')}</p>}
        <SlotList
          key={kind}
          kind={kind}
          slots={slots}
          connected={connected}
          current={kind === 'amp' ? currentAmp : currentIr}
          presetLabel={presetLabel}
        />
      </div>
    </div>
  )
}

function SlotList({ kind, slots, connected, current, presetLabel }: {
  kind: SlotKind
  slots: ReturnType<typeof useModelSlots>
  connected: boolean
  current: number
  presetLabel: string
}) {
  const { t } = useTranslation()
  const names = usePresetStore((s) => (kind === 'ir' ? s.irNames : s.ampNames))
  const backupBusy = usePresetStore((s) => s.backupBusy)
  const locale = useSettingsStore((s) => s.locale)
  const when = (iso: string) => new Date(iso).toLocaleString(locale, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  const text = TEXT[kind]
  const disabled = !connected || slots.state !== 'ready' || backupBusy

  return (
    <section aria-labelledby={`models-${kind}`} className="flex flex-col gap-2">
      <div>
        <h2 id={`models-${kind}`} className="text-base font-semibold">{t(text.title)}</h2>
        <p className="mt-1 max-w-[46rem] text-xs leading-relaxed text-tank-muted">{t(text.hint)}</p>
        <p className="mt-1 max-w-[46rem] text-xs leading-relaxed text-tank-muted">
          <a href={TONE3000_SEARCH[kind]} target="_blank" rel="noreferrer" className="font-medium underline underline-offset-2 hover:brightness-125 focus-visible:outline focus-visible:outline-2" style={{ color: text.color }}>
            {t(text.search)}
          </a>{' '}
          {t(text.searchHint)}
        </p>
      </div>
      {connected && slots.state === 'failed' && <p role="alert" className="text-sm text-red-400">{t(text.readFailed)}</p>}
      <ol aria-label={t(text.title)} className="rounded-md border border-tank-border bg-tank-card divide-y divide-tank-border">
        {FACTORY[kind].map((slot) => {
          const stored = names[slot.id - 1] ?? null
          const inUse = slot.id === current
          const name = stored ?? slot.name
          const previous = slots.restoreInfo.previous[slot.id - 1]
          return (
            <li
              key={slot.id}
              className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5"
              style={inUse ? { boxShadow: `inset 3px 0 0 ${text.color}` } : undefined}
            >
              <span className="w-6 text-right font-display text-lg font-bold tabular-nums" style={{ color: text.color }}>
                {slot.id}
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm" title={name}>
                  {name}
                  {stored && kind === 'amp' && <span className="ml-2 text-[11px] text-tank-muted">NAM</span>}
                </div>
                {(stored || inUse) && (
                  <div className="flex flex-wrap gap-x-3 text-[11px] text-tank-muted">
                    {stored && <span>{t('ir.manualName', { name: slot.name })}</span>}
                    {inUse && <span style={{ color: text.color }}>{t('ir.inUse', { preset: presetLabel })}</span>}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {slots.busySlot === slot.id && <span role="status" className="text-xs text-tank-muted">{t('ir.working')}</span>}
                <button className={ACTION} disabled={disabled} onClick={() => slots.importFile(slot.id)}>{t(text.import)}</button>
                {kind === 'ir' && (
                  <button className={ACTION} disabled={disabled} onClick={() => slots.exportWav(slot.id, stored ?? slot.code)}>{t('ir.export')}</button>
                )}
                <ActionMenu
                  disabled={disabled}
                  title={t(text.restoreTitle)}
                  buttonClassName={ACTION}
                  items={[
                    previous
                      ? { label: t('ir.restorePrevious', { date: when(previous) }), onSelect: () => slots.restore(slot.id, 'previous') }
                      : { label: t('ir.restorePreviousNone'), onSelect: () => {}, disabled: true },
                    { label: t(slots.restoreInfo.factoryKnown ? 'ir.restoreFactory' : 'ir.restoreFactoryFirst'), onSelect: () => slots.restore(slot.id, 'factory') },
                    { label: t('ir.restoreFile'), onSelect: () => slots.restore(slot.id, 'file') },
                  ]}
                >
                  {t('ir.restore')} ▾
                </ActionMenu>
              </div>
            </li>
          )
        })}
      </ol>
      {slots.pending && (
        <ImportNameDialog
          kind={kind}
          slot={slots.pending.slot}
          fileName={slots.pending.fileName}
          name={slots.pending.name}
          nameMax={slots.pending.nameMax}
          replaces={slots.pending.currentName ?? FACTORY[kind][slots.pending.slot - 1].name}
          includesCab={slots.pending.includesCab}
          color={text.color}
          onConfirm={(name) => void slots.confirmImport(name)}
          onCancel={slots.cancelImport}
        />
      )}
    </section>
  )
}

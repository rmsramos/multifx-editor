import { Fragment, useEffect, useRef, useState } from 'react'
import type { Preset, PresetSlot } from '@shared/types/preset'
import { BANK_RANGE, PRESET_SLOTS } from '@shared/constants'
import { ampCode, dirtyKind, presetIndex } from '../presetMeta'
import { toHex } from './LedPicker'
import DirtyDot from './DirtyDot'
import { useTranslation } from '../i18n'
import { usePresetStore } from '../stores/preset-store'

interface SlotPickerDialogProps {
  mode: 'saveTo' | 'swap'
  presets: Preset[]
  currentBank: number
  currentSlot: PresetSlot
  dirtyIndices: Set<number>
  pedalDirtyIndices: Set<number>
  onConfirm: (bank: number, slot: PresetSlot) => void
  onClose: () => void
}

const BANKS = Array.from({ length: BANK_RANGE.max - BANK_RANGE.min + 1 }, (_, i) => BANK_RANGE.min + i)

/** Janela para escolher o preset de destino de "Salvar em" e "Trocar de lugar". */
export default function SlotPickerDialog({
  mode, presets, currentBank, currentSlot, dirtyIndices, pedalDirtyIndices, onConfirm, onClose,
}: SlotPickerDialogProps) {
  const { t } = useTranslation()
  const ampNames = usePresetStore((s) => s.ampNames)
  const [target, setTarget] = useState<{ bank: number; slot: PresetSlot } | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const origin = `${currentBank}${currentSlot}`
  const targetLabel = target ? `${target.bank}${target.slot}` : ''

  useEffect(() => {
    panelRef.current?.focus()
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const title = t(mode === 'saveTo' ? 'picker.saveToTitle' : 'picker.swapTitle')

  return (
    <div
      data-testid="slot-picker-backdrop"
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        className="w-[34rem] max-w-full rounded-xl border border-tank-border bg-tank-raised p-4 shadow-2xl outline-none"
      >
        <h2 className="font-display text-base font-bold">{title}</h2>
        <p className="mt-1 text-xs text-tank-muted">{t('picker.hint')}</p>

        <div className="mt-3 grid grid-cols-[16px_repeat(4,1fr)] items-center gap-1.5">
          <span />
          {PRESET_SLOTS.map((slot) => (
            <span key={slot} className="text-center text-[10px] font-semibold text-tank-muted">{slot}</span>
          ))}
          {BANKS.map((bank) => (
            <Fragment key={bank}>
              <span className="text-center text-[10px] font-semibold text-tank-muted">{bank}</span>
              {PRESET_SLOTS.map((slot) => {
                const index = presetIndex(bank, slot)
                const preset = presets[index]
                const isOrigin = bank === currentBank && slot === currentSlot
                const isTarget = target?.bank === bank && target.slot === slot
                const kind = dirtyKind(index, dirtyIndices, pedalDirtyIndices)
                const tag = kind ? ` (${t(kind === 'pedal' ? 'preset.pedalTag' : 'preset.modifiedTag')})` : ''
                return (
                  <button
                    key={slot}
                    aria-label={`Preset ${bank}${slot}${tag}`}
                    aria-pressed={isTarget}
                    disabled={isOrigin}
                    onClick={() => setTarget({ bank, slot })}
                    className={`relative flex min-w-0 items-center gap-1.5 rounded border px-2 py-1.5 text-[11px] transition-colors ${
                      isTarget
                        ? 'border-tank-warn bg-tank-warn/10 text-tank-text'
                        : 'border-tank-border bg-tank-card text-tank-muted hover:border-tank-muted hover:text-tank-text'
                    } ${isOrigin ? 'cursor-default opacity-40' : 'cursor-pointer'}`}
                  >
                    <span aria-hidden="true" className="h-2 w-2 flex-none rounded-full" style={{ backgroundColor: toHex(preset.color) }} />
                    <span className="font-semibold tabular-nums text-tank-text">{bank}{slot}</span>
                    <span className="truncate">{ampCode(preset.amp.type, ampNames)}</span>
                    {kind && <DirtyDot kind={kind} />}
                  </button>
                )
              })}
            </Fragment>
          ))}
        </div>

        <p className="mt-3 min-h-8 text-xs text-tank-text">
          {target && t(mode === 'saveTo' ? 'picker.saveToWarning' : 'picker.swapWarning', { origin, target: targetLabel })}
        </p>

        <div className="mt-3 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold rounded-md border border-tank-border bg-tank-card text-tank-text hover:border-tank-muted cursor-pointer"
          >
            {t('dialog.cancel')}
          </button>
          <button
            disabled={!target}
            onClick={() => target && onConfirm(target.bank, target.slot)}
            className="px-3 py-1.5 text-xs font-semibold rounded-md border bg-amber-500/15 border-amber-500/60 text-amber-300 hover:bg-amber-500/25 cursor-pointer disabled:cursor-default disabled:opacity-40"
          >
            {target
              ? t(mode === 'saveTo' ? 'picker.saveToConfirm' : 'picker.swapConfirm', { origin, target: targetLabel })
              : t(mode === 'saveTo' ? 'picker.saveToIdle' : 'picker.swapIdle')}
          </button>
        </div>
      </div>
    </div>
  )
}

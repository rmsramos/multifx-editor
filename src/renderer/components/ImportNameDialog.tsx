import { useEffect, useRef, useState } from 'react'
import { useTranslation } from '../i18n'

interface ImportNameDialogProps {
  kind: 'amp' | 'ir'
  slot: number
  fileName: string
  /** Nome sugerido e quantos caracteres o slot guarda. */
  name: string
  nameMax: number
  /** O que está no slot hoje (nome gravado ou o do manual). */
  replaces: string
  includesCab: boolean
  color: string
  onConfirm: (name: string) => void
  onCancel: () => void
}

/** Só o que o pedal guarda: ASCII imprimível, acentos viram a letra base. */
const toSlotText = (value: string) => value.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]/g, '')

/** Confirma a importação de um amp ou IR, com o nome que vai ficar gravado no slot. */
export default function ImportNameDialog({ kind, slot, fileName, name, nameMax, replaces, includesCab, color, onConfirm, onCancel }: ImportNameDialogProps) {
  const { t } = useTranslation()
  const [value, setValue] = useState(name)
  const inputRef = useRef<HTMLInputElement>(null)
  const clean = value.replace(/\s+/g, ' ').trim()

  useEffect(() => {
    inputRef.current?.select()
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onCancel])

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4" onPointerDown={(e) => { if (e.target === e.currentTarget) onCancel() }}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label={t(kind === 'amp' ? 'importDlg.ampTitle' : 'importDlg.irTitle', { slot })}
        className="w-[30rem] max-w-full rounded-xl border border-tank-border bg-tank-raised p-5 shadow-2xl"
        onSubmit={(e) => { e.preventDefault(); if (clean) onConfirm(clean) }}
      >
        <h2 className="font-display text-base font-bold">
          {t(kind === 'amp' ? 'importDlg.ampTitle' : 'importDlg.irTitle', { slot })}
        </h2>
        <p className="mt-1 truncate text-xs text-tank-muted" title={fileName}>{t('importDlg.file', { file: fileName })}</p>

        <label className="mt-4 flex flex-col gap-1.5">
          <span className="text-xs text-tank-muted">{t('importDlg.name')}</span>
          <div className="flex items-center gap-2">
            <input
              ref={inputRef}
              value={value}
              maxLength={nameMax}
              onChange={(e) => setValue(toSlotText(e.target.value).slice(0, nameMax))}
              spellCheck={false}
              className="min-w-0 flex-1 rounded-md border bg-tank-card px-3 py-2 font-display text-base font-bold text-tank-text outline-none"
              style={{ borderColor: color }}
            />
            <span className="w-12 text-right text-[11px] tabular-nums text-tank-muted" aria-hidden>{value.length}/{nameMax}</span>
          </div>
          <span className="text-[11px] leading-relaxed text-tank-muted">{t('importDlg.nameHint', { max: nameMax })}</span>
        </label>

        <div className="mt-4 space-y-2 text-xs leading-relaxed text-tank-text">
          <p>{t('importDlg.replaces', { name: replaces })}</p>
          <p className="text-tank-muted">{t(kind === 'amp' ? 'dialog.ampDetail' : 'dialog.irDetail')}</p>
          {includesCab && (
            <p className="rounded-md border px-3 py-2" style={{ borderColor: `${color}80`, background: `${color}14` }}>{t('dialog.ampIncludesCab')}</p>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="px-3 py-1.5 text-xs font-semibold rounded-md border border-tank-border bg-tank-card text-tank-text hover:border-tank-muted cursor-pointer">
            {t('dialog.cancel')}
          </button>
          <button
            type="submit"
            disabled={!clean}
            className="px-3 py-1.5 text-xs font-semibold rounded-md border bg-amber-500/15 border-amber-500/60 text-amber-300 hover:bg-amber-500/25 cursor-pointer disabled:opacity-40 disabled:cursor-default"
          >
            {t('importDlg.confirm')}
          </button>
        </div>
      </form>
    </div>
  )
}

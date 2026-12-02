import { useEffect, useRef } from 'react'
import { useTranslation } from '../i18n'

interface FactoryRestoreDialogProps {
  onChoose: () => void
  onClose: () => void
}

/** Caminho dos presets de fábrica na instalação do M-EFCS 3.10 para Windows (o app não inclui o arquivo). */
export const FACTORY_FILE_PATH = 'data/flutter_assets/lib/resources/bin/tankG/tankG_am3_preset.bin'

/** Explica de onde vem o arquivo de fábrica antes de abrir o seletor de arquivo. */
export default function FactoryRestoreDialog({ onChoose, onClose }: FactoryRestoreDialogProps) {
  const { t } = useTranslation()
  const panelRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    panelRef.current?.focus()
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('factory.title')}
        tabIndex={-1}
        className="w-[34rem] max-w-full rounded-xl border border-tank-border bg-tank-raised p-5 shadow-2xl outline-none"
      >
        <h2 className="font-display text-base font-bold">{t('factory.title')}</h2>
        <div className="mt-3 space-y-3 text-xs leading-relaxed text-tank-text">
          <p>{t('factory.notIncluded')}</p>
          <p>{t('factory.where')}</p>
          <code className="block break-all rounded-md border border-tank-border bg-tank-card px-3 py-2 text-[11px] text-tank-text">
            {FACTORY_FILE_PATH}
          </code>
          <p className="text-tank-muted">{t('factory.alternatives')}</p>
          <p className="text-tank-muted">{t('factory.safety')}</p>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold rounded-md border border-tank-border bg-tank-card text-tank-text hover:border-tank-muted cursor-pointer"
          >
            {t('dialog.cancel')}
          </button>
          <button
            onClick={onChoose}
            className="px-3 py-1.5 text-xs font-semibold rounded-md border bg-amber-500/15 border-amber-500/60 text-amber-300 hover:bg-amber-500/25 cursor-pointer"
          >
            {t('factory.choose')}
          </button>
        </div>
      </div>
    </div>
  )
}

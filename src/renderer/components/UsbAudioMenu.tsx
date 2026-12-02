import { useCallback, useEffect, useRef, useState } from 'react'
import Toggle from './Toggle'
import { BRAND_COLOR } from '../theme'
import { usePresetStore } from '../stores/preset-store'
import { useTranslation, tr } from '../i18n'

interface UsbAudioMenuProps {
  disabled: boolean
}

type Loopback = { phase: 'reading' } | { phase: 'failed' } | { phase: 'ready'; on: boolean; pending: boolean }

/**
 * Áudio USB do pedal: hoje, só o loopback (o que o computador toca no pedal volta na gravação USB).
 * Lê o pedal só ao abrir, para não somar tráfego na conexão.
 */
export default function UsbAudioMenu({ disabled }: UsbAudioMenuProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [state, setState] = useState<Loopback>({ phase: 'reading' })
  const rootRef = useRef<HTMLDivElement>(null)

  const read = useCallback(async () => {
    try {
      const on = await window.tankGApi.loopback.get()
      setState({ phase: 'ready', on, pending: false })
    } catch (error) {
      console.error('Falha ao ler o loopback:', error)
      setState({ phase: 'failed' })
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setState({ phase: 'reading' })
    void read()
    const onPointerDown = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false) }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, read])

  useEffect(() => { if (disabled) setOpen(false) }, [disabled])

  const toggle = async () => {
    if (state.phase !== 'ready' || state.pending) return
    const next = !state.on
    setState({ phase: 'ready', on: state.on, pending: true })
    try {
      await window.tankGApi.loopback.set(next)
      setState({ phase: 'ready', on: next, pending: false })
    } catch (error) {
      console.error('Falha ao mudar o loopback:', error)
      usePresetStore.getState().showToast(tr('toast.loopbackFailed'))
      await read()
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="px-2.5 py-1 text-xs font-medium rounded-md border border-tank-border text-tank-text hover:border-tank-muted cursor-pointer disabled:cursor-default disabled:opacity-40"
      >
        {t('usb.button')} ▾
      </button>
      {open && (
        <div role="dialog" aria-label={t('usb.button')} className="absolute right-0 top-full z-30 mt-1 w-80 rounded-lg border border-tank-border bg-tank-raised p-4 shadow-xl">
          {state.phase === 'reading' && <p className="text-xs text-tank-muted">{t('usb.reading')}</p>}
          {state.phase === 'failed' && <p className="text-xs text-red-400">{t('usb.readFailed')}</p>}
          {state.phase === 'ready' && (
            <>
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-tank-text">{t('usb.loopback')}</span>
                <Toggle enabled={state.on} color={BRAND_COLOR} pending={state.pending} label={t('usb.loopback')} onToggle={() => void toggle()} />
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-tank-muted">{t('usb.loopbackHint')}</p>
            </>
          )}
        </div>
      )}
    </div>
  )
}

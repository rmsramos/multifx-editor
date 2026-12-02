import { useEffect, useRef, useState } from 'react'

export interface ActionMenuItem {
  label: string
  onSelect: () => void
  disabled?: boolean
}

interface ActionMenuProps {
  /** Conteúdo visível do botão (ex.: "Backup ▾" ou só "▾"). */
  children: React.ReactNode
  ariaLabel?: string
  title?: string
  disabled: boolean
  items: ActionMenuItem[]
  buttonClassName: string
}

const itemClass =
  'block w-full px-3 py-2 text-left text-xs text-tank-text rounded-md hover:bg-tank-card focus-visible:bg-tank-card cursor-pointer disabled:cursor-default disabled:text-tank-muted disabled:hover:bg-transparent'

/** Botão com um menu suspenso de ações. Esc e clique fora fecham; escolher uma ação também. */
export default function ActionMenu({ children, ariaLabel, title, disabled, items, buttonClassName }: ActionMenuProps) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => { if (!rootRef.current?.contains(e.target as Node)) setOpen(false) }
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div ref={rootRef} className="relative">
      <button
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        disabled={disabled}
        title={title}
        onClick={() => setOpen((o) => !o)}
        className={buttonClassName}
      >
        {children}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-1 w-60 rounded-lg border border-tank-border bg-tank-raised p-1 shadow-xl">
          {items.map((item) => (
            <button key={item.label} role="menuitem" disabled={item.disabled} className={itemClass} onClick={() => { setOpen(false); item.onSelect() }}>
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

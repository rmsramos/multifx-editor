import type { ConnectionStatus } from '@shared/types/device'
import ConnectionBadge from './ConnectionBadge'
import LanguageSelector from './LanguageSelector'
import ViewModeSelector from './ViewModeSelector'
import UsbAudioMenu from './UsbAudioMenu'
import { BRAND_COLOR } from '../theme'
import { useTranslation } from '../i18n'

export type AppPage = 'presets' | 'models'

interface HeaderProps {
  connectionStatus: ConnectionStatus
  page: AppPage
  onPageChange: (page: AppPage) => void
  /** Troca de aba bloqueada (gravação em andamento, afinador na tela). */
  pageLocked?: boolean
}

const PAGES: { page: AppPage; labelKey: 'nav.presets' | 'nav.models' }[] = [
  { page: 'presets', labelKey: 'nav.presets' },
  { page: 'models', labelKey: 'nav.models' },
]

export default function Header({ connectionStatus, page, onPageChange, pageLocked = false }: HeaderProps) {
  const { t } = useTranslation()
  return (
    <div className="flex items-center justify-between bg-tank-card border-b border-tank-border px-4 h-11">
      <div className="flex items-center gap-5">
        <span className="font-display text-lg font-bold tracking-wide">
          Multi<span style={{ color: BRAND_COLOR }}>FX</span>
          <span className="ml-2 text-sm font-semibold text-tank-muted">Editor</span>
        </span>
        <nav className="flex items-center gap-1">
          {PAGES.map(({ page: p, labelKey }) => {
            const active = p === page
            return (
              <button
                key={p}
                aria-current={active ? 'page' : undefined}
                disabled={pageLocked && !active}
                onClick={() => onPageChange(p)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                  active ? 'text-tank-text cursor-default' : 'text-tank-muted hover:text-tank-text cursor-pointer disabled:opacity-40 disabled:cursor-default'
                }`}
                style={active ? { backgroundColor: '#1d1f26', boxShadow: `inset 0 -2px 0 ${BRAND_COLOR}` } : undefined}
              >
                {t(labelKey)}
              </button>
            )
          })}
        </nav>
      </div>
      <div className="flex items-center gap-2">
        <ConnectionBadge status={connectionStatus} />
        <UsbAudioMenu disabled={connectionStatus !== 'connected'} />
        <ViewModeSelector />
        <LanguageSelector />
      </div>
    </div>
  )
}

import ActionMenu from './ActionMenu'
import { useTranslation } from '../i18n'

interface SaveMenuProps {
  disabled: boolean
  onSaveTo: () => void
  onSwap: () => void
}

/** "▾" colado ao "Salvar no pedal": salvar em outro preset e trocar presets de lugar. */
export default function SaveMenu({ disabled, onSaveTo, onSwap }: SaveMenuProps) {
  const { t } = useTranslation()
  return (
    <ActionMenu
      ariaLabel={t('saveMenu.more')}
      title={t('saveMenu.more')}
      disabled={disabled}
      items={[
        { label: t('saveMenu.saveTo'), onSelect: onSaveTo },
        { label: t('saveMenu.swap'), onSelect: onSwap },
      ]}
      buttonClassName="h-full px-2 py-1.5 text-xs rounded-md border bg-tank-raised border-tank-border text-tank-muted hover:text-tank-text hover:border-tank-muted cursor-pointer disabled:cursor-default disabled:opacity-50 disabled:hover:text-tank-muted disabled:hover:border-tank-border"
    >
      ▾
    </ActionMenu>
  )
}

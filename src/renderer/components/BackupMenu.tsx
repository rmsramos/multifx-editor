import ActionMenu from './ActionMenu'
import { useTranslation } from '../i18n'

interface BackupMenuProps {
  disabled: boolean
  onExport: () => void
  onRestore: () => void
}

/** Menu "Backup" da faixa de presets: salvar e restaurar os 36 presets do pedal. */
export default function BackupMenu({ disabled, onExport, onRestore }: BackupMenuProps) {
  const { t } = useTranslation()
  return (
    <ActionMenu
      disabled={disabled}
      title={t('strip.backupTitle')}
      items={[
        { label: t('strip.backupSave'), onSelect: onExport },
        { label: t('strip.backupRestore'), onSelect: onRestore },
      ]}
      buttonClassName="px-2.5 py-1.5 text-xs rounded-md bg-tank-raised border border-tank-border text-tank-muted hover:text-tank-text hover:border-tank-muted cursor-pointer disabled:cursor-default disabled:opacity-50 disabled:hover:text-tank-muted disabled:hover:border-tank-border"
    >
      {t('strip.backup')} ▾
    </ActionMenu>
  )
}

import { IR_CAB_SLOTS } from '@shared/constants'
import { useTranslation } from '../../i18n'
import { usePresetStore } from '../../stores/preset-store'

interface IrCabControlsProps {
  value: number
  onChange: (value: number) => void
}

// irCab = byte 17, índice 0-8 (0 = off, 1-8 = slots de IR do manual).
export default function IrCabControls({ value, onChange }: IrCabControlsProps) {
  const { t } = useTranslation()
  const irNames = usePresetStore((s) => s.irNames)
  // Nome gravado no slot (IR importado) tem prioridade sobre o nome do manual.
  const label = (s: (typeof IR_CAB_SLOTS)[number]) => {
    if (s.id === 0) return s.name
    const stored = irNames[s.id - 1]
    return stored ? `${s.id} ${stored}` : `${s.name} (${s.size})`
  }
  const currentIr = IR_CAB_SLOTS.find((s) => s.id === value)

  return (
    <label className="flex flex-col gap-1.5 w-full max-w-[16rem] min-w-0">
      <span className="text-xs text-tank-muted">{t('ircab.slot')}</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        title={currentIr ? label(currentIr) : undefined}
        className="w-full truncate bg-tank-raised text-tank-text text-sm rounded px-3 py-2 border border-tank-border cursor-pointer"
      >
        {IR_CAB_SLOTS.map((s) => (
          <option key={s.id} value={s.id}>
            {label(s)}
          </option>
        ))}
      </select>
    </label>
  )
}

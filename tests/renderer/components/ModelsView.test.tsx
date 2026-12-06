import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import ModelsView from '@renderer/components/ModelsView'
import AmpControls from '@renderer/components/controls/AmpControls'
import IrCabControls from '@renderer/components/controls/IrCabControls'
import { useSettingsStore } from '@renderer/stores/settings-store'
import { usePresetStore } from '@renderer/stores/preset-store'

const ir = { list: vi.fn(), import: vi.fn(), importConfirm: vi.fn(), restore: vi.fn(), export: vi.fn(), restoreInfo: vi.fn() }
const amp = { list: vi.fn(), import: vi.fn(), importConfirm: vi.fn(), restore: vi.fn(), restoreInfo: vi.fn() }
const ready = (over = {}) => ({ status: 'ready', name: 'My Cab', nameMax: 14, currentName: null, fileName: 'my cab.wav', includesCab: false, ...over })
/** Abre a aba Modelos já em Gabinetes. */
const showIrs = async () => { fireEvent.click(screen.getByRole('button', { name: 'Cabinets' })); await screen.findByText('Mesa V30 57') }
const AMP_NAMES = [null, null, null, null, 'Peavey 5150 5', null, null, null, null]
const NAMES = [null, null, 'Mesa V30 57', null, null, null, null, null]
beforeEach(() => {
  vi.clearAllMocks()
  ;(window as any).tankGApi = { ir, amp }
  useSettingsStore.setState({ locale: 'en' })
  usePresetStore.setState({ toastMessage: null, irNames: [], ampNames: [], backupBusy: false })
  ir.list.mockResolvedValue(NAMES)
  amp.list.mockResolvedValue(AMP_NAMES)
  amp.restoreInfo.mockResolvedValue({ previous: Array(9).fill(null), factoryKnown: true })
  ir.restoreInfo.mockResolvedValue({ previous: [null, null, '2026-12-02T22:28:05.000Z', null, null, null, null, null], factoryKnown: false })
})
const irList = () => screen.getByRole('list', { name: 'Cabinets (IR) on the pedal' })
const ampList = () => screen.getByRole('list', { name: 'Amps on the pedal' })
const row = (n: number) => within(irList()).getAllByRole('listitem')[n - 1]
const ampRow = (n: number) => within(ampList()).getAllByRole('listitem')[n - 1]

describe('ModelsView: gabinetes', () => {
  it('lê os nomes ao abrir: nome gravado no slot, senão o do manual; marca o slot do preset atual', async () => {
    render(<ModelsView connected currentAmp={4} currentIr={3} presetLabel="8D" />)
    await screen.findByText('Peavey 5150 5')
    await showIrs()
    expect(ir.list).toHaveBeenCalledTimes(1)
    expect(within(irList()).getAllByRole('listitem')).toHaveLength(8)
    expect(within(row(3)).getByText('Factory original: 3MESA_412 · Mesa Boogie (4x12)')).toBeInTheDocument()
    expect(within(row(3)).getByText('used by 8D')).toBeInTheDocument()
    expect(within(row(1)).getByText('1AC-SeVin · AC-SE210 (2x10)')).toBeInTheDocument()
  })

  it('desconectado: não lê o pedal e desativa as ações', () => {
    render(<ModelsView connected={false} currentAmp={1} currentIr={0} presetLabel="1A" />)
    fireEvent.click(screen.getByRole('button', { name: 'Cabinets' }))
    expect(ir.list).not.toHaveBeenCalled()
    expect(screen.getByText(/Connect the pedal/)).toBeInTheDocument()
    expect(amp.list).not.toHaveBeenCalled()
    expect(within(row(1)).getByRole('button', { name: 'Import .wav…' })).toBeDisabled()
  })

  it('importar: pede o nome, grava, atualiza o nome e mostra onde ficou a cópia anterior', async () => {
    ir.import.mockResolvedValue(ready())
    ir.importConfirm.mockResolvedValue({ status: 'written', name: 'My Cab 2', autoBackup: '/b/ir5.bin' })
    render(<ModelsView connected currentAmp={1} currentIr={0} presetLabel="1A" />)
    await showIrs()
    fireEvent.click(within(row(5)).getByRole('button', { name: 'Import .wav…' }))
    const dlg = await screen.findByRole('dialog', { name: 'Import into IR 5' })
    expect(within(dlg).getByText('Replaces: 5VOX_AC30 · VOX AC30 (2x12)')).toBeInTheDocument()
    fireEvent.change(within(dlg).getByRole('textbox'), { target: { value: 'My Cáb 2' } })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Replace' }))
    await screen.findByText('My Cab 2')
    expect(ir.import).toHaveBeenCalledWith(5)
    expect(ir.importConfirm).toHaveBeenCalledWith(5, 'My Cab 2')
    expect(usePresetStore.getState().toastMessage).toBe('IR 5 replaced. Previous copy: /b/ir5.bin')
    expect(usePresetStore.getState().backupBusy).toBe(false)
  })

  it('arquivo recusado e falha de gravação viram avisos claros', async () => {
    ir.import.mockResolvedValue({ status: 'invalid', reason: 'x' })
    ir.restore.mockRejectedValue(new Error('cabo'))
    render(<ModelsView connected currentAmp={1} currentIr={0} presetLabel="1A" />)
    await showIrs()
    fireEvent.click(within(row(2)).getByRole('button', { name: 'Import .wav…' }))
    await waitFor(() => expect(usePresetStore.getState().toastMessage).toMatch(/can't be imported/))
    await waitFor(() => expect(within(row(2)).getByRole('button', { name: /Restore/ })).toBeEnabled())
    fireEvent.click(within(row(2)).getByRole('button', { name: /Restore/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Another copy/ }))
    await waitFor(() => expect(usePresetStore.getState().toastMessage).toMatch(/Could not write the IR/))
  })

  it('exportar usa o nome gravado ou o código do manual', async () => {
    ir.export.mockResolvedValue('/x/ir3.wav')
    render(<ModelsView connected currentAmp={1} currentIr={0} presetLabel="1A" />)
    await showIrs()
    fireEvent.click(within(row(3)).getByRole('button', { name: 'Export .wav' }))
    await waitFor(() => expect(ir.export).toHaveBeenCalledWith(3, 'Mesa V30 57'))
    fireEvent.click(within(row(1)).getByRole('button', { name: 'Export .wav' }))
    await waitFor(() => expect(ir.export).toHaveBeenCalledWith(1, '1AC-SeVin'))
  })
})

describe('IrCabControls com nomes gravados', () => {
  it('o seletor mostra o nome gravado no slot', () => {
    usePresetStore.setState({ irNames: NAMES })
    render(<IrCabControls value={3} onChange={() => {}} />)
    expect(screen.getByRole('option', { name: '3 Mesa V30 57' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '1AC-SeVin · AC-SE210 (2x10)' })).toBeInTheDocument()
  })
})

describe('IrView: menu Restaurar', () => {
  it('voltar ao anterior mostra a data da cópia e só fica ativo quando há cópia', async () => {
    ir.restore.mockResolvedValue({ status: 'written', name: null, autoBackup: '/b/x.desfeito.bin' })
    render(<ModelsView connected currentAmp={1} currentIr={0} presetLabel="1A" />)
    await showIrs()
    fireEvent.click(within(row(1)).getByRole('button', { name: /Restore/ }))
    expect(screen.getByRole('menuitem', { name: 'Back to previous (no copy yet)' })).toBeDisabled()
    expect(screen.getByRole('menuitem', { name: /Factory original… \(choose the file once\)/ })).toBeEnabled()
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(within(row(3)).getByRole('button', { name: /Restore/ }))
    const previous = await screen.findByRole('menuitem', { name: /^Back to previous \(\d\d\/\d\d/ })
    fireEvent.click(previous)
    await waitFor(() => expect(ir.restore).toHaveBeenCalledWith(3, 'previous'))
    await waitFor(() => expect(ir.restoreInfo).toHaveBeenCalledTimes(2)) // relê as cópias depois da troca
  })

  it('original de fábrica já conhecido: sem reticências; erros viram avisos claros', async () => {
    amp.list.mockResolvedValue(AMP_NAMES)
  amp.restoreInfo.mockResolvedValue({ previous: Array(9).fill(null), factoryKnown: true })
  ir.restoreInfo.mockResolvedValue({ previous: Array(8).fill(null), factoryKnown: true })
    ir.restore.mockResolvedValueOnce({ status: 'invalid', reason: 'x', code: 'factory' }).mockResolvedValueOnce({ status: 'invalid', reason: 'x', code: 'none' })
    render(<ModelsView connected currentAmp={1} currentIr={0} presetLabel="1A" />)
    await showIrs()
    fireEvent.click(within(row(4)).getByRole('button', { name: /Restore/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Factory original' }))
    await waitFor(() => expect(usePresetStore.getState().toastMessage).toMatch(/not tankG_am3_ampCab.bin/))
    expect(ir.restore).toHaveBeenCalledWith(4, 'factory')
  })
})

describe('ModelsView: amps', () => {
  it('lista os 9 amps: nome gravado (NAM) ou o do manual; marca o amp do preset; sem exportar', async () => {
    render(<ModelsView connected currentAmp={5} currentIr={0} presetLabel="1A" />)
    await screen.findByText('Peavey 5150 5')
    expect(within(ampList()).getAllByRole('listitem')).toHaveLength(9)
    expect(within(ampRow(5)).getByText('Factory original: 5VAVE_HTS · ODRIVE-TS (hi-gain)')).toBeInTheDocument()
    expect(within(ampRow(5)).getByText('used by 1A')).toBeInTheDocument()
    expect(within(ampRow(1)).getByText('1J120_CL · JC-120 Jazz Chorus')).toBeInTheDocument()
    expect(within(ampRow(1)).queryByRole('button', { name: /Export/ })).toBeNull()
  })

  it('atalho para o TONE3000: abre a busca já filtrada em amps A2 lite, e a de gabinetes na aba de IRs', async () => {
    render(<ModelsView connected currentAmp={1} currentIr={0} presetLabel="1A" />)
    await screen.findByText('Peavey 5150 5')
    const amps = screen.getByRole('link', { name: 'Find amps on TONE3000' })
    expect(amps).toHaveAttribute('href', 'https://www.tone3000.com/search?gears=amp_amp-cab&sizes=lite&architecture=2')
    expect(amps).toHaveAttribute('target', '_blank')
    await showIrs()
    expect(screen.getByRole('link', { name: 'Find IRs on TONE3000' })).toHaveAttribute('href', 'https://www.tone3000.com/search?gears=cab')
  })

  it('importar .nam: nome editável (13 caracteres), aviso da caixa, trava a tela enquanto grava', async () => {
    let finish!: (v: unknown) => void
    amp.import.mockResolvedValue(ready({ name: 'Peavey 5150_4', nameMax: 13, fileName: 'x.nam', includesCab: true }))
    amp.importConfirm.mockReturnValue(new Promise((r) => (finish = r)))
    render(<ModelsView connected currentAmp={1} currentIr={0} presetLabel="1A" />)
    await screen.findByText('Peavey 5150 5')
    fireEvent.click(within(ampRow(2)).getByRole('button', { name: 'Import .nam…' }))
    const dlg = await screen.findByRole('dialog', { name: 'Import into amp 2' })
    expect(within(dlg).getByText(/already includes the cabinet/)).toBeInTheDocument()
    const input = within(dlg).getByRole('textbox') as HTMLInputElement
    expect(input.value).toBe('Peavey 5150_4')
    fireEvent.change(input, { target: { value: 'Plexi 68 muito longo' } })
    expect(input.value).toBe('Plexi 68 muit')
    fireEvent.change(input, { target: { value: 'Plexi 68' } })
    fireEvent.click(within(dlg).getByRole('button', { name: 'Replace' }))
    await waitFor(() => expect(usePresetStore.getState().backupBusy).toBe(true))
    expect(amp.importConfirm).toHaveBeenCalledWith(2, 'Plexi 68')
    finish({ status: 'written', name: 'Plexi 68', autoBackup: '/b/amp2.bin' })
    await screen.findByText('Plexi 68')
    expect(amp.import).toHaveBeenCalledWith(2)
    expect(usePresetStore.getState().ampNames[1]).toBe('Plexi 68')
    expect(usePresetStore.getState().toastMessage).toBe('Amp 2 replaced. Previous copy: /b/amp2.bin')
    expect(usePresetStore.getState().backupBusy).toBe(false)
  })

  it('cancelar na janela do nome desiste sem gravar; nome vazio não confirma', async () => {
    amp.import.mockResolvedValue(ready({ name: 'X', nameMax: 13 }))
    amp.importConfirm.mockResolvedValue({ status: 'cancelled' })
    render(<ModelsView connected currentAmp={1} currentIr={0} presetLabel="1A" />)
    await screen.findByText('Peavey 5150 5')
    fireEvent.click(within(ampRow(4)).getByRole('button', { name: 'Import .nam…' }))
    const dlg = await screen.findByRole('dialog')
    fireEvent.change(within(dlg).getByRole('textbox'), { target: { value: '   ' } })
    expect(within(dlg).getByRole('button', { name: 'Replace' })).toBeDisabled()
    fireEvent.click(within(dlg).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(amp.importConfirm).toHaveBeenCalledWith(4, null)
  })

  it('a lista mostra um tipo por vez: Amps por padrão, Gabinetes no seletor', async () => {
    render(<ModelsView connected currentAmp={1} currentIr={0} presetLabel="1A" />)
    await screen.findByText('Peavey 5150 5')
    expect(screen.queryByRole('list', { name: 'Cabinets (IR) on the pedal' })).toBeNull()
    await showIrs()
    expect(screen.queryByRole('list', { name: 'Amps on the pedal' })).toBeNull()
  })

  it('modelo recusado e restaurar sem cópia anterior viram avisos', async () => {
    amp.import.mockResolvedValue({ status: 'invalid', reason: 'não é A2' })
    amp.restore.mockResolvedValue({ status: 'invalid', reason: 'x', code: 'none' })
    render(<ModelsView connected currentAmp={1} currentIr={0} presetLabel="1A" />)
    await screen.findByText('Peavey 5150 5')
    fireEvent.click(within(ampRow(3)).getByRole('button', { name: 'Import .nam…' }))
    await waitFor(() => expect(usePresetStore.getState().toastMessage).toMatch(/A2 version/))
    await waitFor(() => expect(within(ampRow(3)).getByRole('button', { name: /Restore/ })).toBeEnabled())
    fireEvent.click(within(ampRow(3)).getByRole('button', { name: /Restore/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Factory original' }))
    await waitFor(() => expect(amp.restore).toHaveBeenCalledWith(3, 'factory'))
  })
})

describe('AmpControls com nomes gravados', () => {
  it('o seletor mostra o nome do amp importado', () => {
    usePresetStore.setState({ ampNames: AMP_NAMES })
    render(<AmpControls settings={{ enabled: true, type: '5VAVE_HTS · ODRIVE-TS (hi-gain)', gain: 1, treble: 1, middle: 1, bass: 1, volume: 1 }} onChange={() => {}} />)
    expect(screen.getByRole('option', { name: '5 Peavey 5150 5 (NAM)' })).toBeInTheDocument()
    expect(screen.getByRole('option', { name: '4RAT_OD · Pro Co RAT' })).toBeInTheDocument()
  })
})

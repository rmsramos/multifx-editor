import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import IrView from '@renderer/components/IrView'
import IrCabControls from '@renderer/components/controls/IrCabControls'
import { useSettingsStore } from '@renderer/stores/settings-store'
import { usePresetStore } from '@renderer/stores/preset-store'

const ir = { list: vi.fn(), import: vi.fn(), restore: vi.fn(), export: vi.fn(), restoreInfo: vi.fn() }
const NAMES = [null, null, 'Mesa V30 57', null, null, null, null, null]
beforeEach(() => {
  vi.clearAllMocks()
  ;(window as any).tankGApi = { ir }
  useSettingsStore.setState({ locale: 'en' })
  usePresetStore.setState({ toastMessage: null, irNames: [], backupBusy: false })
  ir.list.mockResolvedValue(NAMES)
  ir.restoreInfo.mockResolvedValue({ previous: [null, null, '2026-12-02T22:28:05.000Z', null, null, null, null, null], factoryKnown: false })
})
const row = (n: number) => screen.getAllByRole('listitem')[n - 1]

describe('IrView', () => {
  it('lê os nomes ao abrir: nome gravado no slot, senão o do manual; marca o slot do preset atual', async () => {
    render(<IrView connected currentIr={3} presetLabel="8D" />)
    await screen.findByText('Mesa V30 57')
    expect(ir.list).toHaveBeenCalledTimes(1)
    expect(screen.getAllByRole('listitem')).toHaveLength(8)
    expect(within(row(3)).getByText('Factory original: 3MESA_412 · Mesa Boogie (4x12)')).toBeInTheDocument()
    expect(within(row(3)).getByText('used by 8D')).toBeInTheDocument()
    expect(within(row(1)).getByText('1AC-SeVin · AC-SE210 (2x10)')).toBeInTheDocument()
  })

  it('desconectado: não lê o pedal e desativa as ações', () => {
    render(<IrView connected={false} currentIr={0} presetLabel="1A" />)
    expect(ir.list).not.toHaveBeenCalled()
    expect(screen.getByText(/Connect the pedal/)).toBeInTheDocument()
    expect(within(row(1)).getByRole('button', { name: 'Import .wav…' })).toBeDisabled()
  })

  it('importar: grava, atualiza o nome e mostra onde ficou a cópia anterior', async () => {
    ir.import.mockResolvedValue({ status: 'written', name: 'My Cab', autoBackup: '/b/ir5.bin' })
    render(<IrView connected currentIr={0} presetLabel="1A" />)
    await screen.findByText('Mesa V30 57')
    fireEvent.click(within(row(5)).getByRole('button', { name: 'Import .wav…' }))
    await screen.findByText('My Cab')
    expect(ir.import).toHaveBeenCalledWith(5)
    expect(usePresetStore.getState().toastMessage).toBe('IR 5 replaced. Previous copy: /b/ir5.bin')
    expect(usePresetStore.getState().backupBusy).toBe(false)
  })

  it('arquivo recusado e falha de gravação viram avisos claros', async () => {
    ir.import.mockResolvedValue({ status: 'invalid', reason: 'x' })
    ir.restore.mockRejectedValue(new Error('cabo'))
    render(<IrView connected currentIr={0} presetLabel="1A" />)
    await screen.findByText('Mesa V30 57')
    fireEvent.click(within(row(2)).getByRole('button', { name: 'Import .wav…' }))
    await waitFor(() => expect(usePresetStore.getState().toastMessage).toMatch(/can't be imported/))
    fireEvent.click(within(row(2)).getByRole('button', { name: /Restore/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Another copy/ }))
    await waitFor(() => expect(usePresetStore.getState().toastMessage).toMatch(/Could not write the IR/))
  })

  it('exportar usa o nome gravado ou o código do manual', async () => {
    ir.export.mockResolvedValue('/x/ir3.wav')
    render(<IrView connected currentIr={0} presetLabel="1A" />)
    await screen.findByText('Mesa V30 57')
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
    render(<IrView connected currentIr={0} presetLabel="1A" />)
    await screen.findByText('Mesa V30 57')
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
    ir.restoreInfo.mockResolvedValue({ previous: Array(8).fill(null), factoryKnown: true })
    ir.restore.mockResolvedValueOnce({ status: 'invalid', reason: 'x', code: 'factory' }).mockResolvedValueOnce({ status: 'invalid', reason: 'x', code: 'none' })
    render(<IrView connected currentIr={0} presetLabel="1A" />)
    await screen.findByText('Mesa V30 57')
    fireEvent.click(within(row(4)).getByRole('button', { name: /Restore/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Factory original' }))
    await waitFor(() => expect(usePresetStore.getState().toastMessage).toMatch(/not tankG_am3_ampCab.bin/))
    expect(ir.restore).toHaveBeenCalledWith(4, 'factory')
  })
})

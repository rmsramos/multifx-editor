import { describe, it, expect } from 'vitest'
import { PresetService } from '@main/services/preset-service'
import { decodePreset, encodePreset } from '@main/protocol/preset-codec'

const raw = Uint8Array.from([1, 0, 1, 1, 40, 3, 70, 60, 50, 40, 100, 20, 30, 50, 60, 90, 25, 4, 255, 128, 0])
const preset = decodePreset(raw, 9, 'D')
const service = new PresetService({} as never)

describe('PresetService: arquivos de um preset', () => {
  it('exporta .tkg com os 21 bytes do preset e JSON legível', () => {
    expect(Uint8Array.from(service.exportPresetFile(preset, '/a/x.tkg') as Buffer)).toEqual(raw)
    expect(JSON.parse(service.exportPresetFile(preset, '/a/x.json') as string).amp.gain).toBe(70)
  })

  it('caminho sem extensão conhecida vira .tkg', () => {
    expect(service.presetFilePath('/a/meu-preset')).toBe('/a/meu-preset.tkg')
    expect(service.presetFilePath('/a/x.JSON')).toBe('/a/x.JSON')
    expect(service.presetFilePath('/a/x.tkg')).toBe('/a/x.tkg')
  })

  it('importa .tkg e JSON para o mesmo preset', () => {
    const fromTkg = service.importPresetFile('/a/x.tkg', Buffer.from(raw))
    const fromJson = service.importPresetFile('/a/x.json', Buffer.from(JSON.stringify(preset)))
    expect(encodePreset(fromTkg)).toEqual(raw)
    expect(encodePreset(fromJson)).toEqual(raw)
  })

  it('arquivo inválido gera erro', () => {
    expect(() => service.importPresetFile('/a/x.tkg', Buffer.alloc(20))).toThrow()
    expect(() => service.importPresetFile('/a/x.json', Buffer.from('{}'))).toThrow()
  })
})

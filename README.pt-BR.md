# MultiFX Editor

Editor desktop para Linux do pedal multi-efeitos M-VAVE Tank G. Não oficial.

[Read in English](README.md)

![MultiFX Editor no modo Painel, editando o preset 8D](docs/images/app-060-panel-pt-br.png)

![MultiFX Editor no modo Rig: a cadeia de sinal desenhada como pedaleira](docs/images/app-060-rig-pt-br.png)

![Afinador na tela mostrando a corda Mi grave afinada, com a nota, as luzes de afinação e as seis cordas](docs/images/app-060-tuner-pt-br.png)

![Aba Modelos com os 9 slots de amp do pedal, com Importar .nam e Restaurar em cada slot e um link para buscar amps no TONE3000](docs/images/app-060-models-pt-br.png)

> [!NOTE]
> Projeto independente, não é afiliado nem endossado pela M-VAVE. "M-VAVE" e "Tank G" são marcas dos seus titulares, citadas apenas para indicar compatibilidade. Os nomes de amplificadores e gabinetes identificam os equipamentos que inspiram os modelos do pedal e pertencem aos seus titulares.

> [!WARNING]
> Este app grava na memória do pedal por um protocolo não documentado pelo fabricante. Uso por sua conta e risco. Faça backup dos presets com o app oficial antes de usar. Não há garantia, e o uso pode anular a garantia do fabricante.

## Recursos

- 36 presets em 9 bancos (slots A/B/C/D), lidos do pedal e gravados nele
- Edição dos módulos AMP, MOD, Delay, Reverb, IR Cab e Noise Gate
- Dois modos de visualização: Painel (um card por módulo) e Rig (a cadeia de sinal desenhada como pedaleira)
- Seletor de cor do LED
- Backup e restauração dos 36 presets em arquivos `.atkg`, o mesmo formato do app oficial (antes de restaurar, o app guarda uma cópia dos presets atuais). Os presets de fábrica podem ser restaurados com o arquivo da instalação do app oficial para Windows (não incluído), e o `backup.json` do M-UPGRADE também é aceito
- Importação de amps a partir de modelos NAM A2 (no formato lite do pedal) e importação e exportação de IRs de gabinete em `.wav`, com nome editável, cópia de cada slot antes de gravar e restauração do modelo anterior ou de fábrica
- Importação e exportação de um preset em `.tkg` (formato do app oficial) ou JSON
- Salvar um preset em outro slot ou trocar dois presets de lugar
- Afinador na tela, com nota e luzes de afinação, pelo áudio USB do pedal (liga o bypass enquanto estiver aberto, sem silenciar o som)
- Afinador do pedal e bypass controlados pelo app
- Chave para tirar o som do computador da gravação USB do pedal (Áudio USB ▾)
- Sincronização nos dois sentidos com o pedal
- Interface em inglês e português do Brasil

Também há uma ferramenta de linha de comando para diagnóstico: `scripts/multifx-cli.mjs`.

## Requisitos

- Linux
- `alsa-utils` (fornece o `amidi`)
- Seu usuário no grupo `audio`, ou rode `sudo bash scripts/setup-udev.sh` para instalar as regras udev
- O pedal conectado por USB

## Instalação

Baixe o AppImage na [página de releases](https://github.com/rmsramos/multifx-editor/releases) e execute:

```bash
chmod +x MultiFX-Editor-*.AppImage
./MultiFX-Editor-*.AppImage
```

Para o ícone do app aparecer no lançador e na dock, integre o AppImage ao sistema com uma ferramenta como Gear Lever ou AppImageLauncher (elas criam a entrada de desktop por você).

## Compilar a partir do código

```bash
npm install
npm run dev          # desenvolvimento (Electron + Vite)
npm run build:linux  # AppImage em release/
npm test             # suíte de testes
```

## Documentação do protocolo

- [Protocolo USB SysEx](docs/protocol/usb-sysex.md)
- [USB SysEx: escrita em bloco usada pelo M-EFCS 3.10](docs/protocol/usb-sysex-mefcs-310.md)
- [Atualização de firmware (OTA)](docs/protocol/ota-firmware.md)

O protocolo foi obtido por observação do tráfego MIDI entre o app oficial e o pedal, para fins de interoperabilidade. Entendemos que esse tipo de análise é permitido pela Lei 9.609/98 art. 6º IV, pela Diretiva 2009/24/CE art. 6º e pelo DMCA §1201(f) dos EUA. Nenhum conteúdo do app oficial, do firmware ou do manual é reproduzido neste repositório. Isto não é aconselhamento jurídico.

## Contribuindo

Issues e pull requests são bem-vindos. As mudanças devem vir com testes, e `npm test` deve passar.

## Licença

[GPL-3.0-only](LICENSE)

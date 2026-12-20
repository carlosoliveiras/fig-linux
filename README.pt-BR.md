# <img src="resources/icons/128x128.png" width="32"> fig-linux

[English](README.md) | **Português (Brasil)**

fig-linux é um app desktop não oficial do [Figma](https://figma.com) para Linux, baseado em [Electron](https://www.electronjs.org).

Não é afiliado, endossado ou patrocinado pela Figma, Inc. "Figma" é marca registrada da Figma, Inc.

<p align="center">
	<img src="images/banner.png">
</p>

## Instalação

Baixe o pacote da sua distro na
[última release](https://github.com/carlosoliveiras/fig-linux/releases/latest)
(versão atual: **0.13.0**).

| Distro | Arquivo |
|---|---|
| Debian / Ubuntu | `fig-linux_<versão>_linux_amd64.deb` |
| Fedora / openSUSE | `fig-linux_<versão>_linux_x86_64.rpm` |
| Arch / Manjaro | `fig-linux_<versão>_linux_x64.pacman` |
| Qualquer distro | `fig-linux_<versão>_linux_x86_64.AppImage` ou `fig-linux_<versão>_linux_x64.zip` |

### Distros baseadas em Debian

```bash
sudo apt install ./fig-linux_*_linux_amd64.deb
```

### Distros baseadas em RPM

```bash
sudo dnf install ./fig-linux_*_linux_x86_64.rpm
```

### Distros baseadas em Arch

```bash
sudo pacman -U fig-linux_*_linux_x64.pacman
```

### AppImage

```bash
chmod +x fig-linux_*.AppImage
sudo ./fig-linux_*.AppImage -i
```
Isso instala o fig-linux no sistema; depois é só abrir pelo terminal ou pela lista de apps.
Rode `./fig-linux_*.AppImage -h` para ver mais opções.

### Vindo do figma-linux

Na primeira execução, o fig-linux copia configurações, sessão e temas de
`~/.config/figma-linux` para `~/.config/fig-linux`. O diretório antigo fica intacto,
então dá para apagá-lo quando tudo estiver funcionando.

## Compilando a partir do código-fonte

1. Clone o repositório:
```bash
git clone https://github.com/carlosoliveiras/fig-linux
cd fig-linux
```
2. Instale as dependências:
```bash
npm i
```

Depois:

- `npm run dev` roda o app em modo de desenvolvimento
- `npm run build` gera o build de produção
- `npm run start` gera o build e roda o app
- `npm run builder` empacota o app. Os alvos ficam em `./config/builder.json`; remova os que não precisar ou cujas dependências não tiver.
- `npm run pack` apaga pacotes antigos do diretório de instaladores, gera o build e empacota. O alvo AppImage precisa do [AppImageTool](https://appimage.github.io/appimagetool/).
- `npm test` roda os testes unitários ([Vitest](https://vitest.dev)).

As dependências incluem o binário do Electron. Se o `npm i` rodou com `--ignore-scripts`, rode `node node_modules/electron/install.js` para baixá-lo.

Se o fig-linux já está instalado e aberto, um build de desenvolvimento fecha na hora por causa do lock de instância única. Inicie com outra pasta de dados: `npx electron dist --user-data-dir=/tmp/fig-dev`. Sem um `chrome-sandbox` com setuid, acrescente `--no-sandbox`.

Exemplo de **.env** para desenvolvimento local:
```
NODE_ENV=dev
DEV_PANEL_PORT=3330
DEV_SETTINGS_PORT=3331
```

## Integração com IA (MCP)

O fig-linux sobe um servidor local de [Model Context Protocol](https://modelcontextprotocol.io) em
`127.0.0.1:3845`, para que Claude Code, Cursor e outros clientes leiam e editem o arquivo aberto.
Não precisa de plugin: o servidor usa a Plugin API do Figma dentro da aba.

```bash
claude mcp add --transport http fig-linux http://127.0.0.1:3845/mcp
```

- A leitura vem ligada (`get_metadata`, `get_design_context`, `get_screenshot`, `get_variable_defs`, ...).
- A escrita (`use_figma`, `connect_frames`, `disconnect_frames`, ...) vem desligada. Ligue em
  **Configurações → Integrations → Allow editing the open file** e feche as Configurações; vale sem reiniciar.
  Com ela ligada, qualquer programa da sua máquina pode editar o arquivo aberto; considere exigir um token.
- Protótipo: `get_prototype_flows` lista as conexões entre telas; `connect_frames` e
  `disconnect_frames` as alteram.
- A mesma aba liga ou desliga o servidor, muda a porta, exige um token de acesso (toda requisição passa a levar
  `Authorization: Bearer <token>`), mostra o status do servidor e a lista de ferramentas, e copia o comando `claude mcp add`.
  As opções ficam em `"mcp"` no `~/.config/fig-linux/settings.json`.

A Plugin API só existe em arquivos que você pode **editar**. Ler o histórico de versões precisa de um
Node mais novo que o do Electron 30, então `get_version_tree` e `get_version_diff` ainda não funcionam.

## Novidades da 0.13.0

- **Servidor MCP** embutido, com ferramentas de leitura, escrita e Figma AI, e ferramentas de **protótipo** para ligar telas.
- Aba **Integrations** nas Configurações para controlar o servidor MCP.
- **Abertura mais rápida e menos memória:** as abas restauradas só carregam quando você as abre (**Configurações → General → Load restored tabs only when opened**), o `settings.json` é gravado de forma atômica e agrupada, e os temas são aplicados mais rápido em cada aba.
- Correções: o tema branco quebrava numa instalação nova (os temas agora são aplicados antes do download), fechar a última janela não salvava as abas abertas, e um erro na navegação das abas de arquivo.

## Créditos

O fig-linux é baseado no [figma-linux](https://github.com/Figma-Linux/figma-linux),
de Chugunov Roman e colaboradores.

## Licença

GPL-2.0, veja [LICENSE](LICENSE).

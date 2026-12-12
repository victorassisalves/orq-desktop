# orq desktop

App desktop do orq (Tauri 2), **só leitura**. Todas as telas vêm de três documentos:

- `orq status <fila> --json` (orq-status v1): **Quadro**, **Roadmap**, **Projetos**
- `orq pending <fila> --json` (orq-pending v1): **Precisa de você**
- `orq report <projeto> --json` (orq-report v1), um por projeto da fila: **Uso e custo**, **Agentes e modelos**; e, junto com o status, **Vagas, PR e CI** e **Gargalos**

Gestor (PM), Saúde e Ajustes ainda não têm dado no back e ficam desabilitados na navegação.

O backend Rust roda só esses três subcomandos do binário `orq`, sem shell, uma chamada por vez, com prazo (20 s para status e pending, 90 s para o report) e teto de 32 MiB na saída. No prazo, o app para o orq e tudo o que ele abriu (o grupo de processos inteiro). Uma recusa do orq (exit 1, as linhas `orq refused:` / `Why:` / `Next:`) aparece na tela. O app não roda `orq run`, `orq queue`, `orq answer` nem `shipcraft`: os controles desses comandos aparecem desabilitados com o selo "ainda sem back".

**Respostas (`orq answer retry|hold`):** os botões aparecem desabilitados, sem clique, até o item 082 do orq trazer `orq answer --json` e o documento de erro. Quando chegar, entra um comando `orq_answer` novo no backend, com a própria permissão, e as regras de qual ação aceita qual resposta já estão em `canAnswer` (`src/js/contract.js`), iguais às do orq.

Como as peças se encaixam: [ARCHITECTURE.md](ARCHITECTURE.md).

## Pré-requisitos

- Rust 1.99 ou mais novo (`rust-version` no `Cargo.toml`) e Node 24 (`.nvmrc`, `engines`).
- O binário `orq` (0.39.0 ou mais novo). No repositório do orq: `cargo install --path crates/orq-cli --locked`.
- **macOS:** Xcode Command Line Tools.
- **Linux (Debian/Ubuntu):** as bibliotecas do WebView do Tauri 2:

```bash
sudo apt-get install -y libwebkit2gtk-4.1-dev build-essential curl wget file libxdo-dev libssl-dev libayatana-appindicator3-dev librsvg2-dev
```

  Em outras distribuições, os pacotes equivalentes (Fedora: `webkit2gtk4.1-devel openssl-devel libappindicator-gtk3-devel librsvg2-devel`; Arch: `webkit2gtk-4.1 base-devel openssl libappindicator-gtk3 librsvg`).
- **Windows:** WebView2 (já vem no Windows 11) e as Build Tools do Visual Studio com C++.

## Plataformas

Segue o ADR-011 do orq: macOS e Linux por inteiro; Windows por etapas. Tudo o que depende do sistema fica em `src-tauri/src/platform.rs` (`cfg(unix)` / `cfg(windows)`): grupo de processos e como pará-lo, PATH (`split_paths`/`join_paths`), `orq.exe`, e o lançador.

No Windows, enquanto o orq não roda nativo, o app pode chamá-lo pelo WSL: `"wsl": true` no `config.json` faz o app rodar `wsl.exe -e env PATH=<PATH do Linux> <orq> …` (o `env` do Linux, nenhum shell). Sob WSL:

- caminhos de fila e de projeto são caminhos do Linux, a partir de `/`; `~` é recusado com uma mensagem que diz o caminho a dar, porque a pasta pessoal do Windows não é a do Linux e nenhum shell a expande;
- não há fila padrão: ponha `queue` no `config.json` ou digite o caminho no topo;
- `orq` no `config.json` é o caminho do orq dentro do Linux (ou só `orq`);
- o PATH do orq é o de `path_extra` (só pastas a partir de `/`) seguido das pastas usuais do Linux; ponha em `path_extra` as pastas da sua home do Linux (`/home/<você>/.cargo/bin` etc.);
- **limite:** no prazo, o app para a árvore do `wsl.exe` no Windows; processos que o orq abriu dentro da distribuição podem seguir até terminarem sozinhos.

O `npm run check:windows` confere que o lado Rust compila para Windows (MSVC) a partir do macOS ou do Linux; ele falha se o alvo `x86_64-pc-windows-msvc` não estiver instalado (dentro do `npm run check`, só avisa e pula).

## Configuração

Um `.app` aberto pelo Finder não herda o PATH do terminal. O app procura o `orq` nesta ordem: chave `orq` do `config.json`, a variável `ORQ_BIN`, e então o PATH que ele monta (`path_extra`, PATH herdado, `/etc/paths`, `~/.cargo/bin`, `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`). O orq roda git, gh e shipcraft, então ponha em `path_extra` a pasta de cada um que não esteja nesses lugares.

`~/Library/Application Support/dev.drakentide.orq-desktop/config.json` (toda chave é opcional):

```json
{
  "orq": "~/.cargo/bin/orq",
  "queue": "~/queues/queue.toml",
  "path_extra": ["~/.local/shipcraft-2/bin"],
  "wsl": false
}
```

A fila padrão é `~/queues/queue.toml`. Dá para trocar no campo "Fila" do topo (o app lembra a última).

**Idioma:** português ou inglês, no seletor do topo (o app lembra a escolha; sem escolha, segue o idioma do sistema). Todo texto da interface vem de `src/js/catalog.js`; datas, números e dinheiro passam pelo `Intl` do idioma escolhido.

**Log:** cada chamada ao orq (com o motivo de uma falha, nunca o documento), cada problema de partida e cada erro do front (uma tela que falhou, um erro não tratado) vão para `orq-desktop.log`, na pasta de log do app: `~/Library/Logs/dev.drakentide.orq-desktop/` no macOS, `~/.local/share/dev.drakentide.orq-desktop/logs/` no Linux, `%LOCALAPPDATA%\dev.drakentide.orq-desktop\logs\` no Windows. O que vai ao log tem caracteres de controle escapados e tamanho limitado. Passando de 1 MiB, o arquivo vira `.log.1`.

## Rodar em dev

```bash
npm install
```

```bash
npm run dev
```

## Gerar o app

```bash
npm run build:app
```

Gera o pacote do sistema em que roda (`scripts/build.cjs`): `orq.app` no macOS, `.deb` e AppImage no Linux, instalador NSIS no Windows, todos em `src-tauri/target/release/bundle/`. No fim, `scripts/check-bundle.cjs` confere que o binário embute o front atual de `src/` (o hash que o `build.rs` grava; a barra lateral mostra os 7 primeiros dígitos). Se um `orq.app` já estiver aberto, feche-o antes de abrir o novo: o `open` só traz a instância antiga para a frente. Ele não é assinado: na primeira vez, abra com o botão direito → Abrir.

## Conferir tudo

```bash
npm run check
```

Roda, em ordem: os testes do front (`node --test`), ESLint, Prettier, `tsc` estrito sobre o JS com `@ts-check`, `cargo fmt --check`, clippy sem aviso, `cargo test` e a checagem para Windows. O workflow `.github/workflows/ci.yml` roda o mesmo em Linux, macOS e Windows e gera o pacote de cada um; ele só vale quando o repositório tiver um remoto (ainda não tem). Cada um também roda sozinho (`npm test`, `npm run lint`, `npm run format`, `npm run typecheck`, `npm run rust:test`, …).

O que os testes cobrem:

- `tests/contract.test.js`: envelope e tipos dos três documentos, campo a campo (todo campo que uma tela lê está em `SHAPES`, em `src/js/contract.js`; um tipo errado é documento fora do contrato, nunca tela vazia), ações e respostas, colunas, mapas sem protótipo.
- `tests/screens.test.js`: as oito telas sobre as fixtures reais nos dois idiomas; chaves desconhecidas não mudam nada; "lendo" em vez de zero; dois projetos; escape do texto do orq; a recusa em três linhas.
- `tests/i18n.test.js`: os dois catálogos com as mesmas chaves e os mesmos `{marcadores}`; nenhuma chave faltando em nenhuma tela; rótulos para os códigos do orq; plural (`Intl.PluralRules`) e números formatados; data nos horários de outro dia; e o lint `orq/no-prose`, com os casos que ele tem de recusar.
- `tests/fuzz.test.js`: 600 documentos com campos trocados por valores hostis ou estranhos; ou o documento é recusado pelo contrato, ou todas as telas desenham sem erro e sem deixar marcação passar.
- `tests/scheduler.test.js`: o agendador com relógio falso e respostas adiadas (prioridade, geração por fila, report publicado um a um, prontidão por projeto e por escopo, fila sem projeto, cache, `busy`).
- `tests/app-shell.test.js`: o `app.js` de verdade num DOM real (happy-dom): a fila aberta no campo, as oito telas, report parcial, status recusado, rascunho da fila, troca de idioma, tela que falha e vai ao log, aviso de erro que some, e o que um redesenho preserva (foco, seção fechada, rolagem, regiões que não mudaram).
- `tests/hash.test.js` e `src-tauri/src/lib.rs`: Node e Rust calculam o mesmo hash do front; arquivos ocultos (`.DS_Store`) não contam.
- `src-tauri/src/*.rs`: lista fechada de subcomandos, argv sem shell, recusa em três linhas, prazo que para o orq e os netos, um processo que segura o pipe depois que o orq sai, teto de saída, `ORQ_SESSION` fora do ambiente do filho, report só de projeto da fila (caminhos equivalentes aceitos), uma chamada por vez, PATH do filho, WSL (com uma home do Windows), log escapado e com rotação.

## Fixtures

Em `fixtures/`, geradas com o orq 0.39.0 (main 7819bad) em 2026-12-11, só com comandos de leitura. A pasta pessoal foi trocada por `/Users/me`.

- `status-real.json`, `pending-real-empty.json`, `report-real.json`: a fila real (`~/queues/queue.toml`) e o journal real do orq.
- `loja-status.json`, `loja-pending.json`: uma fila descartável com um item recusado e um parado depois do PR, para o pending não ficar vazio. Caminhos trocados por `/fixture`.
- `refusal-status.stderr.txt`, `refusal-report.stderr.txt`: recusas reais.

Para gerar de novo: rode os mesmos comandos com `--json` e substitua os arquivos; os testes dizem o que mudou.

## Fluxo de trabalho do repositório

Sem Shipcraft por ora: testes normais (`npm run check`), commits locais no `main`. Escolha do Victor em 2026-12-11. O porquê: o app ainda é protótipo, só lê três documentos e não tem CI nem remoto; o TDD com lock, com RED e GREEN em sessões separadas, dobraria o custo de cada tela sem proteger um contrato que já é coberto pelos testes de fixture. Dá para adotar Shipcraft quando o app ganhar remoto e CI, ou quando começar a mandar comandos (`orq answer`).

## Antes de um remoto

O histórico do git ainda tem a pasta pessoal do Victor nas fixtures dos primeiros commits (já trocada por `/Users/me` no código atual). Antes de criar qualquer remoto, reescreva o histórico para tirá-la (por exemplo com `git filter-repo`), com o ok do Victor.

## Licença

Sem licença de uso por enquanto (`UNLICENSED`): o código é do Victor e a escolha da licença está pendente com ele.

## Contrato com o back

Os documentos v1 só ganham chaves, nunca mudam nem perdem. O app ignora chaves desconhecidas, mostra um código desconhecido como o próprio código e recusa um documento com `schema` errado, `version` diferente de 1 ou campo de tipo errado.

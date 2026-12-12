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

- Rust 1.99 ou mais novo (`rust-version` no `Cargo.toml`) e Node 24 (`.nvmrc`, `engines`); Xcode Command Line Tools no macOS.
- O binário `orq` (0.39.0 ou mais novo). No repositório do orq: `cargo install --path crates/orq-cli --locked`.

## Plataformas

Segue o ADR-011 do orq: macOS e Linux por inteiro; Windows por etapas. Tudo o que depende do sistema fica em `src-tauri/src/platform.rs` (`cfg(unix)` / `cfg(windows)`): grupo de processos e como pará-lo, PATH (`split_paths`/`join_paths`), `orq.exe`, e o lançador.

No Windows, enquanto o orq não roda nativo, o app pode chamá-lo pelo WSL: `"wsl": true` no `config.json` faz o app rodar `wsl.exe -e orq …`, e os caminhos de fila e de projeto passam a ser caminhos do Linux (começam com `/`). O `npm run check:windows` confere que o lado Rust compila para Windows (MSVC) a partir do macOS.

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

**Log:** cada chamada ao orq e cada problema de partida vão para `~/Library/Logs/dev.drakentide.orq-desktop/orq-desktop.log` (no Linux, a pasta de log do app). Passando de 1 MiB, o arquivo vira `.log.1`.

## Rodar em dev

```bash
npm install
```

```bash
npm run dev
```

## Gerar o .app

```bash
npm run build:app
```

O app sai em `src-tauri/target/release/bundle/macos/orq.app`. No fim, `scripts/check-bundle.cjs` confere que o binário embute o front atual de `src/` (o hash que o `build.rs` grava; a barra lateral mostra os 7 primeiros dígitos). Em outro sistema, a mesma conferência roda sobre o binário de release (`orq-desktop`, ou `orq-desktop.exe` no Windows). Se um `orq.app` já estiver aberto, feche-o antes de abrir o novo: o `open` só traz a instância antiga para a frente. Ele não é assinado: na primeira vez, abra com o botão direito → Abrir.

## Conferir tudo

```bash
npm run check
```

Roda, em ordem: os testes do front (`node --test`), ESLint, Prettier, `tsc` sobre o JS com `@ts-check`, `cargo fmt --check`, clippy sem aviso, `cargo test` e a checagem para Windows. Cada um também roda sozinho (`npm test`, `npm run lint`, `npm run format`, `npm run typecheck`, `npm run rust:test`, …).

O que os testes cobrem:

- `tests/contract.test.js`: envelope e tipos dos três documentos (um campo de tipo errado é documento fora do contrato, nunca tela vazia), ações e respostas, colunas, mapas sem protótipo.
- `tests/screens.test.js`: as oito telas sobre as fixtures reais nos dois idiomas; chaves desconhecidas não mudam nada; "lendo" em vez de zero; dois projetos; escape do texto do orq; a recusa em três linhas.
- `tests/i18n.test.js`: os dois catálogos com as mesmas chaves e os mesmos `{marcadores}`; toda chave usada existe; rótulos para todos os códigos conhecidos; `Intl`; e nenhum template com texto próprio (o lint `orq/no-prose` do `eslint.config.js` lê todo template `html`, inclusive os ramos que os dados não exercitam).
- `tests/fuzz.test.js`: 600 documentos com campos trocados por valores hostis ou estranhos; ou o documento é recusado pelo contrato, ou todas as telas desenham sem erro e sem deixar marcação passar.
- `tests/scheduler.test.js`: o agendador com relógio falso e respostas adiadas (prioridade, geração por fila, report publicado um a um, cache, `busy`).
- `tests/app-shell.test.js`: o `app.js` de verdade num DOM de mentira: as oito telas, status recusado, digitação preservada, troca de idioma, tela que falha, nenhuma escrita de DOM quando nada mudou.
- `tests/hash.test.js` e `src-tauri/src/lib.rs`: Node e Rust calculam o mesmo hash do front; arquivos ocultos (`.DS_Store`) não contam.
- `src-tauri/src/*.rs`: lista fechada de subcomandos, argv sem shell, recusa em três linhas, prazo que para o orq e os netos, teto de saída, `ORQ_SESSION` fora do ambiente do filho, report só de projeto da fila (caminhos equivalentes aceitos), uma chamada por vez, PATH do filho, log com rotação.

## Fixtures

Em `fixtures/`, geradas com o orq 0.39.0 (main 7819bad) em 2026-12-11, só com comandos de leitura. A pasta pessoal foi trocada por `/Users/me`.

- `status-real.json`, `pending-real-empty.json`, `report-real.json`: a fila real (`~/queues/queue.toml`) e o journal real do orq.
- `loja-status.json`, `loja-pending.json`: uma fila descartável com um item recusado e um parado depois do PR, para o pending não ficar vazio. Caminhos trocados por `/fixture`.
- `refusal-status.stderr.txt`, `refusal-report.stderr.txt`: recusas reais.

Para gerar de novo: rode os mesmos comandos com `--json` e substitua os arquivos; os testes dizem o que mudou.

## Fluxo de trabalho do repositório

Sem Shipcraft por ora: testes normais (`npm run check`), commits locais no `main`. Escolha do Victor em 2026-12-11. O porquê: o app ainda é protótipo, só lê três documentos e não tem CI nem remoto; o TDD com lock, com RED e GREEN em sessões separadas, dobraria o custo de cada tela sem proteger um contrato que já é coberto pelos testes de fixture. Dá para adotar Shipcraft quando o app ganhar remoto e CI, ou quando começar a mandar comandos (`orq answer`).

## Licença

Sem licença de uso por enquanto (`UNLICENSED`): o código é do Victor e a escolha da licença está pendente com ele.

## Contrato com o back

Os documentos v1 só ganham chaves, nunca mudam nem perdem. O app ignora chaves desconhecidas, mostra um código desconhecido como o próprio código e recusa um documento com `schema` errado, `version` diferente de 1 ou campo de tipo errado.

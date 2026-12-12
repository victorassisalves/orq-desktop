# orq desktop

App desktop do orq (Tauri 2), **só leitura**. Todas as telas vêm de três documentos:

- `orq status <fila> --json` (orq-status v1): **Quadro**, **Roadmap**, **Projetos**
- `orq pending <fila> --json` (orq-pending v1): **Precisa de você**
- `orq report <projeto> --json` (orq-report v1), um por projeto da fila: **Uso e custo**; e, junto com o status, **Vagas, PR e CI** e **Gargalos**

**Agentes e modelos** lê o agente, o modelo e o effort de cada tentativa no `orq report`. Gestor (PM), Diagnóstico e Configurações ainda não têm dado no back e ficam desabilitados na navegação.

As respostas (`orq answer retry|hold`) estão prontas no front, atrás da chave `CAPS.answer` em `src/js/app.js`, desligada. Ela liga quando o orq trouxer `orq answer --json` e o documento de erro (item 082) e o backend ganhar o comando `orq_answer`. As regras de qual ação aceita qual resposta seguem o orq (`C.canAnswer`).

O backend Rust roda só esses três subcomandos do binário `orq`, sem shell, uma chamada por vez, com prazo (20 s para status e pending, 90 s para o report). Uma recusa do orq (exit 1, as linhas `orq refused:` / `Why:` / `Next:`) aparece na tela. O app não roda `orq run`, `orq queue`, `orq answer` nem `shipcraft`: os botões desses comandos ficam desabilitados com o selo "ainda sem back".

## Pré-requisitos

- Rust (stable) e Node 20 ou mais novo; Xcode Command Line Tools no macOS.
- O binário `orq` (0.39.0 ou mais novo). No repositório do orq: `cargo install --path crates/orq-cli --locked`.

## Configuração

Um `.app` aberto pelo Finder não herda o PATH do terminal. O app procura o `orq` nesta ordem: chave `orq` do `config.json`, a variável `ORQ_BIN`, e então o PATH que ele monta (`path_extra`, PATH herdado, `/etc/paths`, `~/.cargo/bin`, `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`). O orq roda git, gh e shipcraft, então ponha em `path_extra` a pasta de cada um que não esteja nesses lugares.

`~/Library/Application Support/dev.drakentide.orq-desktop/config.json` (toda chave é opcional):

```json
{
  "orq": "~/.cargo/bin/orq",
  "queue": "~/queues/queue.toml",
  "path_extra": ["~/.local/shipcraft-2/bin"]
}
```

A fila padrão é `~/queues/queue.toml`. Dá para trocar no campo "Fila" do topo (o app lembra a última).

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

O app sai em `src-tauri/target/release/bundle/macos/orq.app`. No fim, `scripts/check-bundle.js` confere que o binário do `.app` embute o front atual de `src/` (o hash que o `build.rs` grava; a barra lateral mostra os 7 primeiros dígitos). O `build.rs` vigia `src/`, então mudar só o front recompila o binário. Se um `orq.app` já estiver aberto, feche-o antes de abrir o novo: o `open` só traz a instância antiga para a frente (foi isso que fez o `.app` do marco 2 parecer antigo em 2026-12-11). Ele não é assinado: na primeira vez, abra com o botão direito → Abrir.

## Testes

```bash
npm test
```

```bash
cd src-tauri && cargo test
```

- `tests/app-shell.test.js`: roda o `app.js` de verdade num DOM de mentira, nas oito telas, antes e depois do report e com o status recusado.
- `tests/contract.test.js`: as funções de tela reais sobre as fixtures reais, e a regra do contrato (chaves desconhecidas não mudam a tela; código desconhecido aparece como o próprio código; ação desconhecida vira `read_status`).
- `src-tauri/src/orq.rs` e `config.rs`: lista fechada de subcomandos, argv sem shell, recusa em três linhas, prazo que mata o filho, stdout grande, PATH do filho.

## Fixtures

Em `fixtures/`, geradas com o orq 0.39.0 (main 7819bad) em 2026-12-11, só com comandos de leitura:

- `status-real.json`, `pending-real-empty.json`, `report-real.json`: a fila real (`~/queues/queue.toml`) e o journal real do orq.
- `loja-status.json`, `loja-pending.json`: uma fila descartável com um item recusado e um parado depois do PR, para o pending não ficar vazio. Caminhos trocados por `/fixture`.
- `refusal-status.stderr.txt`, `refusal-report.stderr.txt`: recusas reais.

Para gerar de novo: rode os mesmos comandos com `--json` e substitua os arquivos; os testes dizem o que mudou.

## Fluxo de trabalho do repositório

Sem Shipcraft por ora: testes normais (`npm test`, `cargo test`), `cargo fmt` e clippy sem aviso, commits locais no `main`. Escolha do Victor em 2026-12-11. O porquê: o app ainda é protótipo, só lê três documentos e não tem CI nem remoto; o TDD com lock, com RED e GREEN em sessões separadas, dobraria o custo de cada tela sem proteger um contrato que já é coberto pelos testes de fixture. Dá para adotar Shipcraft quando o app ganhar remoto e CI, ou quando começar a mandar comandos (`orq answer`).

## Contrato com o back

Os documentos v1 só ganham chaves, nunca mudam nem perdem. O app ignora chaves desconhecidas e recusa um documento com `schema` errado ou `version` diferente de 1.

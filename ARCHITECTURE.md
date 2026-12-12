# Arquitetura do orq desktop

O app é um leitor: três documentos JSON do orq entram, oito telas saem. Nada nele escreve na fila, no projeto ou no journal.

```
 front (src/, WebView)                         backend (src-tauri/, Rust)                orq
 ─────────────────────                         ──────────────────────────                ───
 app.js ── scheduler.js ── invoke('orq_read') ─▶ lib.rs::orq_read                         
   │          (uma por vez,                        └▶ commands::handle ──▶ orq::run ──▶ orq status|pending|report <path> --json
   │           geração por fila)                       valida sub e path    sem shell, prazo,
   │                                                   uma por vez (busy)   grupo de processos,
   │                                                   report só de projeto teto de saída
   │                                                   da fila
   ├─ contract.js (docProblem: envelope e tipos)
   ├─ screens/*.js ─ ui.js ─ html.js (escape)
   └─ i18n.js ─ catalog.js (pt-BR, en) ─ Intl
```

## Backend (`src-tauri/src`)

| Módulo | Papel |
|---|---|
| `lib.rs` | Os dois comandos do front: `app_info` (fila padrão, orq achado, erros de configuração, hash do front, sistema, arquivo de log) e `orq_read`. Monta o contexto de cada chamada (config, PATH do filho). |
| `commands.rs` | `handle()`: a regra de cada pedido, testável sem Tauri (o executor entra como parâmetro). Recusa subcomando fora da lista e caminho inválido sem chamar o orq; aceita report só de um projeto que o último status bom listou (caminhos comparados depois de normalizados); segura a vaga única (`busy`). |
| `orq.rs` | O executor fechado: `Sub` só tem `Status`, `Pending` e `Report`; `argv` montado sem shell; `ORQ_SESSION` fora do ambiente; prazo por chamada; saída lida com teto (32 MiB); recusa lida em três linhas; `Outcome` com um `kind` por desfecho. |
| `platform.rs` | Tudo o que depende do sistema (ADR-011 do orq): grupo de processos e como pará-lo (SIGTERM e SIGKILL ao grupo; `taskkill /T` no Windows), executável, PATH, `orq.exe`, e o lançador nativo ou via `wsl.exe`. |
| `config.rs` | `config.json` (`orq`, `queue`, `path_extra`, `wsl`), o PATH do filho e onde achar o orq. |
| `front_hash.rs`, `build.rs` | O hash do front embutido no binário, para a conferência do bundle. |
| `applog.rs` | O log do app (stderr e arquivo com rotação). |

Superfície exposta ao WebView: só `app_info` e `orq_read`, declarados no `AppManifest` do `build.rs` e liberados em `capabilities/default.json` (`allow-app-info`, `allow-orq-read`); nenhum plugin nem permissão `core:`. A CSP (`tauri.conf.json`) só deixa script e estilo do próprio app, sem `'unsafe-inline'`, sem `object`, `base`, `form` nem frame, e `connect-src` só no IPC. `freezePrototype` está ligado.

## Front (`src/js`, módulos ES com `@ts-check`)

| Módulo | Papel |
|---|---|
| `app.js` | A casca: navegação, barra do topo, idioma, telas. `createApp()` recebe o backend e o armazenamento (os testes passam os seus). Cada tela roda num `try/catch` (uma tela que falha vira um cartão de erro); erros globais viram um aviso. `patch()` só escreve no DOM quando a marcação mudou e preserva foco (`data-key`), seções abertas (`details[data-key]`) e rolagem. Larguras de barra (`data-w`) entram pelo CSSOM, porque a CSP recusa `style=`. |
| `scheduler.js` | O único caminho até o orq. Uma chamada por vez; status e pending primeiro; reports um projeto por vez, cada um publicado ao chegar, com cache por caminho e hora do último sucesso; uma leitura de fila devida entra entre dois reports; trocar a fila sobe a geração e descarta respostas atrasadas; `busy` encerra o laço e espera a próxima rodada. |
| `contract.js` | `docProblem()`: schema, versão 1 e tipos dos campos que as telas leem; códigos (ações, colunas, listas, chaves de resultado e evidência); `canAnswer()` igual ao orq; `dict()` sem protótipo. |
| `html.js` | O template `html` que escapa todo valor; `raw()` só para marcação escrita no código (ícones). |
| `i18n.js`, `catalog.js` | Catálogos pt-BR e en (ADR-008 do orq): rótulos a partir dos códigos do orq, `{marcadores}`, `Intl` para número, dinheiro, porcentagem, data e hora. |
| `ui.js` | Peças comuns das telas (selo "ainda sem back", controles desabilitados, limites, barras, blocos). |
| `screens/*.js` | Uma tela por arquivo, cada uma `render(ctx) → marcação`. `errors.js` desenha os desfechos sem documento. |

Regras que os testes e o lint seguram:

- Texto de interface só no catálogo: o lint `orq/no-prose` recusa letras no texto estático de qualquer template `html` e em `title`/`aria-label` estáticos, e frases em strings das telas.
- Um documento fora do contrato nunca chega a uma tela: o agendador o transforma em `bad_json`.
- "Lendo" nunca aparece como zero: `reports` é `null` até o primeiro report chegar ou falhar.

## Decisões em aberto

- **Respostas (orq item 082):** os botões estão desabilitados. Quando o orq trouxer `orq answer --json` e o documento de erro, entra um comando `orq_answer` com permissão própria no `AppManifest`, com confirmação do comando exato antes de rodar.
- **Licença:** `UNLICENSED` até o Victor escolher.

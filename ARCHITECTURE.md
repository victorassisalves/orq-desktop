# Arquitetura do orq desktop

O app lê e responde pendências: três documentos JSON do orq entram, oito telas saem, e a única escrita é `orq answer` (retry ou hold numa entrada do pending), que grava no arquivo de respostas da fila. Nada mais nele escreve na fila, no projeto ou no journal.

```
 front (src/, WebView)                         backend (src-tauri/, Rust)                orq
 ─────────────────────                         ──────────────────────────                ───
 main.js ─ app.js ─ scheduler.js ─ tauri.js ─ invoke('orq_read') ─▶ lib.rs::orq_read                         
   │          (uma por vez,                        └▶ commands::handle ──▶ orq::run ──▶ orq status|pending|report <path> --json
   │           geração por fila)                       valida sub e path    sem shell, prazo,
   │                                                   uma por vez (busy)   grupo de processos,
   │                                                   report só de projeto teto de saída
   │                                                   da fila
   ├─ contract.js (docProblem: envelope e SHAPES) ─ docs.js (tipos)
   ├─ patch.js (regiões, WeakMap)
   ├─ screens/*.js ─ ui.js ─ html.js (escape)
   └─ i18n.js ─ catalog.js (pt-BR, en) ─ Intl
```

## Backend (`src-tauri/src`)

| Módulo | Papel |
|---|---|
| `lib.rs` | Os comandos do front: `app_info` (fila padrão, WSL, orq achado, erros de configuração, hash do front, sistema, arquivo de log), `orq_read`, `orq_answer` (a única escrita) e `log_front` (uma linha de erro do front no log). O contexto de cada chamada (config, PATH do filho) fica em cache até o `config.json` mudar; `/etc/paths` é lido uma vez. |
| `commands.rs` | `handle()`: a regra de cada leitura, testável sem Tauri (o executor entra como parâmetro). `answer()`: a única escrita, `orq answer`. Recusa dentro de uma sessão de agente (`ORQ_SESSION` no ambiente do app, mesmo vazio: `answer_in_agent_session`, do app); pega a vaga de chamada antes de conferir; tira o último `pending` bom (preso ao `file` canônico que o orq imprimiu) e confere fila, `id` e escolha em `answers`, senão `answer_not_offered` (`args.reason` diz por quê, para o front traduzir), sem rodar o orq; roda o orq sobre esse `file`. O sucesso só vale com o `orq-answer` conferido contra o pedido (`file`, `answer.id`, `answer.choice`, `answer.at`); prazo, sinal, saída ilegível ou documento divergente viram `uncertain` (o orq grava antes de responder). Recusa ou chamada que não rodou devolve o pending; sucesso ou resultado incerto o gasta. O filho da escrita mantém o `ORQ_SESSION`; o das leituras, não. Recusa subcomando fora da lista e caminho inválido sem chamar o orq; aceita report só de um projeto que o último status bom listou (caminhos comparados depois de normalizados); segura a vaga única (`busy`). |
| `orq.rs` | O executor fechado: `Sub` só tem `Status`, `Pending` e `Report` (a lista das leituras, `Sub::parse`) e `Answer`, que só `build_answer_argv` monta (`answer <fila> <id> retry|hold --json`); `argv` montado sem shell; `ORQ_SESSION` fora do ambiente; prazo por chamada; saída lida com teto (32 MiB) num buffer que guarda o que chegou e marca o fim de cada pipe; depois que o orq sai, os leitores têm uma folga curta, depois o grupo é parado; um pipe que segue preso (processo fora do grupo) não derruba um documento que já chegou inteiro, e senão vira `output_held`; leitores abandonados são contados, e acima de 16 o app recusa novas chamadas; recusa lida nos dois formatos: o documento `orq-error` v1 no stdout (orq item 082, com `code`, `by` e `args`; o de uso também) ou as três linhas no stderr do orq anterior (código `refused`), com um trecho do stdout quando não há nada; `by` limitado a 40 caracteres; sob WSL, o exit 124/137 do `timeout` é prazo. Os leitores de uma chamada ficam numa guarda (`Readers`) que, ao sair por qualquer caminho, conta como presos os que não terminaram. `Outcome` com um `kind` por desfecho; `fixtures/outcomes.json` (escrita por um teste) liga sua forma aos tipos do front (`types/shapes.d.ts`). |
| `platform.rs` | Tudo o que depende do sistema (ADR-011 do orq): `Group`: no Unix, o grupo de processos, sinalizado com `killpg` (SIGTERM e SIGKILL, falha no log) enquanto o líder fica sem ser colhido (`waitid` com `WNOWAIT`), para o pgid não ser reaproveitado; no Windows, um Job Object com kill-on-close e `CREATE_NO_WINDOW`; o `wsl.exe` do System32, executável, PATH, `orq.exe`, e o lançador nativo ou via `wsl.exe`. |
| `config.rs` | `config.json` (`orq`, `queue`, `path_extra`, `wsl`), a fila padrão, o PATH do filho (no WSL, o PATH do Linux passado com `env`, e o prazo com `timeout`) e onde achar o orq (no Windows, a mensagem de orq ausente aponta o WSL). |
| `front_hash.rs`, `build.rs` | O hash do front embutido no binário, para a conferência do bundle. |
| `applog.rs` | O log do app (stderr e arquivo com rotação). O que vem de fora (caminho, mensagem do front, motivo da falha) entra escapado e limitado (`commands::clean`). |

Superfície exposta ao WebView: só `app_info`, `orq_read`, `orq_answer` (a única escrita), `log_front` e, do `tauri-plugin-notification`, `notify`, `is_permission_granted` e `request_permission` (uma linha de erro, nível `warn` ou `error`, escapada, limitada a 2 000 caracteres e a 30 linhas por minuto), declarados no `AppManifest` do `build.rs` e liberados em `capabilities/default.json` (`allow-app-info`, `allow-orq-read`, `allow-orq-answer`, `allow-log-front`, `notification:allow-notify`, `notification:allow-is-permission-granted`, `notification:allow-request-permission`); nenhum outro plugin nem permissão `core:`. O clique num aviso chega ao Rust (`on_action`), que traz a janela para a frente e marca `notice_clicked` no próximo `app_info`; o front, que lê o `app_info` a cada ciclo, abre Precisa de você. `withGlobalTauri` está desligado: não há `window.__TAURI__`; o front chama o IPC só por `tauri.js`. A CSP (`tauri.conf.json`) só deixa script e estilo do próprio app, sem `'unsafe-inline'`, sem `object`, `base`, `form` nem frame, e `connect-src` só no IPC. `freezePrototype` está ligado.

## Front (`src/js`, módulos ES com `@ts-check`)

| Módulo | Papel |
|---|---|
| `main.js` | A entrada da página: monta o app sobre a janela, o backend e o `localStorage` reais e liga tema, foco, visibilidade, erros globais e o relógio. Os testes importam `app.js` e montam o seu. |
| `tauri.js` | O `invoke` do IPC do Tauri (o mesmo que `@tauri-apps/api` usa); `null` fora do app. |
| `app.js` | A casca: navegação, barra do topo, idioma, telas. `createApp()` recebe o backend, o armazenamento e os idiomas. A fila aberta vai para o campo do topo; o que a pessoa digita é um rascunho que nenhuma atualização apaga até ela abrir. Cada tela declara os documentos de que precisa (`needs`) e só é desenhada com todos; o erro de qualquer um aparece em cima, com a hora do dado que segue na tela. Cada tela roda num `try/catch` (vira um cartão de erro e uma linha no log, uma vez a cada 10 minutos por mensagem); um erro global vira um aviso que fica pelo menos um minuto e some depois de um ciclo de leitura limpo. A tela é uma fileira de regiões (`data-region`). `app_info` é lido a cada ciclo (o backend só relê o `config.json` quando ele muda); se ele falha, o aviso diz isso, e não "orq não encontrado". |
| `patch.js` | Escreve marcação sem trabalho à toa: cache por elemento num `WeakMap` (esquecido depois de um erro); marcação igual não escreve nada; com as mesmas regiões, troca só as que mudaram. Preserva foco (`data-key`), seções abertas (`details[data-key]`) e rolagem do elemento e dos filhos com `data-key`. Larguras de barra (`data-w`) entram pelo CSSOM, porque a CSP recusa `style=`. |
| `scheduler.js` | O único caminho até o orq. Uma chamada por vez; `reportView(escopo)` diz o estado de cada projeto (`reading`, `queued`, `ok`, `failed`) e quais faltam; status e pending primeiro; reports um projeto por vez, cada um publicado ao chegar, com cache por caminho e hora do último sucesso; uma leitura de fila devida entra entre dois reports; trocar a fila sobe a geração e descarta respostas atrasadas; `busy` encerra o laço e espera a próxima rodada; quem pede uma leitura com o laço rodando recebe a promessa desse laço, que inclui o pedido; um documento recusado pelo contrato vai ao log (`onBadDoc`). |
| `contract.js` | A tabela única do contrato. `SHAPES`: o tipo de cada campo que uma tela lê (limites, vagas, `card_gate`, totais e tokens do report, `shipcraft.measured`…), que `docProblem()` confere em tempo de execução e de onde saem os tipos. `CODES`: os códigos do orq por grupo, de onde saem as listas (ações, listas, resultados) e o teste de que todo código tem rótulo. `CODES.refusal_code`: os códigos do `orq-error`, e `refusalCode()` lê um desconhecido como `refused`. `canAnswer()` igual ao orq; `dict()` sem protótipo. |
| `docs.js` | Os tipos dos três documentos, derivados de `SHAPES` por `types/shapes.d.ts` (nada escrito à mão). Limite: as telas ainda leem por `obj()` e `arr()`, que devolvem `any`, então o `tsc` não confere cada acesso; a garantia ali é o `SHAPES` em tempo de execução. |
| `html.js` | O template `html` que escapa todo valor; `raw()` só para marcação escrita no código (ícones). |
| `i18n.js`, `catalog.js` | Catálogos pt-BR e en (ADR-008 do orq): rótulos para todo código do orq (estados, motivos, ações, fases, resultados, escolhas, rodadas, esforço, esperas, vagas, PR, base), `{marcadores}` com números formatados, plural por `Intl.PluralRules`, listas por `Intl.ListFormat`, data junto da hora quando não é hoje, e o ano quando não é este ano. Chave que falta num catálogo cai no outro (também em `label()`) e vai ao log. |
| `screens/inbox.js` | Também a resposta: botões das escolhas de `answers` (`offeredAnswers` em `contract.js`); confirmação em `role="dialog"` com o comando que o backend roda (sobre o `file` do pending), foco no Cancelar e devolvido ao fechar; botão ocupado; botões desligados depois de uma resposta até uma releitura boa; cartão da última resposta que não passou, com o resultado da releitura (lendo, releu, falhou). O envio (`sendAnswer` no `app.js`) numera cada pedido com fila e geração e descarta um resultado que volta depois de trocar a fila; tenta de novo no "ocupado" e uma vez só, depois de uma espera curta, em `answers_unusable`. |
| `notices.js` | Quais entradas novas do pending geram aviso, pela regra do `orq queue --notify` (orq item 070): nem `held` nem `merge`, uma vez por id e por fila, a primeira leitura de uma fila só registra. O envio, a permissão e o botão de ligar e desligar ficam no `app.js`. |
| `ui.js` | Peças comuns das telas (selo "ainda sem back", controles desabilitados, limites, barras, blocos). |
| `screens/*.js` | Uma tela por arquivo, cada uma `render(ctx) → marcação`. `errors.js` desenha os desfechos sem documento. |

Regras que os testes e o lint seguram:

- Texto de interface só no catálogo: o lint `orq/no-prose` recusa texto de interface (duas palavras, uma palavra com maiúscula, qualquer letra fora do ASCII) no texto estático de qualquer template, com ou sem `html`, em `title`/`aria-label`/`placeholder`/`alt` mesmo com parte interpolada, e em strings das telas; e qualquer palavra, mesmo uma só em minúsculas, numa string que vai direto para a tela (`${'x'}` num template, `toast()`, `textContent`, `title`, `placeholder`). Argumentos de `log(...)` são o log do app, em inglês, e passam. Os casos que ele tem de recusar estão em `tests/i18n.test.js`.
- Um documento fora do contrato nunca chega a uma tela: o agendador o transforma em `bad_json`.
- "Lendo" nunca aparece como zero: `reports` é `null` enquanto nenhum projeto do escopo tem report nem falha; um report parcial diz quais projetos faltam; uma fila sem projeto está pronta e vazia.

## Decisões em aberto

- **Licença:** `UNLICENSED` até o Victor escolher.
- **Histórico do git:** os primeiros commits têm a pasta pessoal do Victor nas fixtures; limpar antes de qualquer remoto (ver o README).

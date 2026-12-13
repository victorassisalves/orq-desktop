# orq desktop

App desktop do orq (Tauri 2): **lê e responde pendências**. Todas as telas vêm de três documentos, e a única escrita é responder uma pendência (`orq answer`):

- `orq status <fila> --json` (orq-status v1): **Quadro**, **Roadmap**, **Projetos**. Do orq item 098 (no main do orq desde 35e11d8), cada item de `projects[].items[]` ganha `title` (o título do arquivo do item, ou `null`) e `step` (`red`, `draft`, `green`, `fix`, `pr`, `merge_wait` ou `null`, enquanto o `orq run --queue` segura o lock do item). O app funciona com e sem as duas chaves: o título aparece no card (cortado, inteiro na dica) e no painel, desenhado sem caracteres de controle nem invisíveis; num item rodando, um `step` conhecido decide o subgrupo e o selo (`merge_wait` é o subgrupo "Esperando merge"), e um `step` ausente, nulo ou desconhecido deixa a dedução pela `last_row`. O tempo e a tentativa vêm sempre da `last_row`, e o `step` só conta numa entrada `running` (quem diz que o item está vivo é o estado). Do orq item 119 (contrato congelado, ainda fora do main do orq), cada projeto ganha `key` (a sigla do queue file, ou o nome do projeto em maiúsculas) e cada item ganha `display_id` (`<key>-<id>`, por exemplo `SM-099`), só um rótulo: a identidade continua sendo projeto + id. O card, a linha do Roadmap e o título do painel mostram `<display_id> - <título>` (só o `display_id` sem título), e o painel ganha a linha "Id de exibição" com o id do orq ao lado; sem `display_id`, tudo fica como antes. O app não lê arquivo de item nem nada em `<fila>.orq/`.
- `orq pending <fila> --json` (orq-pending v1): **Precisa de você**
- `orq report <projeto> --json` (orq-report v1), um por projeto da fila: **Uso e custo**, **Agentes e modelos**; e, junto com o status, **Vagas, PR e CI** e **Gargalos**

Gestor (PM), Saúde e Ajustes ainda não têm dado no back e ficam desabilitados na navegação.

**Quadro e Roadmap:** o Quadro é a execução: só os itens do Now, em Pode começar, Espera, Rodando, Espera você e Concluído. Uma linha discreta conta os de Next e Later (com o filtro de projeto) e abre o Roadmap. O Rodando se divide pela fase da última linha do journal de cada item (`last_row`): Spec (`draft`), RED, GREEN (começou, ou terminou sem `ok`), Fix, PR e CI (o GREEN terminou `ok` e o item segue rodando: o journal não tem fase depois dele, então é inferido) e Sem fase. Não há fase de revisão: a revisão dos testes acontece dentro do RED. O card é enxuto: o projeto e o item, o selo (a fase, curta, quando roda, com a tentativa e há quanto tempo numa linha pequena abaixo; senão o estado) e, quando há, o motivo da espera. Um clique ou Enter no card (ele é focável) abre um painel lateral com o resto: estado e motivo, lista, resposta pendente, a última linha do journal por extenso (fase, tentativa, começou ou terminou, resultado e hora), áreas, o lock do item (pid, desde quando, segurado ou não), o lock da execução quando há, worktree, branches, o card do item (critérios e lacunas) e o texto cru do orq; Esc ou o botão Fechar fecham o painel e devolvem o foco ao card, e trocar de tela também o fecha. O Roadmap é o planejamento: Now, Next e Later, com o mesmo card enxuto e o mesmo painel.

O backend Rust roda só esses três subcomandos do binário `orq`, mais o `orq answer`, sem shell, uma chamada por vez, com prazo (20 s para status e pending, 90 s para o report) e teto de 32 MiB na saída. No prazo, o app para o orq e tudo o que ele abriu (o grupo de processos inteiro). Uma recusa do orq (exit 1) aparece na tela, lida nos dois formatos: o documento `orq-error` no stdout (orq com o item 082: código, quem recusou e os `args`) ou as linhas `orq refused:` / `Why:` / `Next:` no stderr (o orq de hoje). O texto completo fica num "detalhes"; sem nada legível, vai um trecho do stdout. Um projeto ainda sem execuções aparece como report vazio com o aviso "ainda sem execuções", não como falha. O app não roda `orq run`, `orq queue` nem `shipcraft`: os controles desses comandos aparecem desabilitados com o selo "ainda sem back".

**Respostas (`orq answer retry|hold`), a única escrita:** em **Precisa de você**, cada entrada mostra os botões das escolhas que o próprio `orq pending` lista em `answers` (orq item 082); com um orq anterior, sem `answers`, os botões ficam desabilitados. Um clique abre uma confirmação dentro do app com o comando exato (`orq answer <fila> <id> <escolha> --json`); enquanto a chamada roda, o botão mostra "Respondendo…" e nenhuma outra resposta sai. O comando `orq_answer` do backend (permissão própria, `allow-orq-answer`) recusa a resposta quando o app foi aberto dentro de uma sessão de agente (`ORQ_SESSION` no ambiente, mesmo vazio), como o orq recusaria. Depois pega a vaga de chamada (a mesma das leituras, com o mesmo prazo de 20 s) e só então confere: a fila é a do último `pending` bom, o `id` está nele e a escolha está em `answers` dessa entrada; senão recusa sem rodar nada, com o código `answer_not_offered`, e o front diz o motivo no idioma da pessoa. O orq roda sobre o arquivo de fila que o próprio `pending` imprimiu (canônico), que é o comando mostrado na confirmação. O sucesso só vale com o `orq-answer` conferido contra o pedido (`file`, `answer.id`, `answer.choice`, e `answer.at` só na forma `AAAA-MM-DDTHH:MM:SS.mmmZ`); prazo estourado, sinal, saída ilegível ou grande demais, documento divergente, falha ao esperar o orq depois de iniciá-lo, uma recusa (exit 1 ou 2) sem o documento `orq-error` e uma falha da tarefa do app aparecem como **resultado incerto** (o orq grava antes de responder), com o motivo traduzido e no log. Só uma recusa com o documento do orq, um orq que nem começou ou uma chamada barrada pelo app devolvem o pending. Depois de qualquer resposta que pode ter chegado ao orq, os botões ficam desligados até uma releitura boa do pending; uma recusa do próprio app (o orq não rodou) não trava. Dentro de uma sessão de agente (`in_agent_session` no `app_info`), os botões aparecem desabilitados, com o motivo. O cartão diz o estado real da releitura a cada desenho: "relendo", "releu" só se um pending bom chegou depois da resposta, "falhou" senão, e volta a "releu" quando uma leitura posterior dá certo. O foco vai para o cartão do resultado e fica nele nas releituras (os botões, o diálogo e o cartão têm `data-key`); no sucesso, vai para o cartão da entrada; o resultado é anunciado uma vez numa região fixa da página (`#announce`). O diálogo fecha sozinho se a escolha deixa de ser oferecida, e o Escape só o fecha de dentro dele. Um "ocupado" (uma leitura com a vaga) é tentado de novo, por até 100 s (a leitura mais longa, o report, tem 90 s), com "Respondendo…" na tela; `answers_unusable` (outro `orq answer` com o arquivo travado, por exemplo) ganha uma nova tentativa só, depois de uma espera curta, e então mostra o texto. Um resultado que volta depois de trocar de fila (ou de reabrir a mesma) é descartado, nunca mostrado nem repetido na fila nova; se a resposta foi ou pode ter sido gravada, um aviso discreto diz em qual fila.

**Avisos de pendência nova:** quem decide e manda os avisos é o backend (`src-tauri/src/notices.rs`), a cada `pending` bom (`orq-pending` v1, o que a página também aceitaria), da página ou dele mesmo. Do `orq queue --notify` (orq item 070) vêm: nem entrada segurada (`held`) nem `merge` (essa já tem aviso próprio); uma vez por id enquanto o app roda, sem repetir quando o id sai e volta; uma entrada que deixa de ser segurada ganha o aviso. São escolhas do app, não do orq: os ids por fila; a primeira leitura depois de abrir o app, ou depois de a página pedir outra fila (mesmo uma leitura que falhou, então A→B→A também), só registra os ids; e um resultado atrasado de uma fila que já não é a atual só registra os ids dela, sem mudar a fila atual. Com a janela oculta (minimizada ou coberta) a WebView segura os timers e a página para de ler (medido: nenhuma leitura em 70 s com o app escondido), então o backend tem um leitor próprio: com os avisos ligados e uma fila conhecida, se a página não pediu leitura nenhuma (status, pending ou report, mesmo uma que deu ocupado) por 25 s, ele lê o `pending` dessa fila a cada 15 s (medido: a cada 15 s com o app escondido). Essa leitura só serve aos avisos: não troca o pending que confere as respostas (o portão continua sendo o que a página mostrou) nem a fila atual, e não conta como página acordada. O log mostra essas leituras como `orq pending (idle)`; uma mesma falha repetida aparece uma vez até mudar (ou a cada 10 minutos), e um pânico no laço é registrado e o laço segue. No máximo três avisos de uma vez, mais um resumo. As palavras vêm do catálogo da página, no idioma da pessoa, pelo comando `notices_config`, mandado ao abrir, ao trocar o idioma e no botão: título, corpo, o rótulo de cada motivo e de um motivo ausente, e o resumo já pronto para cada número de 1 a 50 (com a regra de plural do catálogo, `Intl.PluralRules`, e o número no formato do idioma), com um texto "mais de 50" acima disso; os valores entram numa passada só, então um nome de projeto com `{item}` sai como está. Até as palavras chegarem, ou com os avisos desligados, os ids são registrados e nada é dito, então religar não traz rajada; se o `notices_config` falha, o app diz "avisos inativos" ao lado do botão e manda de novo a cada ciclo. O botão **Avisos**, junto do seletor de idioma, liga e desliga os avisos (guardado como o idioma; rótulo fixo, o estado no `aria-pressed` e no visual, a dica também lida pelo leitor de tela); ao lado, o app diz que quem decide se os avisos aparecem são os ajustes de notificação do sistema: no macOS e no Windows o plugin responde "permitido" sem perguntar, então o app não pede permissão, e a página não recebe permissão nenhuma do plugin (quem manda é o Rust). Um aviso que falha só vai ao log. Clicar num aviso (a ação `tap`) traz a janela para a frente e abre **Precisa de você** na hora, com todos os projetos (o filtro de projeto sairia escondendo a entrada nova); a página então consome a marca do clique no `app_info`, que só serve à página que ainda não tinha carregado. **Limites:** o aviso de verdade no macOS não foi visto (a tela estava bloqueada); no Windows, o clique só chega enquanto o aviso está na tela, não pela Central de Ações; cada aviso mantém uma thread do plugin esperando a resposta (no máximo quatro por leitura); e reabrir a mesma fila não zera a "primeira leitura".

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

Como o app para o orq no prazo: no macOS e no Linux, o orq roda no próprio grupo de processos, e o app manda SIGTERM e depois SIGKILL ao grupo inteiro (o orq ainda sem ser colhido, para o número do grupo não ser reaproveitado). No Windows, o orq entra num Job Object que mata tudo o que está nele quando o app encerra o job; nenhum console abre. Ele entra no job logo depois de criado: um processo que o orq abra nesse instante fica fora (criar o orq suspenso fecharia essa janela, mas o `std::process` do Rust não dá a thread para retomá-lo). Um processo que sai do grupo (`setsid`) fica fora de alcance: se ele segura a saída depois que o orq termina, o app fica com o que já chegou (um documento inteiro vale, seja resultado, recusa ou uso) ou mostra "saída presa". Cada fluxo assim preso conta, qualquer que seja o desfecho (até saída grande demais); com 16 presos, o app recusa novas chamadas até eles fecharem.

Se o orq não é achado no Windows, a mensagem lembra que, por ora, ele roda pelo WSL. Com `"wsl": true` no `config.json`, o app usa o `wsl.exe` do System32 e roda `wsl.exe -e env PATH=<PATH do Linux> timeout -k 2 <segundos> <orq> …` (o `env` e o `timeout` do Linux, nenhum shell). O `timeout` do Linux começa 4 s antes do prazo do app (TERM, e KILL 2 s depois), então o orq do Linux já terminou quando o app para o `wsl.exe` e libera a vaga; parar o `wsl.exe` nem sempre alcança o processo do Linux. Sob WSL (`WSL_UTF8=1`, para as mensagens do `wsl.exe` virem em UTF-8):

- caminhos de fila e de projeto são caminhos do Linux, a partir de `/`; `~` é recusado com uma mensagem que diz o caminho a dar, porque a pasta pessoal do Windows não é a do Linux e nenhum shell a expande;
- não há fila padrão: ponha `queue` no `config.json` ou digite o caminho no topo;
- `orq` no `config.json` é o caminho do orq dentro do Linux (ou só `orq`);
- o PATH do orq é o de `path_extra` (só pastas a partir de `/`) seguido das pastas usuais do Linux; ponha em `path_extra` as pastas da sua home do Linux (`/home/<você>/.cargo/bin` etc.);
- o prazo vale dentro da distribuição pelo `timeout` do Linux (4 s antes do prazo do app, com SIGKILL 2 s depois, `WSL_MARGIN_SECS`); o app ainda encerra o `wsl.exe` do lado do Windows, e o exit 124 ou 137 do `timeout` aparece como prazo esgotado, não como falha. **Limite:** um processo que o orq abriu dentro da distribuição e saiu do grupo do `timeout` pode seguir até terminar sozinho.

O `npm run check:windows` (`scripts/check-windows.cjs`, em Node: o `npm run check` não depende de `sh`) compila e passa o clippy do lado Rust para Windows (MSVC) a partir do macOS ou do Linux; ele falha se o alvo `x86_64-pc-windows-msvc` não estiver instalado (dentro do `npm run check`, só avisa e pula). Ele não roda os testes no Windows.

**O que foi verificado e o que só está configurado:**

| | macOS | Linux | Windows |
|---|---|---|---|
| Testes do front | a cada `npm run check` e no CI | no CI (ubuntu-24.04) | no CI (windows-2025) |
| Testes do Rust | a cada `npm run check` e no CI | no CI | no CI, sem os só de Unix (60 de 76 na run 48965309585); o do Job Object (`cfg(windows)`) roda e passa |
| ESLint, Prettier, `tsc`, `cargo fmt`, clippy sem aviso | sim, local e no CI | sim, no CI | sim, no CI (e pelo `check:windows` a partir do macOS) |
| Pacote gerado | `orq.app`, local e no CI | `.deb` e AppImage, no CI | instalador NSIS, no CI |
| O pacote embute o front atual (`check-bundle`) | sim | sim, no CI | sim, no CI |
| Teste de ponta a ponta com o orq real | local (`ORQ_DESKTOP_E2E_ORQ`) | não: o CI não tem orq e o teste pula | não: idem |

O CI (`.github/workflows/ci.yml`) roda a cada push e PR no repositório público `victorassisalves/orq-desktop`, nos três sistemas. A primeira run verde nos três foi a 48965309585, no commit 5618a01 (2026-12-12; depois da reescrita do histórico, 325660d). A primeira run (48963807484) falhou só no Windows: dois testes das respostas esperavam um tempo fixo, e lá um timer de 1 ms leva cerca de 15 ms; agora eles esperam o estado da tela. Os pacotes do CI não são guardados como artefatos, e nenhum foi aberto fora do macOS: o CI prova que compilam e embutem o front, não que a janela abre no Linux ou no Windows.

## Configuração

Um `.app` aberto pelo Finder não herda o PATH do terminal. O app procura o `orq` nesta ordem: chave `orq` do `config.json`, a variável `ORQ_BIN`, e então o PATH que ele monta (`path_extra`, PATH herdado, `/etc/paths`, `~/.cargo/bin`, `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin`). O orq roda git, gh e shipcraft, então ponha em `path_extra` a pasta de cada um que não esteja nesses lugares.

O `config.json` fica na pasta de configuração do app (toda chave é opcional):

- macOS: `~/Library/Application Support/dev.drakentide.orq-desktop/config.json`
- Linux: `~/.config/dev.drakentide.orq-desktop/config.json`
- Windows: `%APPDATA%\dev.drakentide.orq-desktop\config.json`

O caminho exato aparece no app quando o orq não é achado.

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

Roda, em ordem: os testes do front (`node --test`), ESLint, Prettier, `tsc` estrito sobre o JS com `@ts-check`, `cargo fmt --check`, clippy sem aviso, `cargo test` e a checagem para Windows. O workflow `.github/workflows/ci.yml` roda o mesmo em Linux, macOS e Windows a cada push e gera o pacote de cada um (só leitura do repositório, actions fixadas por commit); o que ele provou está na tabela de plataformas. Cada um também roda sozinho (`npm test`, `npm run lint`, `npm run format`, `npm run typecheck`, `npm run rust:test`, …).

O que os testes cobrem:

- `tests/contract.test.js`: envelope e tipos dos três documentos, campo a campo pelos campos que `SHAPES` (em `src/js/contract.js`) lista, conferidos contra o código que gera o JSON no orq; um tipo errado é documento fora do contrato, nunca tela vazia, ações e respostas, colunas, mapas sem protótipo.
- `tests/status-119.test.js`: as chaves `key` e `display_id` do orq item 119 com a fixture escrita à mão `fixtures/status-119-keys.json` (a `status-098-keys.json` com as duas chaves) e sem elas: os dois no contrato, `SM-070 - título` no card, no Roadmap e no painel, só o id sem título, o formato de antes sem `display_id`, a identidade que não muda (`data-entry` e a chave do painel), marcação e caracteres invisíveis, nos dois idiomas e nas oito telas.
- `tests/status-098.test.js`: as chaves `title` e `step` do orq item 098 com a fixture escrita à mão `fixtures/status-098-keys.json` (a `status-real.json` com as duas chaves) e sem elas (`status-real.json`): os dois no contrato, título vazio, nulo e ausente, título com marcação e caracteres de controle, cada `step` no subgrupo e no selo, `step` nulo e desconhecido (inclusive `ci` e `merge`, que o 098 deixou de fora), `step` numa entrada que não roda, nos dois idiomas, no Quadro, no Roadmap e no painel.
- `tests/detail.test.js`: no `app.js` de verdade, o card enxuto (sem áreas, lista nem texto cru) e o painel aberto por clique e por Enter, com os campos, fechado por Esc e pelo botão, com o foco de volta no card, nos dois idiomas, também a partir do Roadmap.
- `tests/board-phase.test.js` e `tests/board-now.test.js`: a fase de cada item rodando (os seis casos, só o Rodando dividido), o selo com tentativa e tempo, as áreas em etiquetas, as regras de CSS que mantêm o texto no card e o quadro rolando em vez de cortado; o Quadro só com o Now, a linha que conta Next e Later e abre o Roadmap, e o Roadmap em Now, Next e Later com o selo de execução, tudo nos dois idiomas e com o filtro de projeto.
- `tests/screens.test.js`: as oito telas sobre as fixtures reais nos dois idiomas; chaves desconhecidas não mudam nada; "lendo" em vez de zero; dois projetos; escape do texto do orq; a recusa nos dois formatos (três linhas e `orq-error`, com a frase do código, a dica, quem recusou e um código desconhecido lido como `refused`).
- `tests/outcomes.test.js`: os desfechos que o Rust serializa (`fixtures/outcomes.json`, escrita pelo teste Rust `every_outcome_kind_matches_the_front_fixture`) têm as chaves que os tipos do front dizem, e cada um desenha um cartão nos dois idiomas.
- `tests/ui.test.js`: a mediana de espera entre projetos pela regra do orq, o zero no plural, a escolha traduzida na recusa e a dica do WSL.
- `tests/i18n.test.js`: os dois catálogos com as mesmas chaves e os mesmos `{marcadores}`; nenhuma chave faltando em nenhuma tela; rótulos para os códigos do orq; plural (`Intl.PluralRules`) e números formatados; data nos horários de outro dia; e o lint `orq/no-prose`, com os casos que ele tem de recusar.
- `tests/fuzz.test.js`: 600 documentos com campos trocados por valores hostis ou estranhos; ou o documento é recusado pelo contrato, ou todas as telas desenham sem erro e sem deixar marcação passar.
- `tests/scheduler.test.js`: o agendador com relógio falso e respostas adiadas (prioridade, geração por fila, report publicado um a um, prontidão por projeto e por escopo, fila sem projeto, cache, `busy`, um `refresh()` pedido no fim de uma rodada que não se perde, "sem execuções" nos dois formatos e mantido depois de uma leitura que falha).
- `tests/app-shell.test.js`: o `app.js` de verdade num DOM real (happy-dom): a fila aberta no campo, as oito telas, report parcial, status recusado, rascunho da fila, troca de idioma, tela que falha e vai ao log, aviso de erro que some, o que um redesenho preserva (foco, seção fechada, rolagem, inclusive a horizontal da tabela de Uso, regiões que não mudaram), um ciclo só quando foco e visibilidade chegam juntos, e o aviso "sem execuções".
- `tests/answer.test.js`: a resposta no `app.js` de verdade (happy-dom) com os documentos reais de `fixtures/answer/`, e um pending falso que muda depois da resposta como o do orq (a entrada segurada), para a releitura provar algo: botões vindos de `answers`; diálogo com o comando sobre o `file` canônico, foco no Cancelar e devolvido; clique duplo (duas confirmações no mesmo tique) manda uma resposta; ocupado tentado na proporção do orçamento, e sem trava quando o orq nunca rodou; botões desligados até uma leitura boa, também depois de incerto e de recusa; resultado incerto (prazo depois de gravar, documento divergente) com o motivo traduzido e no log; a mensagem de releitura ("falhou" numa releitura ocupada, "releu" depois de uma boa); escolha não aceita; `answers_unusable` uma vez só, depois da espera; o foco no cartão do resultado através das releituras, no Cancelar através de um poll e na entrada depois do sucesso; Escape só de dentro do diálogo; o diálogo que fecha quando a escolha some; resultado descartado depois de trocar ou reabrir a fila, com o aviso discreto; as regiões `#toasts` e `#announce` lidas do `src/index.html` de verdade; todos os motivos de recusa do app e de resultado incerto nos dois idiomas. Cada defesa foi conferida tirando-a do código: o teste dela falha.
- `tests/orq-v1.test.js`: os exemplos reais dos cinco documentos v1 do próprio orq (orq item 085), copiados para `fixtures/orq-v1/` por `scripts/sync-orq-fixtures.sh [checkout do orq] [ref]` (padrão: `../shipcraft-orchestrator` e `origin/main`; lê com `git show`, sem mexer no checkout do orq), que grava em `fixtures/orq-v1/SOURCE` o commit de origem. Pela regra do orq (emenda json-snapshots do ADR-012), esses arquivos só mudam por chave nova ou valor de texto. O teste passa status, pending e report pelo `SHAPES`, como vieram e com uma chave nova em todo lugar, e pelas oito telas nos dois idiomas sem cartão de erro; confere que toda entrada aparece no quadro e no Precisa de você, que todo código tem rótulo e que a recusa real vira frase nos dois idiomas. Um teste Rust (`commands.rs`) lê o `orq-error` pelo `parse_error_doc` e o `orq-answer` pelo `check_ack` (o exemplo mascara a hora como `<now>`; o teste usa a forma real do `at_row`). Se o `SHAPES` recusar um exemplo real, quem está errado é o app.
- `tests/notices.test.js`: no `app.js` de verdade, as palavras e o ligado/desligado que a página manda ao backend (`notices_config`) nos dois idiomas, com o rótulo de cada motivo; nenhuma chamada de plugin pela página; o botão de rótulo fixo com `aria-pressed`; a troca de idioma; uma falha do `notices_config` só no log; e o clique que abre Precisa de você, na hora ou pelo `app_info`. Quais entradas geram aviso (primeira leitura, outra fila pedida, A→B→A, `held` e `merge`, id que sai e volta, desligado, três e um resumo singular ou plural) e quando o leitor ocioso lê ficam nos testes de `src-tauri/src/notices.rs`, mais um em `commands.rs` que passa um pending pelo `handle()` até a caixa de saída.
- `tests/hash.test.js` e `src-tauri/src/lib.rs`: Node e Rust calculam o mesmo hash do front; arquivos ocultos (`.DS_Store`) não contam.
- `src-tauri/src/*.rs`: `orq_answer` só para o que o último pending da mesma fila oferece (fila, id e escolha; argumentos ruins nunca chegam ao orq; a lista das leituras não responde), recusa dentro de uma sessão de agente (com `ORQ_SESSION` vazio também) e a marca mantida no filho da escrita, duas respostas ao mesmo tempo rodando o orq uma vez, cada desfecho da escrita numa tabela (recusa com documento, uso, orq não achado, falha ao iniciar, ocupado e pedido inválido devolvem o pending; grande demais, saída presa, exit 101 ou 3, falha ao esperar e recusa sem documento viram incerto e o gastam), a vaga tomada antes da conferência (uma resposta aninhada durante a execução dá `busy`, e depois dela, `no_pending`; o teste falha com a ordem antiga), o orq rodando sobre o `file` impresso, diferente do caminho pedido, um pending bom sem `file` apagando o snapshot antigo, `answer.at` só na forma do orq, um exit 1 ou 2 sem documento lido como incerto na escrita e como recusa nas leituras, resultado incerto (prazo, sinal, saída ilegível e quatro formas de documento divergente) gastando o pending, os documentos reais de `fixtures/answer/` lidos como sucesso, recusa e uso, e um teste de ponta a ponta com o orq real (`ORQ_DESKTOP_E2E_ORQ=<caminho do orq> npm run rust:test`; sem a variável, ele pula), numa fila descartável em pasta temporária: `hold`, pending com a resposta, id desconhecido barrado pelo app, um `retry` dado por fora com o próprio orq e o `hold` atrasado do app recusado pelo orq com `answer_id_unknown`, `status` com a resposta e o `answers.jsonl`; lista fechada de subcomandos, argv sem shell, recusa nos dois formatos (com `by` limitado e um trecho do stdout quando não há nada), uso com o documento, um `orq-error` inteiro com o stdout preso, exit 124/137 sob WSL como prazo, um neto fora do grupo que inunda o pipe (`setsid` + `/dev/zero`) contado como preso, `..` recusado num caminho que não dá para resolver, o `Outcome` serializado igual à fixture do front, o teste `cfg(windows)` do Job Object (roda no CI do Windows), prazo que para o orq e os netos, um processo que segura o pipe depois que o orq sai, teto de saída, `ORQ_SESSION` fora do ambiente do filho das leituras, report só de projeto da fila (caminhos equivalentes aceitos), uma chamada por vez, PATH do filho, WSL (com uma home do Windows), log escapado e com rotação.

## Fixtures

Em `fixtures/answer/`, documentos reais do orq do main com o item 082 (193f45f), tirados de uma fila descartável que `scripts/make-answer-queue.sh` monta numa pasta temporária (um item com a fase red recusada, esperando uma pessoa); caminhos trocados por `/fixture`: o pending antes, `orq answer` com `hold` e `retry`, o pending com a entrada segurada, o pending e o status depois do `retry`, as recusas `answer_id_unknown` e `answers_unusable`, e o uso. Em `fixtures/orq-error/`, documentos `orq-error` v1 escritos à mão a partir da interface congelada do item 082 do orq, antes de ele entrar no main (o `answer_choice_not_taken` segue daqui: o orq real só o dá para uma entrada cuja ação não aceita a escolha, difícil de montar): um por código que as leituras usam, os sete `args` (`argument`, `file`, `journal`, `id`, `choice`, `action`, `item`), uma recusa repassada pelo shipcraft, o de uso, um com código e chave de um item futuro, e o `command_deadline` do item 078 do orq (73edd05: git, gh ou shipcraft passou do prazo de 5 ou 60 min; sem `args`), escrito a partir do critério 19 desse item até os exemplos v1 do item 085 trazerem um. Um código que o app ainda não conhece aparece como recusa genérica, com o texto do próprio orq (o que, o porquê e o próximo passo). Com eles, o app lê a recusa tanto do orq de hoje (três linhas no stderr) quanto do orq com o 082 (documento no stdout); `journal_missing` vira report vazio com o aviso "ainda sem execuções".

Em `fixtures/`, geradas com o orq 0.39.0 (main 7819bad) em 2026-12-11, só com comandos de leitura. A pasta pessoal foi trocada por `/Users/me`.

- `status-real.json`, `pending-real-empty.json`, `report-real.json`: a fila real (`~/queues/queue.toml`) e o journal real do orq.
- `loja-status.json`, `loja-pending.json`: uma fila descartável com um item recusado e um parado depois do PR, para o pending não ficar vazio. Caminhos trocados por `/fixture`.
- `refusal-status.stderr.txt`, `refusal-report.stderr.txt`: recusas reais.

Para gerar de novo: rode os mesmos comandos com `--json` e substitua os arquivos; os testes dizem o que mudou.

## Fluxo de trabalho do repositório

Sem Shipcraft por ora: testes normais (`npm run check`), commits locais no `main`. Escolha do Victor em 2026-12-11. O porquê: o app ainda é protótipo e não tem CI nem remoto; o TDD com lock, com RED e GREEN em sessões separadas, dobraria o custo de cada tela sem proteger um contrato que já é coberto pelos testes de fixture. O app já manda um comando (`orq answer`, a única escrita), o que pesa a favor de adotar Shipcraft quando ele ganhar remoto e CI.

## Histórico do git

Em 2026-12-12, com o ok do Victor, o histórico foi reescrito antes de o repositório virar público: a pasta pessoal do Victor, que estava nas fixtures dos primeiros commits, virou `/Users/me` em todos os commits. Os hashes de antes dessa data mudaram.

## Licença

MIT (ver `LICENSE`). Escolha do Victor em 2026-12-12.

## Contrato com o back

Os documentos v1 só ganham chaves, nunca mudam nem perdem. O app ignora chaves desconhecidas, mostra um código desconhecido como o próprio código e recusa um documento com `schema` errado, `version` diferente de 1 ou campo de tipo errado.

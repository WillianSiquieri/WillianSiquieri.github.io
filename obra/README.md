# Nossa obra

Controle de reforma: tarefas da semana, etapas, gastos, comparação de fornecedores e arquivos.
Site estático, sem build e sem dependências. `?exemplo` abre com dados inventados e não salva nada.

**Este repositório é público e só guarda o código.** Os dados (`dados.json`) e os arquivos
(`arquivos/`) vão para um repositório **privado** à parte, pela API do GitHub, com uma chave que
fica só no navegador. O app se recusa a conectar num repositório público.

- `js/nucleo.js`: regras puras (dinheiro, datas, mesclagem, contas)
- `js/sync.js`: armazenamento local e sincronização
- `js/ui.js`, `js/app.js`: telas e formulários

Testes: `node --test obra/test/*.mjs`

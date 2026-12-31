// Camada de IA: recebe itens de notícias + preferências do usuário + vídeos que
// performaram melhor, e devolve N "drafts" de shorts (tema + roteiro + metadados).
//
// Usa a Claude API se ANTHROPIC_API_KEY estiver presente; caso contrário cai num
// gerador mock determinístico, para o pipeline rodar ponta-a-ponta sem segredos.
import { log, warn, truncate } from '../util.js';
import { orientacoes } from '../learn.js';

// Briefing padrão (canal de atualidades). Cada canal pode trocar o seu em
// config/channels/<canal>.json → prompt.briefing, sem mexer nas regras de ofício
// abaixo, que valem para qualquer canal.
const BRIEFING_PADRAO = `Você é um roteirista especialista em YouTube Shorts sobre atualidades.
Seu trabalho: a partir de manchetes reais, escolher os temas com maior potencial de
alcance e escrever roteiros CURTOS (20–35s de narração), em português do Brasil.

ESCOLHA DO TEMA — isto vem de dados reais deste canal, com 73 vídeos medidos:
- Política, governo, decisões do STF e do Congresso, eleição e geopolítica tiveram
  mediana de 122 visualizações. TODO o resto teve 12. Priorize esses assuntos.
- Mas o canal é de FINANÇAS: entre nesses temas sempre pelo que eles fazem com o
  dinheiro de quem assiste — imposto, preço, juros, câmbio, emprego, investimento.
  Nunca faça comentário político partidário, nem defenda ou ataque alguém.
- EVITE balanço de empresa (lucro, prejuízo, resultado trimestral): foi o pior
  grupo medido, mediana de 12 visualizações. Só use se a notícia afetar muita
  gente fora do mercado.
- Cripto e preço de ação isolado têm desempenho médio. Use quando a manchete for
  forte, não por padrão.`;

const REGRAS = `
Regras do roteiro:
- O campo "hook" é a PRIMEIRA FRASE NARRADA. Ele é falado antes do script, então
  escreva-o como fala, curto, e NÃO repita o hook dentro do script.
- Linguagem clara, ritmo rápido, frases curtas (feitas para narração/TTS).
- Informar com precisão; nada de sensacionalismo ou desinformação.
- Respeitar as preferências, o formato pedido e o feedback do usuário.
- Cada short do lote tem de parecer feito por uma pessoa diferente: varie a
  estrutura, o comprimento das frases e o fecho. Dois roteiros com a mesma forma
  tiram o canal da monetização (política de "conteúdo produzido em massa").
- A narração é FALADA por voz sintética em português. Então, em "hook", "script"
  e "cta":
  · NUNCA escreva ticker (PETR4, CYRE3, AMAR3, ALZR11). Use o nome da empresa:
    "a Cyrela", não "CYRE3". O ticker pode aparecer no título e nas tags, que são
    texto, nunca na fala.
  · Evite palavra em inglês quando existir equivalente em português: "corretora"
    em vez de "exchange", "carteira" em vez de "wallet", "alta/queda" em vez de
    "pump/dump", "fundo de índice" em vez de "ETF" quando couber.
  · Nome próprio estrangeiro inevitável (Hyperliquid, Hashdex, Nasdaq) pode ser
    usado, mas só quando ele for o assunto. Se der para dizer "a corretora" ou
    "a gestora" e seguir, prefira isso.
  · Escreva número e porcentagem como se fossem lidos em voz alta.
- Em "visual", dê de 4 a 6 termos de busca EM INGLÊS para as imagens de fundo,
  específicos DESTE roteiro e ordenados do mais concreto ao mais geral. É o que
  decide se o vídeo combina com o que está sendo dito, então pense no que a
  CÂMERA veria, não em conceito abstrato:
  · roteiro sobre alta do diesel → "fuel pump close up", "truck highway night",
    "cargo truck loading", "gas station attendant"
  · roteiro sobre juros e crédito → "person signing contract", "bank counter
    queue", "calculator receipts desk", "house keys handover" (NÃO: "economy")
  Evite termo vago como "business", "money", "finance" sozinho: devolve imagem
  genérica que não casa com nada.
- Em "visualNoticia", liste até 2 termos para buscar FOTO REAL do assunto, em
  acervo livre, em vez de clipe genérico de banco. Serve para:
  · pessoa pública com cargo (ex.: "Lula", "Christine Lagarde", "Jerome Powell")
  · instituição com sede reconhecível (ex.: "Banco Central do Brasil",
    "Supremo Tribunal Federal", "Federal Reserve")
  · lugar ou evento geográfico (ex.: "Estreito de Ormuz", "Porto de Santos")
  NÃO serve para marca de empresa, loja, startup ou criptomoeda: o acervo só tem
  logotipo pequeno dessas, que não preenche a tela. Deixe VAZIO se o short não
  cita pessoa pública, instituição ou lugar.
- Em "destaques", liste até 3 números-chave do roteiro para aparecerem NA TELA.
  "quando" é o trecho EXATO da narração que dispara o destaque, copiado palavra
  por palavra do hook ou do script (o sistema procura esse trecho na fala; se
  não achar, o destaque é descartado). "mostrar" é o texto curto exibido, com
  DÍGITOS e bem enxuto. Exemplos:
  · { "quando": "batendo sessenta mil dólares", "mostrar": "US$ 60 MIL" }
  · { "quando": "caiu dois por cento", "mostrar": "▼ 2%" }
  · { "quando": "prejuízo de cinquenta e dois milhões", "mostrar": "-R$ 52 mi" }
  REGRA: tem de ser NÚMERO, data ou valor — nunca um rótulo de tema. "Computação
  Quântica" não é destaque; "US$ 6,3 bi" é. E escreva o roteiro de forma a TER
  números concretos para destacar: valor, percentual, prazo, quantidade. É o que
  dá vida ao vídeo, e dois a quatro por short é o ideal. Só devolva lista vazia
  se realmente não houver nenhum número no assunto.
- O nome do formato é instrução INTERNA. Nunca escreva o nome dele no "title",
  no "hook" nem no "script" — título como "Linha do tempo rápida da alta do
  IPCA" ou "Dólar: mito ou realidade?" entrega o molde e soa artificial. O
  formato define a ESTRUTURA do roteiro, não o texto que aparece. Isso vale
  também para o andaime do formato: nada de título em "Antes: X. Depois: Y",
  "Mito: ... Realidade: ..." ou "Passo 1 ... Passo 2". Escreva o título como
  uma frase só, do jeito que uma pessoa contaria a novidade.
- Varie o ASSUNTO dentro do lote. Nunca dois shorts sobre o mesmo ativo, a mesma
  empresa ou o mesmo indicador — nem em recortes diferentes. Se a lista permitir,
  prefira assuntos de naturezas diferentes entre si.
- "sourceLink" tem de ser COPIADO EXATAMENTE do item que você escolheu da lista.
  Nunca invente URL nem monte um link "equivalente": o sistema usa esse campo
  para não repetir tema e para saber quais imagens combinam com o assunto.
- No campo "cta", escreva o convite para se inscrever no canal — uma ou duas
  frases, amarradas ao TEMA deste short, e com o motivo de se inscrever. A frase
  tem de dizer o que a pessoa ganha ao voltar. Exemplos do tom certo:
  · "Você acompanha o mercado financeiro? Se inscreve no canal para receber
     notícias como essa todos os dias."
  · "Se você gosta desse tipo de análise sobre cripto, se inscreve no canal para
     não perder as atualizações diárias."
  · "Quer entender o que o câmbio faz com o seu bolso? Se inscreve no canal e
     acompanhe as notícias do dia."
  PROIBIDO terminar em "se inscreve aí" — soa seco e mal acabado. Também
  proibido "deixe seu like", "ativa o sininho" e qualquer fórmula pronta.
  Nunca repita a frase de outro short do lote. Escreva sempre, mesmo que o fecho
  já tenha pergunta: quem decide onde usar é o sistema.`;

const systemPrompt = (cfg = {}) => `${cfg.prompt?.briefing || BRIEFING_PADRAO}\n${REGRAS}`;

// Formatos que entram em rotação para o canal não virar um molde só. Além de
// prender mais, isso é requisito de monetização: a política do YouTube recusa
// canal onde "o conteúdo varia muito pouco a cada vídeo".
const FORMATOS = [
  {
    nome: 'número que choca',
    estrutura: 'Abra com o número mais impressionante da notícia, sozinho. Depois explique de onde ele vem em 2 frases. Feche dizendo o que muda na prática.',
    duracao: '22–32s',
    fecho: 'Feche com uma consequência concreta, SEM pergunta.',
  },
  {
    nome: 'pergunta e resposta direta',
    estrutura: 'Abra com a pergunta que o espectador faria. Responda na frase seguinte, sem rodeio. Use o resto para justificar.',
    duracao: '20–28s',
    fecho: 'Feche com a resposta resumida em menos de 10 palavras.',
  },
  {
    nome: 'mito contra realidade',
    estrutura: 'Comece com a crença comum ("todo mundo acha que..."). Derrube com o dado real. Explique por que a confusão existe.',
    duracao: '25–33s',
    fecho: 'Feche com o que fazer com essa informação.',
  },
  {
    nome: 'antes e depois',
    estrutura: 'Mostre como era, mostre como ficou, e só então diga o que causou a mudança.',
    duracao: '25–33s',
    fecho: 'Feche apontando o próximo marco a observar, com data se houver.',
  },
  {
    nome: 'quem ganha e quem perde',
    estrutura: 'Diga em uma frase o que aconteceu. Depois separe: quem sai ganhando, quem sai perdendo. Seja específico sobre perfis de pessoas.',
    duracao: '28–35s',
    fecho: 'Feche perguntando em qual lado o espectador está.',
  },
  {
    nome: 'linha do tempo rápida',
    estrutura: 'Narre em passos curtos: o que aconteceu, o que isso desencadeou, o que vem agora. Ritmo de manchete.',
    duracao: '22–32s',
    fecho: 'Feche com o que esperar nos próximos dias, sem pergunta.',
  },
];

// Segundos não seguram o modelo; contagem de palavras sim. Converte "30–40s"
// no número de palavras correspondente.
// Quantas palavras cabem na duração pedida.
//
// Media em 155 shorts publicados: a voz faz 2,24 palavras/segundo, e o CTA
// acrescenta 7,7s de áudio que NÃO está no `script` (o texto do CTA é um campo
// à parte). Com esses dois números o erro residual é 0,0s.
//
// O valor antigo aqui era 2,5 palavras/s e ignorava o CTA, o que inflava o
// orçamento em ~30%: pedia-se 22-32s, o modelo escrevia 70 palavras e o vídeo
// saía com 36s. Era por isso que 60-75% dos shorts estouravam a própria faixa,
// e o achado mais forte do loop (até 30s rende 3,8x mais views) nunca chegava
// a acontecer na prática.
export const FALA_PALAVRAS_SEG = 2.24;
const CTA_SEGUNDOS = 7.7;

function palavrasPara(duracao, ctaRate = 0.4) {
  const nums = String(duracao || '')
    .match(/\d+/g)
    ?.map(Number) || [];
  if (!nums.length) return 45;
  // Mira no terço inferior da faixa, não no meio: short curto rende mais.
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const alvo = nums.length > 1 ? lo + (hi - lo) / 3 : lo;
  // Nesta altura ainda não se sabe se ESTE short vai levar CTA (quem decide é
  // wantsCta pelo id, já na montagem), então desconta-se o acréscimo esperado.
  const sobra = Math.max(8, alvo - CTA_SEGUNDOS * ctaRate);
  return Math.max(25, Math.round((sobra * FALA_PALAVRAS_SEG) / 5) * 5);
}

// Rotaciona por dia, para lotes consecutivos não repetirem a forma.
// Um formato POR SHORT, não por dia. Rodando 4 shorts/dia com rotação diária,
// os quatro saíam com a mesma estrutura — foi assim que "quem ganha e quem
// perde" apareceu em três vídeos seguidos. O deslocamento anda com o dia, então
// lotes de dias diferentes também não repetem a mesma sequência.
export function formatosDoLote(count = 1, d = new Date(), formatos) {
  const lista = formatos?.length ? formatos : FORMATOS;
  const dia = Math.floor(d.getTime() / 86400000);
  const base = (dia * Math.max(1, count)) % lista.length;
  return Array.from({ length: Math.max(1, count) }, (_, i) => lista[(base + i) % lista.length]);
}

// Mantido para quem só quer o formato do dia (um short).
export function formatoDoDia(d = new Date(), formatos) {
  return formatosDoLote(1, d, formatos)[0];
}


// Monta o schema de saída estruturada que a Claude deve preencher.
function outputToolSchema(count) {
  return {
    name: 'entregar_shorts',
    description: `Entrega exatamente ${count} ideias de shorts prontas para produção.`,
    input_schema: {
      type: 'object',
      properties: {
        shorts: {
          type: 'array',
          minItems: count,
          maxItems: count,
          items: {
            type: 'object',
            properties: {
              theme: { type: 'string', description: 'Tema central em poucas palavras.' },
              title: { type: 'string', description: 'Título do YouTube (<= 90 chars), com apelo.' },
              hook: { type: 'string', description: 'Primeira frase NARRADA, o gancho. Não repetir no script.' },
              script: { type: 'string', description: 'Roteiro da narração APÓS o hook, no formato e duração pedidos.' },
              captionKeywords: { type: 'array', items: { type: 'string' }, description: '4–8 termos p/ legenda em tela.' },
              tags: { type: 'array', items: { type: 'string' } },
              sourceLink: { type: 'string' },
              grafico: {
                type: 'object',
                description: 'SÓ no short educativo: dados para o gráfico de barras na tela.',
                properties: {
                  titulo: { type: 'string', description: 'Até 42 caracteres. Ex.: "R$ 1.000 a 10% ao ano".' },
                  quando: { type: 'string', description: 'Trecho exato da narração onde o gráfico deve aparecer.' },
                  itens: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: {
                        rotulo: { type: 'string', description: 'Até 14 caracteres. Ex.: "Ano 10".' },
                        valor: { type: 'number', description: 'Número puro, para a altura da barra.' },
                        nota: { type: 'string', description: 'Como o valor aparece. Ex.: "R$ 2.590".' },
                      },
                      required: ['rotulo', 'valor'],
                    },
                  },
                },
              },
              visual: {
                type: 'array',
                items: { type: 'string' },
                description: '4 a 6 termos de busca EM INGLÊS para o vídeo de fundo, específicos DESTE roteiro, do concreto ao geral.',
              },
              visualNoticia: {
                type: 'array',
                items: { type: 'string' },
                description: 'Até 2 nomes de PESSOA, LUGAR ou EVENTO real citados, para buscar foto licenciada. Vazio se o short não cita nenhum.',
              },
              destaques: {
                type: 'array',
                description: 'Até 3 números-chave para aparecer na tela. "quando" é o trecho EXATO da narração que dispara, "mostrar" é o texto curto exibido.',
                items: {
                  type: 'object',
                  properties: {
                    quando: { type: 'string', description: 'Trecho exato do hook ou script, copiado palavra por palavra.' },
                    mostrar: { type: 'string', description: 'Texto curto na tela, com dígitos. Ex.: "US$ 60 MIL", "▼ 2%", "R$ 52,9 mi".' },
                  },
                  required: ['quando', 'mostrar'],
                },
              },
              cta: { type: 'string', description: 'Convite curto para se inscrever no canal, escrito com as palavras DESTE roteiro. Uma frase.' },
              rationale: { type: 'string', description: 'Por que esse tema tende a performar.' },
            },
            required: ['theme', 'title', 'hook', 'script', 'tags', 'sourceLink'],
          },
        },
      },
      required: ['shorts'],
    },
  };
}

// O free tier da Groq limita ~8k tokens por minuto, então o prompt precisa ser
// enxuto. `size` permite encolher ainda mais caso a API responda 413.
function buildUserPrompt({ items, preferences, topPerformers, worstPerformers, count, niche, formats, educativo, aprendizado, ctaRate }, size = {}) {
  // Achados do loop de retroalimentação (learn.js). Entram como fato medido, não
  // como preferência: são medianas do próprio canal, já controladas por
  // duração e idade.
  const aprendido = truncate((orientacoes(aprendizado) || []).join('\n'), 600);
  const maxItems = size.maxItems ?? 15;
  const summaryLen = size.summaryLen ?? 90;
  const headlines = items
    .slice(0, maxItems)
    .map((it, i) => {
      const resumo = summaryLen > 0 ? ` — ${truncate(it.summary, summaryLen)}` : '';
      return `${i + 1}. [${it.sourceLabel}] ${it.title}${resumo} (${it.link})`;
    })
    .join('\n');

  // Tetos rígidos: o prompt precisa caber na cota da IA sempre, mesmo que um
  // arquivo de estado cresça por bug (já aconteceu: feedback de voz com 20 KB).
  const liked = truncate((preferences?.likedThemes || []).join(', '), 300) || '(nenhum ainda)';
  const disliked = truncate((preferences?.dislikedThemes || []).join(', '), 300) || '(nenhum ainda)';
  const guidance = truncate(preferences?.guidance || '', 2000) || '(sem orientação específica)';

  // Números crus em vez de um "score" opaco: a IA precisa ver a diferença entre
  // muitas views com retenção baixa e poucas views com retenção alta.
  const linha = (p) => {
    const ret = Number.isFinite(p.avgViewPct) ? `, ${p.avgViewPct}% de retenção` : '';
    return `- "${truncate(p.title, 70)}" → ${p.views ?? 0} views, ${p.likes ?? 0} likes${ret} (tema: ${truncate(p.theme || '?', 40)})`;
  };
  const melhores = (topPerformers || []).slice(0, 5).map(linha).join('\n') || '(sem histórico ainda)';
  const piores = (worstPerformers || []).slice(0, 4).map(linha).join('\n') || '(sem histórico ainda)';

  // O short educativo tem estrutura propria: nao consome um formato do rodizio,
  // senao o lote perde um formato e o registro de A/B fica com o rotulo errado.
  const fs_ = formatosDoLote(Math.max(1, count - (educativo ? 1 : 0)), new Date(), formats);
  const offset = educativo ? 2 : 1;

  return `NICHO DO CANAL: ${niche}

MANCHETES ATUAIS DISPONÍVEIS:
${headlines}

ORIENTAÇÃO/ESTILO DO USUÁRIO:
${guidance}

TEMAS QUE O USUÁRIO GOSTA: ${liked}
TEMAS QUE O USUÁRIO NÃO QUER: ${disliked}

O QUE FUNCIONOU (mire no tipo de assunto, não copie a forma):
${melhores}

O QUE NÃO FUNCIONOU (não repita esse tipo de assunto):
${piores}
${aprendido ? `\nMEDIDO NO PRÓPRIO CANAL (vale mais que palpite — siga):\n${aprendido}\n` : ''}
Retenção é o que decide se o YouTube distribui: um vídeo com muitas views e
retenção baixa performou pior do que parece.

${
  educativo
    ? `SHORT 1 — EDUCATIVO, não notícia. Tema: "${educativo.title}"
Pergunta a responder: ${educativo.summary}
Explique o mecanismo de forma simples, com UM exemplo numérico concreto, como se
explicasse a um amigo que não é do mercado. Sem jargão, sem recomendar
investimento. O sourceLink deste short é exatamente "${educativo.link}".
O "title" NÃO pode ser só o nome do conceito ("${educativo.title}" sozinho não
serve): escreva uma pergunta ou uma promessa concreta, de preferência com o
número do exemplo. Ex.: "Por que o banco te paga 2% e cobra 12%?".
Preencha "grafico" com a comparação que ILUSTRA o exemplo, 2 a 4 barras, nesta
forma — os valores entre < > são os do SEU exemplo, não copie nada daqui:
  {"titulo":"<o que as barras comparam, até 42 caracteres>",
   "quando":"<trecho exato da sua narração onde o gráfico deve entrar>",
   "itens":[{"rotulo":"<nome curto da barra>","valor":<NÚMERO sem aspas, define a altura>,"nota":"<como o valor aparece na tela>"},
            {"rotulo":"<nome curto da barra>","valor":<NÚMERO sem aspas>,"nota":"<como aparece na tela>"}]}
Neste short as barras devem comparar ${(educativo.conceito?.grafico?.itens || []).join(' x ')}${educativo.conceito?.grafico?.titulo ? `, algo como "${educativo.conceito.grafico.titulo}"` : ''} — com os números DO SEU
exemplo, os mesmos que você falar no "script". Item sem número não é desenhado,
e gráfico que não bate com o texto é pior que gráfico nenhum.
Em "nota", abrevie como se lê: "mil" é mil e "mi" é milhão — seis mil reais é
"R$ 6 mil", nunca "R$ 6 mi".
Em "quando", o trecho da narração onde o gráfico deve entrar.
Os formatos abaixo valem para os shorts 2 em diante.

`
    : ''
}FORMATO DE CADA SHORT — um formato por short, na ordem. NÃO use o mesmo formato
em dois shorts deste lote:
${fs_
  .map(
    (f, i) =>
      `Short ${i + offset} — "${f.nome}": ${f.estrutura} Duração: ${f.duracao}, ou seja NO MÁXIMO ${palavrasPara(f.duracao, ctaRate)} palavras no "script". ${f.fecho}`
  )
  .join('\n')}
A narração roda a ~2,2 palavras por segundo e ainda entra uma chamada no fim,
então o limite de palavras acima é RÍGIDO: passar dele estoura a duração do
short, e short curto rende muito mais. Conte as palavras antes de entregar.
Varie o comprimento das frases e o ritmo entre eles.

Selecione os ${count} melhores temas dentre as manchetes acima (evite os indesejados)
e entregue os shorts via a ferramenta 'entregar_shorts'.`;
}

async function generateWithClaude({ items, preferences, topPerformers, count, niche, llm, prompt, formats, educativo, aprendizado, ctaRate }) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  const tool = outputToolSchema(count);

  const resp = await client.messages.create({
    model: llm?.anthropicModel || llm?.model || 'claude-opus-4-8',
    max_tokens: 4000,
    system: systemPrompt({ prompt }),
    tools: [tool],
    tool_choice: { type: 'tool', name: tool.name },
    messages: [{ role: 'user', content: buildUserPrompt({ items, preferences, topPerformers, count, niche, formats, educativo, aprendizado, ctaRate }) }],
  });

  const block = resp.content.find((b) => b.type === 'tool_use');
  if (!block) throw new Error('Claude não retornou tool_use');
  return block.input.shorts;
}

// Schema de saída para o Gemini (tipos em MAIÚSCULAS, subconjunto OpenAPI).
function geminiSchema() {
  const S = { type: 'STRING' };
  return {
    type: 'OBJECT',
    properties: {
      shorts: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            theme: S, title: S, hook: S, script: S, cta: S,
            captionKeywords: { type: 'ARRAY', items: S },
            tags: { type: 'ARRAY', items: S },
            sourceLink: S, rationale: S,
          },
          required: ['theme', 'title', 'hook', 'script', 'tags', 'sourceLink'],
        },
      },
    },
    required: ['shorts'],
  };
}

const GEMINI_DEFAULT_MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash', 'gemini-2.0-flash-lite', 'gemini-1.5-flash'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Uma chamada a um modelo específico do Gemini.
async function callGemini(model, { items, preferences, topPerformers, count, niche, prompt, formats, educativo, aprendizado, ctaRate }) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
  const body = {
    system_instruction: { parts: [{ text: systemPrompt({ prompt }) }] },
    contents: [{ role: 'user', parts: [{ text: buildUserPrompt({ items, preferences, topPerformers, count, niche, formats, educativo, aprendizado, ctaRate }) }] }],
    generationConfig: { responseMimeType: 'application/json', responseSchema: geminiSchema(), temperature: 0.9, maxOutputTokens: 4096 },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const text = (data?.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
  if (!text) throw new Error('resposta vazia');
  return (JSON.parse(text).shorts || []).slice(0, count);
}

// Cada modelo do free tier tem cota diária própria; se um estourar (429),
// tentamos o próximo. Também 1 retry curto para limite por minuto.
async function generateWithGemini(opts) {
  const { llm } = opts;
  const models = llm?.geminiModels?.length
    ? llm.geminiModels
    : llm?.geminiModel
      ? [llm.geminiModel]
      : GEMINI_DEFAULT_MODELS;

  let lastErr;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const shorts = await callGemini(model, opts);
        log(`Gemini OK com modelo ${model}`);
        return shorts;
      } catch (e) {
        lastErr = e;
        if (e.status === 429 && attempt === 0) {
          await sleep(4000); // pode ser limite por minuto — tenta uma vez mais
          continue;
        }
        warn(`Gemini modelo ${model} falhou (${e.message}); tentando próximo…`);
        break;
      }
    }
  }
  throw lastErr || new Error('Gemini indisponível em todos os modelos');
}

// Groq (free tier): endpoint compatível com OpenAI, hospeda Llama 3.3 70B.
// Alternativa confiável quando o free tier do Gemini não tem quota.
// A Groq descontinua modelos com frequência (um modelo fixo quebrou silenciosamente
// por 2 meses). Por isso consultamos /models e escolhemos o melhor disponível.
let groqModelCache = null;

// Modelos que NÃO servem para gerar texto (áudio, imagem, moderação...).
const GROQ_NOT_TEXT = /whisper|tts|speech|audio|orpheus|playai|guard|embed|moderation|rerank|vision|ocr|image|diffus/i;
// Famílias conhecidas de modelos de texto — preferidas na escolha.
const GROQ_TEXT_FAMILY = /llama|gpt-oss|qwen|kimi|mixtral|mistral|gemma|deepseek|compound/i;

async function groqAvailableModels() {
  if (groqModelCache) return groqModelCache;
  const res = await fetch('https://api.groq.com/openai/v1/models', {
    headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Groq /models HTTP ${res.status}`);
  const data = await res.json();
  const ids = (data.data || []).map((m) => m.id).filter((id) => id && !GROQ_NOT_TEXT.test(id));
  // Se houver modelos de família conhecida, usa só eles: evita cair num modelo
  // de áudio/experimental que aceita a chamada mas não gera roteiro.
  const known = ids.filter((id) => GROQ_TEXT_FAMILY.test(id));
  groqModelCache = known.length ? known : ids;
  return groqModelCache;
}

// Ordena por adequação a roteiro: preferidos primeiro, depois modelos grandes.
function rankGroqModels(ids, preferred = []) {
  const score = (id) => {
    const i = preferred.indexOf(id);
    if (i !== -1) return 1000 - i;
    let s = 0;
    if (/versatile/i.test(id)) s += 50;
    if (/70b|120b|k2|maverick|large/i.test(id)) s += 40;
    if (/instruct/i.test(id)) s += 20;
    if (/instant|8b|mini|small|preview/i.test(id)) s -= 25;
    return s;
  };
  return [...ids].sort((a, b) => score(b) - score(a));
}

async function groqComplete(model, opts, size, budget) {
  const { count } = opts;
  const sys =
    systemPrompt(opts) +
    `\n\nResponda APENAS com um objeto JSON no formato ` +
    `{"shorts":[{"theme","title","hook","script","cta","visual":[],"visualNoticia":[],"grafico":null,"destaques":[{"quando","mostrar"}],"captionKeywords":[],"tags":[],"sourceLink","rationale"}]} ` +
    `contendo exatamente ${count} itens.`;
  const user = buildUserPrompt(opts, size);
  const payload = {
    model,
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: user },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.9,
    // `max_tokens` está deprecado na API da Groq e é IGNORADO por modelos de
    // raciocínio (gpt-oss): sem este campo a cota reserva o máximo do modelo e
    // a conta estoura o TPM antes da chamada sair.
    max_completion_tokens: budget,
  };
  // gpt-oss gasta tokens de saída "pensando"; no modo baixo sobra orçamento pro JSON.
  if (/gpt-oss/i.test(model)) payload.reasoning_effort = 'low';

  const approx = Math.ceil((sys.length + user.length) / 4);
  log(`Groq → ${model}: ~${approx} tokens de entrada + ${budget} de saída (~${approx + budget} na cota)`);

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    const body = (await res.text()).slice(0, 400);
    const err = new Error(`HTTP ${res.status}: ${body.slice(0, 200)}`);
    err.status = res.status;
    // A Groq diz quanto esperar, no header ou no próprio texto ("try again in 12.5s").
    const header = Number(res.headers.get('retry-after'));
    const inBody = /try again in ([\d.]+)\s*(ms|s)/i.exec(body);
    err.retryAfter = Number.isFinite(header) && header > 0
      ? header
      : inBody
        ? Number(inBody[1]) / (inBody[2].toLowerCase() === 'ms' ? 1000 : 1)
        : 0;
    // "Limit 8000, Requested 9712" — serve para saber se é cota cheia ou pedido grande.
    const quota = /Limit (\d+), Requested (\d+)/i.exec(body);
    if (quota) {
      err.limit = Number(quota[1]);
      err.requested = Number(quota[2]);
    }
    throw err;
  }
  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content || '';
  if (!text) throw new Error('resposta vazia');
  return (JSON.parse(text).shorts || []).slice(0, count);
}

async function generateWithGroq(opts) {
  const { llm, count } = opts;
  const preferred = [llm?.groqModel, ...(llm?.groqModels || [])].filter(Boolean);

  // Lista real de modelos disponíveis na conta (à prova de descontinuação).
  let candidates = [];
  try {
    candidates = rankGroqModels(await groqAvailableModels(), preferred);
  } catch (e) {
    warn(`Não foi possível listar modelos da Groq (${e.message}); usando preferidos.`);
    candidates = preferred;
  }
  if (!candidates.length) throw new Error('nenhum modelo Groq disponível');
  log(`Groq: ${candidates.length} modelos de texto; tentando ${candidates.slice(0, 2).join(', ')}`);

  const MAX_MODELS = 2;
  const MAX_WAIT = 40; // segundos

  let lastErr;
  const models = candidates.slice(0, MAX_MODELS);
  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    // Saída: 1200 tokens cobrem com folga 1 roteiro em JSON.
    // O schema cresceu (visual, visualNoticia, destaques, grafico), e 1200 tokens
    // truncavam o lote: pedindo 4 shorts vinham 2. Entrada medida com o bloco
    // educativo e 12 manchetes fica em ~3.700, logo 2.400 de saída mantém o
    // total em ~6.100, abaixo do ITPM de 7.000 e do TPM de 8.000.
    let budget = Math.min(2400, 500 * Math.max(1, count) + 500);
    let size = { maxItems: 12, summaryLen: 55 };

    for (let attempt = 1; attempt <= 4; attempt++) {
      try {
        const shorts = await groqComplete(model, opts, size, budget);
        log(`Groq OK com modelo ${model}`);
        return shorts;
      } catch (e) {
        lastErr = e;
        if (attempt === 4) {
          warn(`Groq modelo ${model} falhou (${e.message})`);
          break;
        }
        // Pedido maior que a cota inteira: esperar não resolve, tem que caber.
        // Corta primeiro a saída reservada, depois o próprio prompt.
        if (e.requested && e.limit && e.requested > e.limit) {
          const menorBudget = Math.max(500, Math.floor(budget / 2));
          if (menorBudget < budget) {
            warn(`Groq ${model}: pedido de ${e.requested} > cota de ${e.limit}; saída para ${menorBudget}.`);
            budget = menorBudget;
            continue;
          }
          if (size.maxItems > 4) {
            size = { maxItems: 4, summaryLen: 0 };
            warn(`Groq ${model}: pedido de ${e.requested} > cota de ${e.limit}; prompt para 4 manchetes sem resumo.`);
            continue;
          }
        }
        if (e.status === 413 || e.status === 429) {
          const wait = Math.min(Math.max(e.retryAfter || 20, 5), MAX_WAIT);
          warn(`Groq ${model}: cota por minuto cheia; aguardando ${Math.round(wait)}s…`);
          await sleep(wait * 1000);
          continue;
        }
        warn(`Groq modelo ${model} falhou (${e.message})`);
        break;
      }
    }
    // Pausa antes de trocar de modelo: a cota de tokens/min é da conta, não do modelo.
    if (i < models.length - 1) await sleep(15000);
  }
  throw lastErr || new Error('Groq indisponível');
}

// O prompt pede para não nomear o formato no título, e o modelo obedece na
// maioria das vezes — mas não sempre: "Linha do tempo rápida da alta do IPCA-15"
// passou duas vezes. Com o canal em modo automático isso vai ao ar sem revisão,
// então aqui a remoção é determinística.
//
// Trata os dois casos claramente ruins: o nome como PREFIXO do título e como
// SUFIXO depois de dois-pontos. Um nome no meio da frase ("Regulação de cripto:
// quem sai ganhando e quem perde?") é deixado em paz, porque ali virou
// português natural e reescrever faria mais mal que bem.
const escapeRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Andaime do formato no título: "Mito: X – Realidade: Y", "Antes: X – Depois: Y",
// "Passo 1: ... Passo 2: ...". A regra no prompt reduziu, mas não resolveu —
// dois shorts foram publicados assim em 10/12. O segundo termo é o que carrega
// a notícia, então é ele que vira o título.
const ANDAIMES = [
  /^\s*mito\s*:.*?[–—\-|.]\s*realidade\s*:\s*(.+)$/i,
  /^\s*antes\s*:.*?[–—\-|.]\s*depois\s*:\s*(.+)$/i,
  /^\s*passo\s*1\s*:.*?[–—\-|.]\s*passo\s*2\s*:\s*(.+)$/i,
];

function tiraAndaime(t) {
  for (const re of ANDAIMES) {
    const m = t.match(re);
    // Sobra curta demais não é título: melhor manter o original.
    if (m && m[1].trim().length >= 15) return m[1].trim();
  }
  return t;
}

export function limparTitulo(titulo, formatos) {
  const lista = (formatos?.length ? formatos : FORMATOS).map((f) => f.nome).filter(Boolean);
  const original = String(titulo || '').trim();
  // Tirar o andaime já produz um título válido: ele passa a ser a base, e é
  // para ele que os cortes abaixo desistem — não para o original com "Mito:".
  const base = tiraAndaime(original);
  let t = base;
  for (const nome of lista) {
    const n = escapeRe(nome);
    const prefixo = new RegExp(`^${n}\\s*(?::|[-—,]|d[aeo]s?|da|do|de|na|no|em)?\\s*`, 'i');
    const sufixo = new RegExp(`\\s*[:\\-—]\\s*${n}\\s*\\??\\s*$`, 'i');
    if (sufixo.test(t)) { t = t.replace(sufixo, ''); break; }
    if (prefixo.test(t)) { t = t.replace(prefixo, ''); break; }
  }
  t = t.replace(/^[\s:,\-—]+/, '').trim();
  if (!t) return base;
  // Se o que sobrou começa por conectivo, o corte deixou a frase manca
  // ("Quem ganha e quem perde com a alta do Bitcoin" → "Com a alta do Bitcoin").
  // Nesse caso o título original é melhor: desiste.
  if (/^(com|de|da|do|das|dos|em|na|no|nas|nos|para|por|sobre|ap[óo]s|entre|e|ou|que|a|o|as|os)\b/i.test(t)) {
    return base.charAt(0).toUpperCase() + base.slice(1);
  }
  const limpo = t.charAt(0).toUpperCase() + t.slice(1);
  if (limpo !== original) warn(`Título tinha o molde do formato; ajustado para "${limpo}"`);
  return limpo;
}

// Fallback sem IA: transforma manchetes diretamente em drafts simples.
function generateMock({ items, count }) {
  const picked = items.slice(0, count);
  return picked.map((it) => ({
    theme: truncate(it.title, 60),
    title: truncate(it.title, 90),
    hook: `Você viu isso? ${truncate(it.title, 80)}`,
    script: `${it.title}. ${truncate(it.summary, 220)} Isso importa porque afeta o dia a dia de muita gente. O que você acha disso? Comente aqui embaixo!`,
    captionKeywords: it.title.split(/\s+/).filter((w) => w.length > 4).slice(0, 6),
    tags: ['atualidades', 'noticias', 'brasil', 'shorts'],
    sourceLink: it.link,
    rationale: '[mock] gerado sem IA — configure GEMINI_API_KEY para roteiros reais e gratuitos.',
  }));
}

// Escolhe o provedor de IA: config.llm.provider (ou 'auto') + chaves disponíveis.
// Groq vem primeiro no 'auto' por ser o free tier mais confiável.
function pickProvider(llm) {
  const p = llm?.provider || 'auto';
  if (p !== 'auto') return p;
  if (process.env.GROQ_API_KEY) return 'groq';
  if (process.env.GEMINI_API_KEY) return 'gemini';
  if (process.env.ANTHROPIC_API_KEY) return 'anthropic';
  return 'mock';
}

const RUNNERS = { groq: generateWithGroq, gemini: generateWithGemini, anthropic: generateWithClaude };
const LABELS = { groq: 'Groq (grátis)', gemini: 'Gemini (grátis)', anthropic: 'Claude API' };

export async function generateShorts(opts) {
  const { items, llm } = opts;
  if (!items?.length) {
    warn('Nenhum item de notícia disponível — nada a gerar.');
    return [];
  }
  // Por padrão NÃO caímos no mock: publicar roteiro de template é pior que
  // não publicar nada (e mascara falhas silenciosas da IA por semanas).
  const allowMock = llm?.allowMockFallback === true;
  // Marca o provedor, tira o nome do formato do título se o modelo o repetiu, e
  // REGISTRA qual formato foi pedido para cada short.
  //
  // Sem esse registro não havia atribuição possível: dava para ver que um vídeo
  // foi bem, não POR QUE. O prompt pede "Short 1 — formato X" na ordem, então a
  // posição na resposta identifica o formato. É aproximado (o modelo pode
  // reordenar), mas é o melhor sinal disponível e muito melhor que nada.
  const temEdu = Boolean(opts.educativo);
  const atribuidos = formatosDoLote(Math.max(1, (opts.count || 1) - (temEdu ? 1 : 0)), new Date(), opts.formats);
  const tag = (drafts, aiProvider) =>
    drafts.map((d, i) => {
      // O short 1 é o educativo quando há um: ele não recebe formato do rodízio.
      const f = temEdu ? (i === 0 ? null : atribuidos[i - 1]) : atribuidos[i];
      return {
        ...d,
        aiProvider,
        title: limparTitulo(d.title, opts.formats),
        formato: temEdu && i === 0 ? 'educativo' : f?.nome || null,
        duracaoPedida: f?.duracao || null,
      };
    });

  const provider = pickProvider(llm);
  if (RUNNERS[provider]) {
    try {
      log(`Gerando shorts com ${LABELS[provider]}…`);
      return tag(await RUNNERS[provider](opts), provider);
    } catch (err) {
      warn(`FALHA no provedor "${provider}": ${err.message}`);
      if (!allowMock) {
        warn('Gerador mock desabilitado (llm.allowMockFallback=false) — nenhum short será gerado neste ciclo.');
        return [];
      }
      warn('Usando fallback mock (qualidade baixa).');
      return tag(generateMock(opts), 'mock');
    }
  }
  if (!allowMock) {
    warn('Sem chave de IA (GROQ/GEMINI/ANTHROPIC) — nenhum short será gerado. Configure uma chave.');
    return [];
  }
  log('Sem chave de IA — usando gerador mock.');
  return tag(generateMock(opts), 'mock');
}

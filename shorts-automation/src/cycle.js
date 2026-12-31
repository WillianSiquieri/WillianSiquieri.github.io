// Ciclo de geração (roda 1x/dia via GitHub Actions, ou manualmente).
//
// Passos:
//   1. Respeita o modo (paused | approval | auto).
//   2. Atualiza analytics dos vídeos já publicados (best-effort).
//   3. Coleta manchetes das fontes habilitadas.
//   4. Remove temas já usados.
//   5. Gera N drafts com IA, guiada por preferências + top performers.
//   6. Monta o vídeo de cada draft (se ffmpeg disponível).
//   7. Em modo 'approval': faz upload como NÃO LISTADO (preview) e deixa para aprovar.
//      Em modo 'auto': marca para publicação pública imediata.
//   8. Grava tudo em data/queue.json.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from './util.js';
import * as store from './state/store.js';
import { collectItems } from './sources/index.js';
import { generateShorts } from './ai/generate.js';
import { assembleVideo } from './video/assemble.js';
import { uploadShort, youtubeReady } from './youtube/upload.js';
import { refreshAnalytics, topPerformers, worstPerformers } from './youtube/analytics.js';
import { log, warn, makeId, argFlag, collapseRepeats } from './util.js';
import { proximoConceito } from './sources/educativo.js';
import { ajustes } from './learn.js';

// Dia no fuso do público (não UTC): a cota diária tem que virar à meia-noite de
// Brasília, senão um ciclo das 22h e outro das 00h30 contariam como dias
// diferentes para o runner e como o mesmo dia para quem assiste.
const diaSP = (d) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// A IA às vezes INVENTA o sourceLink em vez de copiar o do item escolhido (no
// canal bíblico ela devolveu URLs do biblegateway no lugar de "biblia:noe-arca").
// Isso quebra duas coisas de uma vez: os termos visuais curados não são achados,
// e a deduplicação — que casa por sourceLink — deixa o mesmo tema voltar.
// Então o item é reconciliado por link, depois por título, e o sourceLink
// gravado passa a ser o do item de verdade, não o que o modelo escreveu.
const normTxt = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

function resolveItem(draft, items) {
  if (draft.sourceLink) {
    const porLink = items.find((it) => it.link === draft.sourceLink);
    if (porLink) return porLink;
  }
  const t = normTxt(draft.title);
  const tema = normTxt(draft.theme);
  if (!t && !tema) return null;
  return (
    items.find((it) => normTxt(it.title) === t || normTxt(it.title) === tema) ||
    items.find((it) => {
      const n = normTxt(it.title);
      return n.length > 6 && (t.includes(n) || tema.includes(n));
    }) ||
    null
  );
}

function usedKeys(queue, published) {
  const keys = new Set();
  for (const d of [...queue, ...published]) {
    if (d.sourceLink) keys.add(d.sourceLink);
    if (d.theme) keys.add(d.theme.toLowerCase());
  }
  return keys;
}

// Deriva as preferências efetivas combinando settings + feedback recente.
function effectivePreferences(settings, feedback) {
  const p = settings.preferences || {};
  // collapseRepeats defende o prompt: um feedback ditado por voz já chegou com
  // 20 KB de texto em escada e estourou a cota de tokens da IA.
  const recent = feedback
    .slice(-8)
    .map((f) => collapseRepeats(f.text, 400))
    .filter((t) => t)
    .map((t) => `- ${t}`)
    .join('\n');
  return {
    ...p,
    guidance: [p.guidance, recent && `Feedback recente do usuário:\n${recent}`].filter(Boolean).join('\n\n'),
  };
}

async function main() {
  const [config, settings, queue, published, feedback, aprendizado] = await Promise.all([
    store.config(),
    store.settings(),
    store.queue(),
    store.published(),
    store.feedback(),
    store.aprendizado(),
  ]);

  // Loop de retroalimentação: o que o modelo controla vai como orientação no
  // prompt; o que só o pipeline controla é aplicado aqui, na config do ciclo.
  const ajuste = ajustes(aprendizado, config);
  if (ajuste.educativoRate != null) {
    log(`Aprendizado: taxa de educativo ${config.educativo?.rate ?? 0.25} -> ${ajuste.educativoRate}.`);
    config.educativo = { ...(config.educativo || {}), rate: ajuste.educativoRate };
  }
  if (ajuste.ctaRate != null) {
    log(`Aprendizado: taxa de CTA ${config.cta?.subscribeRate ?? 0.4} -> ${ajuste.ctaRate}.`);
    config.cta = { ...(config.cta || {}), subscribeRate: ajuste.ctaRate };
  }

  if (settings.mode === 'paused' && !argFlag('force')) {
    log('Modo pausado — nada a gerar. (use --force para ignorar)');
    return;
  }

  // O agendamento do GitHub Actions é "melhor esforço": a execução diária saiu
  // em horas completamente diferentes (00:47, 09:55, 14:17, 22:54) e nos dias
  // 09 e 10/12 simplesmente não saiu. Por isso o workflow tenta mais de uma vez
  // por dia — e esta trava é o que impede a segunda tentativa de dobrar a cota
  // quando a primeira funcionou.
  const cota = Number(argFlag('count', settings.shortsPerDay || 2));
  const hoje = diaSP(new Date());
  const feitosHoje = [...queue, ...published].filter(
    (e) => e.createdAt && diaSP(new Date(e.createdAt)) === hoje
  ).length;
  if (!argFlag('force') && feitosHoje >= cota) {
    log(`Cota do dia já cumprida: ${feitosHoje}/${cota} short(s) em ${hoje}. (use --force para ignorar)`);
    return;
  }

  // Analytics primeiro, para orientar a geração.
  try {
    await refreshAnalytics();
  } catch (e) {
    warn('Analytics falhou:', e.message);
  }
  const performers = await topPerformers(5);
  const piores = await worstPerformers(4);

  // Coleta e deduplicação.
  const items = await collectItems(config.sources || []);
  const used = usedKeys(queue, published);
  const fresh = items.filter((it) => it.link && !used.has(it.link));
  log(`${items.length} itens coletados, ${fresh.length} inéditos.`);

  // Só gera o que falta para a cota, para a segunda tentativa do dia completar
  // um lote parcial em vez de repetir o lote inteiro.
  const count = argFlag('force') ? cota : Math.max(1, cota - feitosHoje);
  if (feitosHoje && !argFlag('force')) log(`${feitosHoje}/${cota} short(s) já feitos hoje; gerando os ${count} restantes.`);

  // Um short educativo por lote, quando a cadência permite. Notícia depende de
  // o dia render manchete boa; explicação de mecanismo não envelhece e aceita
  // gráfico na tela. A escolha é determinística (não fica a cargo da IA, que
  // foi instruída a priorizar política e nunca escolheria o educativo).
  const taxaEdu = config.educativo?.rate ?? 0.25;
  const vagasEdu = Math.min(count, Math.round(count * taxaEdu));
  const educativo =
    vagasEdu > 0 ? proximoConceito(usedKeys(queue, published)) : null;
  if (educativo) log(`Lote inclui 1 short educativo: ${educativo.title}`);
  // O item educativo entra na lista para o resolveItem casar o draft com ele e
  // herdar os termos visuais e o link de deduplicação.
  const paraGerar = educativo ? [educativo, ...fresh] : fresh;
  const drafts = await generateShorts({
    items: paraGerar,
    preferences: effectivePreferences(settings, feedback),
    topPerformers: performers,
    worstPerformers: piores,
    count,
    niche: config.niche,
    llm: config.llm,
    prompt: config.prompt,
    formats: config.formats,
    educativo,
    // Achados do loop de retroalimentação, medidos no próprio canal.
    aprendizado,
    // Entra no orçamento de palavras: o CTA acrescenta ~7,7s de áudio.
    ctaRate: config.cta?.subscribeRate ?? 0.4,
  });
  log(`${drafts.length} drafts gerados.`);

  const workDir = await mkdtemp(join(tmpdir(), 'shorts-'));
  const previewDir = store.previewsDir(); // por canal: data/previews ou data/<canal>/previews
  const mock = Boolean(argFlag('mock'));
  const now = new Date().toISOString();
  const newEntries = [];
  const descartados = [];

  for (const d of drafts) {
    const id = makeId();
    const origem = resolveItem(d, paraGerar);
    if (!origem) warn(`Draft "${d.title}" não casou com nenhum item da fonte — sem termos visuais e sem dedup confiável.`);
    const entry = {
      id,
      status: 'draft',
      createdAt: now,
      theme: d.theme,
      title: d.title,
      hook: d.hook,
      script: d.script,
      cta: d.cta || '',
      destaques: Array.isArray(d.destaques) ? d.destaques.slice(0, 3) : [],
      visualNoticia: Array.isArray(d.visualNoticia) ? d.visualNoticia.slice(0, 2) : [],
      grafico: d.grafico && Array.isArray(d.grafico.itens) ? d.grafico : null,
      educativo: Boolean(origem?.conceito),
      // Termos visuais curados da fonte (catálogo bíblico), quando houver:
      // o b-roll prefere estes ao mapa de palavras-chave.
      // Prioridade: termos curados da fonte (catálogo bíblico) > termos que a IA
      // escreveu para ESTE roteiro > mapa de palavras-chave no broll.js.
      // O mapa é coarse e era a causa de vídeo que não casava com o texto.
      visual: origem?.visual || (Array.isArray(d.visual) && d.visual.length ? d.visual.slice(0, 6) : undefined),
      tags: d.tags || [],
      captionKeywords: d.captionKeywords || [],
      sourceLink: origem?.link || d.sourceLink,
      rationale: d.rationale,
      aiProvider: d.aiProvider || 'desconhecido',
      // Variáveis do experimento, para atribuir causa depois.
      formato: d.formato || null,
      duracaoPedida: d.duracaoPedida || null,
      video: { rendered: false },
    };

    // Canário: já aconteceu duas vezes de a IA preencher um campo novo (hook,
    // depois cta) e este mapeamento descartá-lo em silêncio — o recurso parecia
    // implementado e não chegava ao vídeo. Avisa em vez de perder de novo.
    const perdidos = Object.keys(d).filter((k) => d[k] != null && d[k] !== '' && !(k in entry));
    if (perdidos.length) warn(`Campos da IA ignorados no draft ${id}: ${perdidos.join(', ')} — mapear em cycle.js.`);

    if (!mock) {
      const asm = await assembleVideo(entry, { config, workDir, previewDir });
      // Montagem abortada (ex.: TTS fora do ar) → não entra na fila. Um short sem
      // voz não é revisável, e deixá-lo passar foi o que encheu o canal de vídeos
      // mudos por dias com o run verde.
      if (!asm.rendered && asm.reason) {
        warn(`Short ${id} descartado na montagem (${asm.reason}).`);
        descartados.push(`${id}: ${asm.reason}`);
        continue;
      }
      // A duração pedida nunca era conferida depois, e por isso 60-75% dos
      // shorts estouravam a própria faixa em silêncio por semanas. Agora o
      // estouro aparece no log do run.
      const teto = Math.max(...(String(entry.duracaoPedida || '').match(/\d+/g) || [0]).map(Number));
      if (teto && asm.durationSec > teto) {
        warn(
          `Short ${id} saiu com ${asm.durationSec}s, acima dos ${teto}s pedidos (${entry.duracaoPedida}) — ` +
            `roteiro de ${String(entry.script || '').trim().split(/\s+/).length} palavras.`
        );
      }

      // Guarda voz/ritmo/cortes: serve para o painel e para correlacionar
      // depois qual combinação de voz e formato retém mais.
      entry.video = {
        rendered: asm.rendered, durationSec: asm.durationSec, previewFile: asm.previewFile || null,
        ttsProvider: asm.ttsProvider, ttsVoice: asm.ttsVoice || null, ttsRate: asm.ttsRate || null,
        comCta: asm.comCta ?? null,
        creditos: asm.creditos || [],
        brollClips: asm.brollClips ?? null, cortes: asm.cortes ?? null,
      };

      // Upload de preview (não listado) quando há vídeo e credenciais.
      if (asm.rendered && youtubeReady() && !argFlag('no-upload')) {
        try {
          const privacy = settings.mode === 'auto' ? 'public' : 'unlisted';
          const up = await uploadShort(entry, asm.videoPath, {
            privacyStatus: privacy,
            categoryId: config.video?.categoryId,
            // Só barra quando o nome esperado está declarado na config. Sem isso,
            // apenas registra o canal no log: usar channelName como padrão
            // quebraria um canal cujo nome no YouTube seja diferente do da config.
            expectedChannel: config.youtube?.expectedChannel || null,
          });
          if (up) {
            entry.youtubeId = up.youtubeId;
            entry.previewUrl = up.url;
            entry.privacyStatus = privacy;
            if (settings.mode === 'auto') {
              entry.status = 'published';
              entry.publishedAt = now;
            }
          }
        } catch (e) {
          warn(`Upload de preview falhou (${id}):`, e.message);
        }
      }
    }
    newEntries.push(entry);
  }

  // Vídeos publicados automaticamente migram para published.json.
  const publishedNow = newEntries.filter((e) => e.status === 'published');
  const stillDraft = newEntries.filter((e) => e.status !== 'published');

  // Ciclo de teste (--no-upload) NÃO entra na fila de aprovação: sem upload não
  // há vídeo no YouTube, então aprovar pelo painel criaria entrada publicada sem
  // vídeo. Isso já aconteceu: 14 drafts de teste ficaram na fila parecendo
  // pendentes, e um deles aprovado virou entrada fantasma em published.json.
  if (argFlag('no-upload')) {
    const antigos = await store.testes();
    await store.saveTestes([...antigos, ...stillDraft].slice(-30));
    log(`Teste: ${stillDraft.length} short(s) em data/testes.json — fora da fila de aprovação.`);
  } else {
    await store.saveQueue([...queue, ...stillDraft]);
  }
  if (publishedNow.length) {
    await store.savePublished([...published, ...publishedNow.map((e) => ({ ...e, views: 0, likes: 0, comments: 0, score: 0 }))]);
  }

  log(`Ciclo concluído: ${stillDraft.length} em fila, ${publishedNow.length} publicados automaticamente.`);

  // Havia notícias disponíveis mas nada foi gerado → a IA falhou.
  // Sai com erro para o workflow ficar VERMELHO e a falha não passar despercebida
  // (foi exatamente assim que o Groq quebrou por 2 meses sem ninguém notar).
  if (fresh.length > 0 && drafts.length === 0) {
    warn('ALERTA: havia notícias disponíveis mas nenhum short foi gerado — verifique a chave/modelo da IA.');
    process.exitCode = 1;
  }

  // Roteiro pronto que não virou vídeo também é falha: vermelho no workflow.
  if (descartados.length) {
    warn(`ALERTA: ${descartados.length} short(s) descartados na montagem:\n  - ${descartados.join('\n  - ')}`);
    process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

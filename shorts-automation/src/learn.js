// Loop de retroalimentação: lê o que já foi publicado, compara as variáveis que
// o pipeline registra e devolve achados que entram no prompt da geração.
//
// O risco deste tipo de loop não é não achar nada — é achar coisa errada e se
// convencer dela. Três armadilhas apareceram nos dados reais e viraram guarda:
//
// 1) CONFUNDIDOR. Cru, "sem CTA" parecia bem melhor que "com CTA" (15 x 10
//    views). Mas o CTA alonga o vídeo, e vídeo longo rende menos: controlando a
//    duração a conclusão INVERTE (18 x 12 na faixa de 31-40s). Por isso toda
//    comparação que não seja a de duração roda DENTRO de cada faixa de duração.
//
// 2) IDADE. Vídeo antigo teve mais tempo para acumular view. Um achado só vale
//    se o braço vencedor não for também o mais velho.
//
// 3) AMOSTRA. Com n=3 por braço dá para "provar" qualquer coisa. Tem mínimo de
//    amostra e mínimo de efeito; sem os dois, o achado é descartado.
import * as store from './state/store.js';
import { log, warn } from './util.js';

// Exigências para um achado ser levado a sério. Conservador de propósito: o
// custo de ignorar um achado verdadeiro é perder uma melhoria; o de aceitar um
// falso é o canal inteiro andar para trás e o loop reforçar o erro.
export const REGRAS = {
  minTotal: 25, // publicados maduros para a análise começar
  minPorBraco: 8, // amostra mínima em cada lado da comparação
  efeitoMin: 1.5, // melhor/pior precisa ser pelo menos isto
  idadeMinDias: 3, // abaixo disso o vídeo ainda não acumulou views
  toleranciaIdade: 1.3, // vencedor não pode ser >30% mais velho que o perdedor
  maxAchados: 3, // quantos entram no prompt (TPM é limitada)
};

const mediana = (v) => {
  const s = v.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const idadeDias = (e) => {
  const t = new Date(e.publishedAt || e.createdAt).getTime();
  return Number.isFinite(t) ? (Date.now() - t) / 86400000 : 0;
};

export const faixaDuracao = (s) => (s == null ? null : s <= 30 ? 'até 30s' : s <= 40 ? '31-40s' : '41s+');

// As variáveis que o pipeline registra e que dá para mudar na geração.
const VARIAVEIS = [
  { id: 'duracao', rotulo: 'duração do short', valor: (e) => faixaDuracao(e.video?.durationSec), global: true },
  { id: 'formato', rotulo: 'formato do roteiro', valor: (e) => e.formato || null },
  { id: 'cta', rotulo: 'convite para se inscrever', valor: (e) => (e.video?.comCta == null ? null : e.video.comCta ? 'com CTA' : 'sem CTA') },
  { id: 'voz', rotulo: 'voz da narração', valor: (e) => e.video?.ttsVoice || null },
  { id: 'educativo', rotulo: 'conteúdo educativo', valor: (e) => (e.educativo == null ? null : e.educativo ? 'educativo' : 'notícia') },
  {
    id: 'numeros',
    rotulo: 'números destacados na tela',
    valor: (e) => (e.destaques == null ? null : e.destaques.length ? `${Math.min(e.destaques.length, 3)} na tela` : 'nenhum'),
  },
];

// Compara os braços de uma variável dentro de um conjunto já homogêneo.
function compararBracos(itens, valor) {
  const braços = new Map();
  for (const e of itens) {
    const k = valor(e);
    if (k == null) continue;
    if (!braços.has(k)) braços.set(k, []);
    braços.get(k).push(e);
  }
  const linhas = [...braços.entries()]
    .filter(([, v]) => v.length >= REGRAS.minPorBraco)
    .map(([k, v]) => ({
      braco: k,
      n: v.length,
      views: mediana(v.map((e) => e.views)),
      retencao: mediana(v.map((e) => e.avgViewPct)),
      idade: mediana(v.map((e) => idadeDias(e))),
    }))
    .filter((l) => l.views != null)
    .sort((a, b) => b.views - a.views);
  return linhas.length >= 2 ? linhas : null;
}

/**
 * Analisa o histórico e devolve os achados que passam nas três guardas.
 */
export function analisar(publicados) {
  const maduros = (publicados || []).filter(
    (e) => e.status === 'published' && e.views != null && idadeDias(e) >= REGRAS.idadeMinDias
  );
  const base = { geradoEm: new Date().toISOString(), amostra: maduros.length, achados: [], descartados: [] };
  if (maduros.length < REGRAS.minTotal) {
    base.motivo = `amostra de ${maduros.length} publicados; o mínimo é ${REGRAS.minTotal}.`;
    return base;
  }

  for (const v of VARIAVEIS) {
    // Fora a própria duração, tudo é comparado DENTRO de uma faixa de duração:
    // sem isso o efeito da duração vaza para todas as outras variáveis.
    const conjuntos = v.global
      ? [{ contexto: null, itens: maduros }]
      : [...new Set(maduros.map((e) => faixaDuracao(e.video?.durationSec)).filter(Boolean))].map((f) => ({
          contexto: f,
          itens: maduros.filter((e) => faixaDuracao(e.video?.durationSec) === f),
        }));

    // A estratificação por duração protege do confundidor mas custa amostra:
    // com 4 shorts/dia cada faixa fica pequena e o achado morre no mínimo de
    // amostra. Foi o que aconteceu com "educativo" — pior em TODAS as faixas
    // (13x27,5 / 8x16 / 6,5x7,5) e invisível ao loop, porque por faixa a
    // amostra era 5, 9 e 4.
    //
    // Quando os braços já estão equilibrados em duração, não há o que
    // controlar, e aí a comparação global é legítima — e tem a amostra inteira.
    if (!v.global) {
      const equilibrado = (() => {
        const braços = new Map();
        for (const e of maduros) {
          const k = v.valor(e);
          if (k == null || e.video?.durationSec == null) continue;
          if (!braços.has(k)) braços.set(k, []);
          braços.get(k).push(e.video.durationSec);
        }
        const durs = [...braços.values()].filter((d) => d.length >= REGRAS.minPorBraco).map((d) => mediana(d));
        if (durs.length < 2) return false;
        // Nenhuma faixa de duração desequilibrada entre os braços: no máximo
        // 15% de diferença entre a maior e a menor duração mediana.
        return Math.max(...durs) / Math.min(...durs) <= 1.15;
      })();
      if (equilibrado) conjuntos.unshift({ contexto: null, itens: maduros, equilibrado: true });
    }

    let melhorAchado = null;
    let teveComparacao = false;
    for (const { contexto, itens } of conjuntos) {
      const linhas = compararBracos(itens, v.valor);
      if (!linhas) continue;
      teveComparacao = true;
      const top = linhas[0];
      const fim = linhas[linhas.length - 1];
      const razao = fim.views > 0 ? top.views / fim.views : top.views > 0 ? Infinity : 1;

      if (razao < REGRAS.efeitoMin) {
        base.descartados.push(`${v.id}${contexto ? ` (${contexto})` : ''}: efeito fraco (${razao.toFixed(2)}x)`);
        continue;
      }
      // O vencedor pode estar ganhando só por ser mais antigo.
      if (fim.idade > 0 && top.idade / fim.idade > REGRAS.toleranciaIdade) {
        base.descartados.push(
          `${v.id}${contexto ? ` (${contexto})` : ''}: vencedor é ${(top.idade / fim.idade).toFixed(1)}x mais velho — pode ser só tempo de exibição`
        );
        continue;
      }
      if (!melhorAchado || razao > melhorAchado.razao) {
        melhorAchado = { variavel: v.id, rotulo: v.rotulo, contexto, melhor: top, pior: fim, razao, linhas };
      }
    }
    if (melhorAchado) base.achados.push(melhorAchado);
    // Sem isto, variável sem amostra some em silêncio e dá a impressão de que
    // o loop já avaliou tudo.
    else if (!teveComparacao) base.descartados.push(`${v.id}: ainda não há ${REGRAS.minPorBraco} shorts em dois braços para comparar`);
  }

  base.achados.sort((a, b) => b.razao - a.razao);
  return base;
}

/**
 * Converte os achados em linhas de orientação para o prompt da geração.
 * Só texto curto: o prompt tem teto de tokens.
 */
export function orientacoes(aprendizado) {
  return (aprendizado?.achados || []).slice(0, REGRAS.maxAchados).map((a) => {
    const ctx = a.contexto ? ` (medido entre shorts de ${a.contexto})` : '';
    return (
      `- ${a.rotulo}: "${a.melhor.braco}" rende ${a.razao.toFixed(1)}x mais views que "${a.pior.braco}"` +
      ` (${a.melhor.views} x ${a.pior.views}, n=${a.melhor.n} e ${a.pior.n})${ctx}. Prefira "${a.melhor.braco}".`
    );
  });
}

/**
 * Ajustes que o loop aplica SOZINHO na config do ciclo.
 *
 * Só entra aqui o que o modelo não controla — voz, CTA e afins são decididos
 * pelo pipeline, então mandá-los no prompt não mudaria nada. O resto continua
 * como orientação no prompt.
 *
 * Todo ajuste é um passo pequeno e com piso e teto. Zerar ou saturar um braço
 * seria o fim do loop: sem amostra dos dois lados ele congela no que acreditou
 * primeiro e nunca mais consegue se corrigir — inclusive se tiver errado.
 */
export function ajustes(aprendizado, config) {
  const out = {};
  const edu = (aprendizado?.achados || []).find((a) => a.variavel === 'educativo');
  if (edu) {
    const atual = config?.educativo?.rate ?? 0.25;
    const passo = edu.melhor.braco === 'educativo' ? 0.05 : -0.05;
    // Piso de 0,10 e não 0: o conteúdo educativo foi pedido explicitamente, e
    // o loop pode ajustar a dose, não extinguir a ideia. Teto de 0,35 para o
    // canal não virar só aula.
    const alvo = Math.min(0.35, Math.max(0.1, Number((atual + passo).toFixed(2))));
    if (alvo !== atual) out.educativoRate = alvo;
  }

  const cta = (aprendizado?.achados || []).find((a) => a.variavel === 'cta');
  if (cta) {
    const atual = config?.cta?.subscribeRate ?? 0.4;
    const passo = cta.melhor.braco === 'com CTA' ? 0.1 : -0.1;
    const alvo = Math.min(0.75, Math.max(0.25, Number((atual + passo).toFixed(2))));
    if (alvo !== atual) out.ctaRate = alvo;
  }
  return out;
}

/**
 * Roda a análise e grava data/aprendizado.json. Não decide nada sozinho além
 * disso: quem aplica é o prompt da geração, no ciclo seguinte.
 */
export async function atualizarAprendizado() {
  const publicados = await store.published();
  const resultado = analisar(publicados);
  await store.saveAprendizado(resultado);

  if (!resultado.achados.length) {
    log(`Aprendizado: nenhum achado com amostra e efeito suficientes${resultado.motivo ? ` — ${resultado.motivo}` : ''}.`);
  } else {
    log(`Aprendizado (${resultado.amostra} shorts maduros): ${resultado.achados.length} achado(s).`);
    for (const l of orientacoes(resultado)) log(`  ${l}`);
  }
  for (const d of resultado.descartados.slice(0, 6)) log(`  descartado — ${d}`);
  return resultado;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  atualizarAprendizado().catch((e) => {
    warn('Aprendizado falhou:', e.message);
    process.exitCode = 1;
  });
}

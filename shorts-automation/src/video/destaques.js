// Destaques numéricos na tela.
//
// A narração diz "caiu dois por cento" e a tela mostrava vídeo genérico de
// dinheiro. Canal de finanças de verdade põe o NÚMERO na tela. Aqui o número
// aparece exatamente quando é falado.
//
// Por que o par (gatilho, texto): o prompt pede para escrever número como se
// fosse lido em voz alta ("sessenta mil dólares"), então não há dígito no
// roteiro para extrair. A IA devolve o trecho da fala que dispara o destaque e
// o texto curto a exibir — e aqui esse trecho é localizado nos cues do TTS,
// que carregam o tempo de cada palavra.
import { log, warn } from '../util.js';

const norm = (t) =>
  String(t || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Casa cada destaque com a janela de tempo em que o gatilho é falado.
 * Devolve [{ texto, start, end }] em ms, já ordenado e sem sobreposição.
 */
export function localizarDestaques(destaques, cues, { maxDestaques = 3, minMs = 1200 } = {}) {
  if (!destaques?.length || !cues?.length) return [];
  const palavras = cues.map((c) => norm(c.part));
  const achados = [];

  for (const d of destaques.slice(0, maxDestaques * 2)) {
    const alvo = norm(d?.quando).split(' ').filter(Boolean);
    const texto = String(d?.mostrar || '').trim();
    if (!alvo.length || !texto) continue;

    // Procura o gatilho como sequência de palavras nos cues.
    let pos = -1;
    for (let i = 0; i + alvo.length <= palavras.length; i++) {
      let bate = true;
      for (let j = 0; j < alvo.length; j++) {
        if (palavras[i + j] !== alvo[j]) { bate = false; break; }
      }
      if (bate) { pos = i; break; }
    }
    if (pos === -1) {
      warn(`Destaque "${texto}" ignorado: gatilho "${d?.quando}" não está na narração.`);
      continue;
    }
    const start = cues[pos].start;
    const fim = cues[pos + alvo.length - 1].end;
    achados.push({ texto, start, end: Math.max(fim, start + minMs) });
  }

  // Ordena e corta sobreposição, para não empilhar dois números na tela.
  achados.sort((a, b) => a.start - b.start);
  const out = [];
  for (const d of achados) {
    const ant = out[out.length - 1];
    if (ant && d.start < ant.end) {
      if (d.start - ant.start < 400) continue; // praticamente juntos: fica só o primeiro
      ant.end = d.start - 1;
    }
    out.push(d);
    if (out.length >= maxDestaques) break;
  }
  if (out.length) log(`Destaques na tela: ${out.map((d) => d.texto).join(' · ')}`);
  return out;
}

// Estilo do destaque: topo da tela, bem maior que a legenda, cor de acento.
// Alignment 8 = topo-centro; a legenda usa 2 = baixo-centro, então não colidem.
export const ESTILO_DESTAQUE =
  'Style: Stat,DejaVu Sans,150,&H0043E8FF,&H0043E8FF,&H00101010,&H96000000,' +
  '-1,0,0,0,100,100,2,0,1,9,4,8,80,80,300,1';

/** Eventos ASS do destaque, com um leve zoom de entrada. */
export function eventosDestaque(destaques, msToAss, assEscape) {
  return destaques
    .map((d) => {
      // \fad: aparece e sai suave. \t com \fscx/\fscy: cresce um pouco ao entrar.
      const efeito = '{\\fad(120,180)\\fscx85\\fscy85\\t(0,180,\\fscx100\\fscy100)}';
      return `Dialogue: 1,${msToAss(d.start)},${msToAss(d.end)},Stat,,0,0,0,,${efeito}${assEscape(d.texto)}`;
    })
    .join('\n');
}

// Gráfico explicativo desenhado no próprio ASS.
//
// Para o conteúdo educativo ("o que é spread", "como funciona oferta e
// demanda") não serve b-roll: precisa MOSTRAR o exemplo. Geração de imagem por
// IA é paga, e não há rasterizador garantido no runner — então o gráfico é
// desenhado em vetor dentro do ASS, que o pipeline já queima no vídeo.
//
import { warn } from '../util.js';

// O ASS aceita path de desenho ({\p1}m x y l ...{\p0}), posicionamento absoluto
// e tempo por evento. Dá barra, rótulo e valor sem dependência nova e sem custo.

// Área do gráfico em coordenadas de 1080x1920. Fica entre o destaque numérico
// (topo, MarginV 300) e a legenda (base, MarginV 560 → ~y 1360).
const AREA = { x0: 150, x1: 930, base: 1150, alturaMax: 400, titulo: 620 };
// Barra larga demais vira faixa: com 2 itens a area inteira daria 377px de
// largura para 67px de altura. Limita e centraliza o conjunto.
const LARG_MAX = 210;

export const ESTILOS_GRAFICO = [
  // Barra: cor de acento, sem contorno (o desenho ja e solido).
  'Style: GrafBar,DejaVu Sans,40,&H0043E8FF,&H0043E8FF,&H00101010,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1',
  'Style: GrafTxt,DejaVu Sans,46,&H00FFFFFF,&H00FFFFFF,&H00101010,&H96000000,-1,0,0,0,100,100,0,0,1,5,2,8,0,0,0,1',
  // Rotulo menor que o valor: cabe o nome inteiro em ate tres linhas.
  'Style: GrafLbl,DejaVu Sans,36,&H00FFFFFF,&H00FFFFFF,&H00101010,&H96000000,0,0,0,0,100,100,0,0,1,4,2,8,0,0,0,1',
  'Style: GrafTit,DejaVu Sans,56,&H00FFFFFF,&H00FFFFFF,&H00101010,&H96000000,-1,0,0,0,100,100,0,0,1,6,2,8,0,0,0,1',
];

const num = (v) => {
  const n = Number(String(v).replace(',', '.').replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : null;
};

// Quebra o rotulo em linhas em vez de cortar no meio da palavra: "Rendimento
// depósito" aparecia como "Rendimento dep" na tela.
function quebrar(rotulo, porLinha, maxLinhas = 3) {
  const palavras = String(rotulo).split(/\s+/).filter(Boolean);
  const linhas = [''];
  for (const p of palavras) {
    const atual = linhas[linhas.length - 1];
    if (!atual) linhas[linhas.length - 1] = p;
    else if (atual.length + 1 + p.length <= porLinha) linhas[linhas.length - 1] = `${atual} ${p}`;
    else if (linhas.length < maxLinhas) linhas.push(p);
    else break;
  }
  return linhas.filter(Boolean);
}

// O exemplo do prompt ja foi copiado ao pe da letra num short sobre outro
// assunto: a voz falava de rendimento real e a tela mostrava "R$ 1.000 a 10% ao
// ano / Ano 1 / Ano 10". A correcao de verdade foi tirar o exemplo concreto do
// prompt; isto aqui e a rede de seguranca para o que sobrou — o molde antigo e
// os placeholders "<...>" da nova forma, se o modelo devolver um deles cru.
//
// Deliberadamente NAO tenta conferir se os numeros do grafico aparecem na
// narracao: o roteiro escreve numero por extenso ("doze virgula cinco por
// cento") tanto quanto em digitos, entao essa checagem descartaria grafico bom.
const MOLDE_ANTIGO = /^R\$ ?1\.000 a 10% ao ano$/i;
const PLACEHOLDER = /[<>]/;

/**
 * Descarta gráfico que é o exemplo do prompt em vez do exemplo do short.
 */
export function graficoCoerente(grafico) {
  if (!grafico) return false;
  const titulo = String(grafico.titulo || '');
  const campos = [titulo, ...(grafico.itens || []).flatMap((it) => [String(it?.rotulo || ''), String(it?.nota || '')])];
  if (campos.some((c) => PLACEHOLDER.test(c))) {
    warn(`Gráfico "${titulo}" descartado: veio com os placeholders do prompt.`);
    return false;
  }
  if (MOLDE_ANTIGO.test(titulo.trim())) {
    warn(`Gráfico "${titulo}" descartado: é o exemplo do prompt, não o exemplo do short.`);
    return false;
  }
  return true;
}

// O modelo escreveu "R$ 6 mi" para seis MIL reais, num grafico cujo valor era
// 6000. Na tela isso vira um erro de fato: "mi" le-se milhoes. A abreviacao e
// conferivel contra o proprio valor da barra, entao da para corrigir sem
// adivinhar nada.
function corrigeEscala(nota, valor) {
  const t = String(nota ?? '');
  if (!t || valor === null) return nota;
  const abs = Math.abs(valor);
  if (/\bmi\b/i.test(t) && abs >= 1000 && abs < 1e6) {
    const certo = t.replace(/\bmi\b/i, 'mil');
    warn(`Nota do gráfico "${t}" corrigida para "${certo}": o valor é ${valor}, não milhões.`);
    return certo;
  }
  if (/\bmil\b/i.test(t) && abs >= 1e6) {
    const certo = t.replace(/\bmil\b/i, 'mi');
    warn(`Nota do gráfico "${t}" corrigida para "${certo}": o valor é ${valor}, não milhares.`);
    return certo;
  }
  return nota;
}

/**
 * Eventos ASS de um gráfico de barras revelado em sequência.
 * `grafico` = { titulo, itens: [{ rotulo, valor, nota? }] }.
 * As barras entram uma a uma dentro da janela [start, end].
 */
export function eventosGrafico(grafico, janela, msToAss, assEscape) {
  const itens = (grafico?.itens || [])
    .map((it) => {
      const valor = num(it?.valor);
      return { rotulo: String(it?.rotulo || '').trim().slice(0, 28), valor, nota: corrigeEscala(it?.nota, valor) };
    })
    .filter((it) => it.rotulo && it.valor !== null)
    .slice(0, 4);
  if (itens.length < 2) {
    const crus = (grafico?.itens || []).length;
    if (crus >= 2) {
      // Já aconteceu: o modelo devolveu os rótulos como strings puras, copiando
      // o exemplo do prompt, e nenhum item tinha número.
      warn(`Gráfico "${grafico?.titulo || '?'}" não desenhado: ${crus} item(ns) sem valor numérico.`);
    }
    return '';
  }

  const { start, end } = janela;
  const dur = Math.max(1500, end - start);
  const maxV = Math.max(...itens.map((i) => Math.abs(i.valor))) || 1;
  const larguraTotal = AREA.x1 - AREA.x0;
  const vao = 40;
  const larg = Math.min(LARG_MAX, Math.floor((larguraTotal - vao * (itens.length - 1)) / itens.length));
  // Centraliza o grupo quando as barras nao ocupam a area inteira.
  const ocupado = larg * itens.length + vao * (itens.length - 1);
  const xIni = AREA.x0 + Math.round((larguraTotal - ocupado) / 2);
  // ~20px por caractere no corpo 36: o rotulo precisa caber na LARGURA DA BARRA,
  // senao os rotulos vizinhos se encostam.
  const porLinha = Math.max(7, Math.floor(larg / 20));
  const ev = [];

  if (grafico?.titulo) {
    ev.push(
      `Dialogue: 2,${msToAss(start)},${msToAss(end)},GrafTit,,0,0,0,,{\\pos(540,${AREA.titulo})\\an8\\fad(150,200)}${assEscape(String(grafico.titulo).slice(0, 42))}`
    );
  }

  itens.forEach((it, i) => {
    // Revela em sequência: a última barra ainda fica tempo suficiente na tela.
    const t0 = start + Math.round((dur * 0.12 * i));
    const x = xIni + i * (larg + vao);
    // Minimo so para a barra nao sumir atras do proprio valor; a proporcao
    // entre os itens continua honesta.
    const h = Math.max(26, Math.round((Math.abs(it.valor) / maxV) * AREA.alturaMax));
    const topo = AREA.base - h;

    // Retângulo em coordenadas absolutas; \p1 desenha no espaço do PlayRes.
    ev.push(
      `Dialogue: 2,${msToAss(t0)},${msToAss(end)},GrafBar,,0,0,0,,` +
        `{\\pos(0,0)\\fad(180,200)\\p1}m ${x} ${AREA.base} l ${x + larg} ${AREA.base} ${x + larg} ${topo} ${x} ${topo}{\\p0}`
    );
    // Valor acima da barra.
    ev.push(
      `Dialogue: 2,${msToAss(t0)},${msToAss(end)},GrafTxt,,0,0,0,,` +
        `{\\pos(${x + Math.round(larg / 2)},${topo - 10})\\an2\\fad(180,200)}${assEscape(String(it.nota || it.valor))}`
    );
    // Rótulo abaixo da linha de base, quebrado para caber sob a barra.
    const linhas = quebrar(it.rotulo, porLinha).map((l) => assEscape(l)).join('\\N');
    ev.push(
      `Dialogue: 2,${msToAss(t0)},${msToAss(end)},GrafLbl,,0,0,0,,` +
        `{\\pos(${x + Math.round(larg / 2)},${AREA.base + 12})\\an8\\fad(180,200)}${linhas}`
    );
  });

  return ev.join('\n');
}

/**
 * Janela de tempo do gráfico: ancorada no trecho da narração que a IA indicou,
 * ou, sem isso, no miolo do vídeo (onde a explicação costuma estar).
 */
export function janelaGrafico(grafico, cues, duracaoMs) {
  const alvo = String(grafico?.quando || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (alvo && cues?.length) {
    const pal = cues.map((c) => c.part.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, ''));
    const alvos = alvo.split(' ').filter(Boolean);
    for (let i = 0; i + alvos.length <= pal.length; i++) {
      if (alvos.every((a, j) => pal[i + j] === a)) {
        return { start: cues[i].start, end: Math.min(duracaoMs, cues[i].start + 9000) };
      }
    }
  }
  // Miolo: começa a 35% e fica ~8s.
  const start = Math.round(duracaoMs * 0.35);
  return { start, end: Math.min(duracaoMs, start + 8000) };
}

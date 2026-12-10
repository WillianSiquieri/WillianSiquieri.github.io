// Fundo em vídeo (b-roll) via Pexels Videos API — gratuito, dá aparência real
// aos Shorts em vez de um gradiente chapado. Escolhe os temas dos clipes a partir
// do assunto do draft e baixa VÁRIOS, para o vídeo alternar imagens em vez de
// repetir a mesma cena em loop do começo ao fim.
import { writeFile } from 'node:fs/promises';
import { log, warn } from '../util.js';

// Mapeia o assunto do short para buscas de b-roll (em inglês, onde o acervo é
// maior). Cada tema tem VÁRIOS registros visuais — não só gráfico e dinheiro —
// porque seis clipes de cotação subindo e descendo cansam igual a um só em loop.
const QUERY_MAP = [
  { re: /d[óo]lar|c[âa]mbio|moeda|real\b/i, qs: ['dollar money currency', 'currency exchange office', 'traveler airport counter', 'hands counting cash'] },
  { re: /bolsa|ibovespa|a[çc][õo]es|invest|tesouro|fundo|b3\b/i, qs: ['stock market trading chart', 'trader office screens', 'business people meeting', 'skyscraper financial district'] },
  { re: /petr[óo]leo|combust[íi]vel|gasolina|energia/i, qs: ['oil gas fuel station', 'highway truck traffic', 'power lines energy', 'driver car dashboard'] },
  { re: /tarifa|com[ée]rcio|exporta|importa|navio/i, qs: ['cargo shipping port container', 'warehouse logistics worker', 'factory production line', 'crane loading dock'] },
  { re: /infla[çc][ãa]o|pre[çc]o|supermercado|compras/i, qs: ['grocery shopping supermarket', 'price tag shelf', 'family kitchen cooking', 'street market vendor'] },
  { re: /juros|selic|banco central|banco/i, qs: ['bank finance city building', 'person using atm', 'government building columns', 'calculator desk paperwork'] },
  { re: /aposentad|previd[êe]ncia|poupan/i, qs: ['saving money piggy bank', 'elderly couple walking', 'retirement home garden', 'hands holding documents'] },
  { re: /cart[ãa]o|d[íi]vida|cr[ée]dito|financ/i, qs: ['credit card payment money', 'worried person bills', 'online shopping laptop', 'contactless payment store'] },
  { re: /im[óo]vel|aluguel|casa|apartamento/i, qs: ['real estate city apartment', 'house keys handover', 'construction site building', 'family moving boxes'] },
  // Cripto tem visual próprio, e bem diferente de "dinheiro": hardware, telas de
  // negociação, data center. Separado da linha de tecnologia de propósito.
  { re: /cripto|bitcoin|ethereum|blockchain|token|exchange|binance|stablecoin|altcoin/i, qs: ['bitcoin physical coin', 'crypto trading screen charts', 'server room blue lights', 'circuit board macro', 'mining rig hardware', 'person phone trading app'] },
  { re: /tecnologia|intelig[êe]ncia artificial|\bia\b|startup|software|chip|semicondutor|nuvem/i, qs: ['data center racks', 'developer coding screen', 'robot arm factory', 'microchip close up', 'modern office startup', 'fiber optic cables'] },
  { re: /pib|economia|infla[çc][ãa]o global|recess[ãa]o|crescimento|desemprego global|fmi|banco mundial/i, qs: ['city skyline aerial', 'container port crane', 'stock exchange building', 'crowd commuters street', 'factory assembly line', 'world map data screen'] },
  { re: /emprego|desemprego|sal[áa]rio|trabalh/i, qs: ['office workers walking', 'job interview handshake', 'factory worker machine', 'commuters subway crowd'] },
  { re: /pol[íi]tica|elei[çc]|governo|congresso|stf/i, qs: ['government building columns', 'press conference microphones', 'crowd city street protest', 'official documents signing'] },
];

// Registros visuais genéricos de reforço: entram quando o tema não rende
// clipes distintos suficientes, mantendo o nicho sem repetir gráfico/dinheiro.
const FALLBACK_QUERIES = [
  'business people office city',
  'person reading newspaper',
  'city traffic time lapse',
  'hands using smartphone',
  'economy graph data screen',
  'crowd walking street brazil',
];

function pickQueries(draft) {
  // Termos curados vindos da própria fonte (ex.: catálogo bíblico, onde a
  // história de Moisés já traz "ancient egypt pyramids"). Quando existem, eles
  // mandam: é o que garante que a imagem combine com o que está sendo contado,
  // em vez de depender de um mapa de palavras-chave adivinhar o assunto.
  const curados = (draft.visual || []).filter(Boolean);
  // Genéricas na cauda como rede: se as buscas específicas não encherem a cota,
  // é melhor um clipe amplo do que cair no gradiente.
  if (curados.length) return [...new Set([...curados, ...FALLBACK_QUERIES])];

  const hay = [draft.theme, draft.title, ...(draft.tags || []), ...(draft.captionKeywords || [])].join(' ');
  const hits = QUERY_MAP.filter((m) => m.re.test(hay)).flatMap((m) => m.qs);
  // Temas achados primeiro, genéricos depois, sem duplicar.
  return [...new Set([...hits, ...FALLBACK_QUERIES])];
}

export function brollAvailable() {
  return Boolean(process.env.PEXELS_API_KEY || process.env.PIXABAY_API_KEY);
}

// --- Provedores ------------------------------------------------------------
//
// Cada provedor devolve candidatos num formato comum:
//   { id, tipo: 'video'|'foto', url, w, h, fonte }
// Assim o round-robin e o download não precisam saber de quem veio.
//
// Fotos entram de propósito: os acervos têm MUITO mais foto que vídeo, e para
// assunto específico (uma commodity, um prédio, uma multidão) a foto encaixa
// melhor. Com movimento lento de câmera parece intencional, não improviso.

// Imagem datada envelhece o short na hora. O acervo gratuito esta cheio de
// material de 2020-2021: uma explicacao sobre Selic veio ilustrada com pessoas
// de mascara cirurgica, o que nao tem nada a ver com o texto e marca o video
// como requentado. O slug da pagina do Pexels descreve a cena ("a-woman-wearing
// -a-face-mask-..."), entao da para barrar pelo proprio endereco.
const CENA_DATADA =
  /face[-_ ]?mask|wearing[-_ ]a[-_ ]mask|surgical[-_ ]mask|covid|corona[-_ ]?virus|pandemic|quarantine|lockdown|social[-_ ]distan|hand[-_ ]sanitiz|vaccin|\bppe\b/i;

const cenaDatada = (u) => CENA_DATADA.test(String(u || ''));

async function pexelsVideos(key, q) {
  const url = `https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&orientation=portrait&size=medium&per_page=20`;
  const res = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) { warn(`Pexels vídeo HTTP ${res.status} para "${q}"`); return []; }
  const data = await res.json();
  return (data.videos || [])
    .filter((v) => v.video_files?.length)
    .filter((v) => !cenaDatada(v.url))
    .map((v) => {
      const f =
        v.video_files.filter((x) => (x.height || 0) >= (x.width || 0))
          .sort((a, b) => Math.abs((a.height || 0) - 1920) - Math.abs((b.height || 0) - 1920))[0] || v.video_files[0];
      return { id: `pxv-${v.id}`, tipo: 'video', url: f.link, w: f.width, h: f.height, fonte: 'pexels' };
    });
}

// Mesma chave do vídeo: fotos do Pexels não exigem secret novo.
async function pexelsFotos(key, q) {
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&orientation=portrait&per_page=20`;
  const res = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) { warn(`Pexels foto HTTP ${res.status} para "${q}"`); return []; }
  const data = await res.json();
  return (data.photos || [])
    .filter((f) => f.src?.portrait || f.src?.original)
    .filter((f) => !cenaDatada(f.url) && !cenaDatada(f.alt))
    .map((f) => ({ id: `pxf-${f.id}`, tipo: 'foto', url: f.src.portrait || f.src.original, w: f.width, h: f.height, fonte: 'pexels' }));
}

async function pixabay(key, q, tipo) {
  const base = tipo === 'video' ? 'https://pixabay.com/api/videos/' : 'https://pixabay.com/api/';
  const extra = tipo === 'video' ? '' : '&image_type=photo';
  const url = `${base}?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&orientation=vertical&per_page=20&safesearch=true${extra}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) { warn(`Pixabay ${tipo} HTTP ${res.status} para "${q}"`); return []; }
  const data = await res.json();
  return (data.hits || [])
    .map((h) => {
      if (tipo === 'video') {
        const v = h.videos?.large?.url ? h.videos.large : h.videos?.medium;
        if (!v?.url) return null;
        return { id: `pbv-${h.id}`, tipo: 'video', url: v.url, w: v.width, h: v.height, fonte: 'pixabay' };
      }
      const u = h.largeImageURL || h.webformatURL;
      if (!u) return null;
      return { id: `pbf-${h.id}`, tipo: 'foto', url: u, w: h.imageWidth, h: h.imageHeight, fonte: 'pixabay' };
    })
    .filter(Boolean);
}

// --- Wikimedia Commons ------------------------------------------------------
//
// Para PESSOA e EVENTO reais (político, autoridade, lugar noticiado) não existe
// clipe de banco, e gerar a imagem por IA seria fabricar notícia — decisão
// tomada com o usuário: isso não se faz. O Commons resolve o caso legítimo:
// foto que JÁ existe e tem licença livre.
//
// LICENÇA É O PONTO CRÍTICO. O Commons mistura domínio público, CC0, CC-BY e
// CC-BY-SA. Aqui só passam PD, CC0 e CC-BY:
//   - CC-BY-SA pede "share-alike", cuja aplicação a um vídeo é ambígua. Fora.
//   - Licença não reconhecida é descartada. Nunca "deve estar ok".
// CC-BY exige crédito, então a atribuição é coletada e vai para a descrição.
const LICENCAS_OK = [
  /^cc0/i,
  /^cc[ -]?by[ -]?\d/i,
  /^cc[ -]?by$/i,
  /public domain/i,
  /^pd[- ]/i,
  /^pd$/i,
];
const licencaLiberada = (nome) => {
  const n = String(nome || '').trim();
  if (!n) return false;
  if (/sa\b|share[ -]?alike|nc\b|noncommercial|nd\b|noderiv/i.test(n)) return false;
  return LICENCAS_OK.some((re) => re.test(n));
};

// A busca do Commons e TEXTUAL, nao semantica: "BlackRock" devolveu uma rua
// chamada Blackrock, e "Coinbase" devolveu screenshot de pagina de erro. Estes
// padroes no titulo denunciam imagem que nao serve de b-roll, qualquer que
// seja a licenca.
const TITULO_LIXO =
  /screenshot|captura de tela|\berror\b|\berro\b|logo|logotipo|\bicon\b|[ií]cone|\bstreet\b|\brua\b|avenida|\bmapa?\b|\bmap\b|diagram|chart|\bgraph\b|signature|assinatura|\bstamp\b|selo|coat of arms|bras[ãa]o|\bflag\b|bandeira|\bsvg\b|\bplaque?\b|placa|\bchip\b|circuit|\bPDF\b|scan\b|documento/i;

// Pelo menos uma palavra significativa do termo tem de estar no titulo. Sem
// isso, "Executivo chines" casava com "ROC Executive Yuan Agenda" (Taiwan).
function tituloCombina(titulo, termo) {
  const t = String(titulo || '').toLowerCase();
  const palavras = String(termo || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length >= 4);
  if (!palavras.length) return true;
  return palavras.some((w) => t.includes(w));
}

const limparHtml = (t) => String(t || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

async function wikimedia(q) {
  const url =
    'https://commons.wikimedia.org/w/api.php?action=query&generator=search' +
    `&gsrsearch=${encodeURIComponent(q + ' filetype:bitmap')}` +
    '&gsrnamespace=6&gsrlimit=12&prop=imageinfo' +
    '&iiprop=url%7Cextmetadata%7Csize&iiurlwidth=1400&format=json';
  const res = await fetch(url, {
    // A Wikimedia exige User-Agent com contato identificável.
    headers: { 'User-Agent': 'minuto-financeiro-bot/1.0 (https://github.com/WillianSiquieri/WillianSiquieri.github.io)' },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    warn(`Wikimedia HTTP ${res.status} para "${q}"${res.status === 429 ? ' (limite de requisições)' : ''}`);
    return [];
  }
  const data = await res.json();
  const pags = Object.values(data?.query?.pages || {});
  const out = [];
  const motivos = { semInfo: 0, licenca: 0, pequena: 0, lixo: 0, foraDoTema: 0 };
  const licencasVistas = [];
  for (const p of pags) {
    const ii = (p.imageinfo || [])[0];
    if (!ii) { motivos.semInfo++; continue; }
    const em = ii.extmetadata || {};
    const lic = em.LicenseShortName?.value;
    licencasVistas.push(String(lic || '(sem campo)'));
    if (!licencaLiberada(lic)) { motivos.licenca++; continue; }
    // Precisa ser razoavelmente grande: foto pequena fica borrada em 1080x1920.
    if ((ii.width || 0) < 800) { motivos.pequena++; continue; }
    const tituloArquivo = String(p.title || '').replace(/^File:/, '');
    if (TITULO_LIXO.test(tituloArquivo) || cenaDatada(tituloArquivo)) { motivos.lixo++; continue; }
    if (!tituloCombina(tituloArquivo, q)) { motivos.foraDoTema++; continue; }
    out.push({
      id: `wm-${p.pageid}`,
      tipo: 'foto',
      url: ii.thumburl || ii.url,
      w: ii.thumbwidth || ii.width,
      h: ii.thumbheight || ii.height,
      fonte: 'wikimedia',
      credito: {
        titulo: String(p.title || '').replace(/^File:/, ''),
        autor: limparHtml(em.Artist?.value).slice(0, 80) || 'autor não informado',
        licenca: limparHtml(lic),
        pagina: `https://commons.wikimedia.org/?curid=${p.pageid}`,
      },
    });
  }
  // Diagnóstico: sem isto não dá para saber se o provedor não serve, se a busca
  // não achou nada, ou se o filtro de licença está rejeitando tudo.
  log(
    `Wikimedia "${q}": ${pags.length} resultado(s), ${out.length} liberado(s)` +
      (pags.length
        ? ` [descartados: ${motivos.licenca} licença, ${motivos.pequena} tamanho, ${motivos.lixo} título ruim, ${motivos.foraDoTema} fora do tema, ${motivos.semInfo} sem info]` +
          ` licenças vistas: ${[...new Set(licencasVistas)].slice(0, 6).join(', ')}`
        : '')
  );
  return out;
}

// Busca o termo em todos os provedores disponíveis e junta os candidatos.
async function buscarTudo(q, { fotoRate, usarWikimedia, termosWikimedia }) {
  const px = process.env.PEXELS_API_KEY;
  const pb = process.env.PIXABAY_API_KEY;
  const tarefas = [];
  if (px) tarefas.push(pexelsVideos(px, q));
  if (pb) tarefas.push(pixabay(pb, q, 'video'));
  if (fotoRate > 0) {
    if (px) tarefas.push(pexelsFotos(px, q));
    if (pb) tarefas.push(pixabay(pb, q, 'foto'));
  }
  // Wikimedia só com os termos de pessoa/evento que a IA marcou, não com os
  // termos genéricos de banco — buscar "business people office" no Commons
  // devolveria coisa aleatória.
  const ehTermoNoticia = usarWikimedia && termosWikimedia?.includes(q);
  if (ehTermoNoticia) tarefas.push(wikimedia(q));
  const r = await Promise.all(tarefas.map((t) => t.catch(() => [])));
  const todos = r.flat();

  // Para termo de notícia, a foto do Wikimedia vem PRIMEIRO. Embaralhada junto
  // com ~40 resultados de banco, a chance de ela ser escolhida era 2 em 42 — e
  // ela é justamente o motivo de buscar esse termo. O banco fica como reserva
  // para quando o Commons não tiver nada liberado.
  if (ehTermoNoticia) {
    const wm = shuffle(todos.filter((c) => c.fonte === 'wikimedia'));
    const resto = shuffle(todos.filter((c) => c.fonte !== 'wikimedia'));
    return [...wm, ...resto];
  }
  return shuffle(todos);
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const ext = (c) => (c.tipo === 'foto' ? 'jpg' : 'mp4');

/**
 * Baixa até `want` peças DISTINTAS para o diretório do draft.
 * Retorna [{ path, tipo }] — a montagem trata vídeo e foto de forma diferente.
 */
export async function fetchBrollClips(draft, dir, want, width = 1080, height = 1920, opts = {}) {
  const fotoRate = opts.fotoRate ?? 0.35;
  // Termos de pessoa/evento real vindos da IA: só eles vão ao Wikimedia.
  const termosWikimedia = (draft.visualNoticia || []).filter(Boolean).slice(0, 2);
  const usarWikimedia = (opts.wikimedia ?? true) && termosWikimedia.length > 0;
  if (!brollAvailable() && !usarWikimedia) return [];

  // Os termos de notícia entram na frente: é o visual que de fato casa com a
  // manchete, e o banco de imagem cobre o resto.
  const queries = [...new Set([...termosWikimedia, ...pickQueries(draft)])];
  const usadas = queries.slice(0, Math.max(want, 4));
  const resultados = await Promise.all(
    usadas.map(async (q) => {
      try {
        return { q, itens: await buscarTudo(q, { fotoRate, usarWikimedia, termosWikimedia }) };
      } catch (e) {
        warn(`Busca de b-roll "${q}" falhou: ${e.message}`);
        return { q, itens: [] };
      }
    })
  );

  // Round-robin entre as BUSCAS, para o visual não vir todo do mesmo termo.
  // A cota de fotos limita quantas peças podem ser imagem estática: foto é
  // melhor para assunto específico, mas vídeo dá vida ao short.
  const maxFotos = Math.round(want * fotoRate);
  const chosen = [];
  const seen = new Set();
  let fotos = 0;
  for (let rodada = 0; chosen.length < want; rodada++) {
    let achou = false;
    for (const { q, itens } of resultados) {
      if (chosen.length >= want) break;
      // Dentro da busca, pega o próximo item que ainda cabe (respeitando a cota).
      // Foto do Wikimedia não entra na cota: ela É o visual que casa com a
      // manchete, não um substituto de clipe genérico.
      const cand = itens.find(
        (c) => !seen.has(c.id) && (c.tipo === 'video' || c.fonte === 'wikimedia' || fotos < maxFotos)
      );
      if (!cand) continue;
      seen.add(cand.id);
      if (cand.tipo === 'foto' && cand.fonte !== 'wikimedia') fotos++;
      itens.splice(itens.indexOf(cand), 1);
      chosen.push({ ...cand, q });
      achou = true;
    }
    if (!achou) break;
  }

  if (!chosen.length) {
    warn('Nenhum provedor devolveu resultado — caindo no gradiente.');
    return [];
  }

  const results = await Promise.all(
    chosen.map(async (c, i) => {
      const out = `${dir}/broll-${i}.${ext(c)}`;
      try {
        const res = await fetch(c.url, { signal: AbortSignal.timeout(60000) });
        if (!res.ok) { warn(`Download b-roll HTTP ${res.status}`); return null; }
        await writeFile(out, Buffer.from(await res.arrayBuffer()));
        return { path: out, tipo: c.tipo, q: c.q, fonte: c.fonte, credito: c.credito || null };
      } catch (e) {
        warn(`Download b-roll falhou: ${e.message}`);
        return null;
      }
    })
  );

  const ok = results.filter(Boolean);
  if (ok.length) {
    const v = ok.filter((r) => r.tipo === 'video').length;
    const f = ok.length - v;
    const fontes = [...new Set(ok.map((r) => r.fonte))].join('+');
    log(`B-roll ${fontes}: ${v} vídeo(s) + ${f} foto(s) [${ok.map((r) => r.q).join(' | ')}]`);
  }
  return ok.map((r) => ({ path: r.path, tipo: r.tipo, credito: r.credito || null }));
}

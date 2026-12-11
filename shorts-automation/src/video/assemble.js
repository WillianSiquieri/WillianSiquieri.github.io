// Montagem do vídeo faceless (1080x1920) via ffmpeg.
//
// Estilo inspirado em Shorts de sucesso: fundo dinâmico + legendas grandes,
// em blocos curtos (2–3 palavras) sincronizados com a narração, quebrando dentro
// de margens seguras (nada de texto cortado). Legendas via arquivo .ass (libass),
// que faz o wrapping e o contorno automaticamente.
//
// Se ffmpeg não estiver disponível, retorna { rendered: false } sem falhar o pipeline.
import { mkdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { log, warn, ROOT } from '../util.js';
import { hasFfmpeg, run } from './ffmpeg.js';
import { synthesize, variantFor } from './tts.js';
import { aplicar as aplicarPronuncia, restaurarCues } from './pronuncia.js';
import { localizarDestaques, eventosDestaque, ESTILO_DESTAQUE } from './destaques.js';
import { eventosGrafico, janelaGrafico, graficoCoerente, ESTILOS_GRAFICO } from './grafico.js';
import { fetchBrollClips } from './broll.js';

// --- Legendas -------------------------------------------------------------

// Agrupa palavras em blocos curtos (para caber grande na tela e ler no ritmo da fala).
function chunkWords(words, maxWords = 3, maxChars = 16) {
  const chunks = [];
  let cur = [];
  const flush = () => {
    if (!cur.length) return;
    chunks.push({
      text: cur.map((c) => c.part).join(' '),
      start: cur[0].start,
      end: cur[cur.length - 1].end,
    });
    cur = [];
  };
  for (const w of words) {
    const tentative = [...cur, w].map((c) => c.part).join(' ');
    if (cur.length && (cur.length >= maxWords || tentative.length > maxChars)) flush();
    cur.push(w);
  }
  flush();
  return chunks;
}

// Blocos a partir do timing real de cada palavra (edge-tts).
function chunksFromCues(cues) {
  return chunkWords(cues);
}

// Fallback sem timing: distribui os blocos proporcionalmente pela duração.
function chunksFromScript(script, durationSec) {
  const words = String(script)
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => ({ part }));
  const groups = chunkWords(words).map((g) => g.text);
  const totalWords = words.length || 1;
  let acc = 0;
  const out = [];
  for (const text of groups) {
    const wc = text.split(/\s+/).length;
    const start = (acc / totalWords) * durationSec * 1000;
    acc += wc;
    const end = (acc / totalWords) * durationSec * 1000;
    out.push({ text, start, end });
  }
  return out;
}

function msToAss(ms) {
  const cs = Math.max(0, Math.round(ms / 10));
  const c = cs % 100;
  const s = Math.floor(cs / 100) % 60;
  const m = Math.floor(cs / 6000) % 60;
  const h = Math.floor(cs / 360000);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

function assEscape(t) {
  return String(t).replace(/[{}]/g, '').replace(/\r?\n/g, ' ').trim();
}

// Monta o arquivo .ass. Alignment 2 (rodapé-central) + MarginV alta = zona de leitura
// no meio-inferior, longe da UI do YouTube. Contorno grosso para ler sobre qualquer fundo.
function buildAss(chunks, { width, height, destaques = [], grafico = null, cues = null, duracaoMs = 0 }) {
  const style =
    'Style: Main,DejaVu Sans,104,&H00FFFFFF,&H00FFFFFF,&H00101010,&H96000000,' +
    '-1,0,0,0,100,100,1,0,1,8,4,2,140,140,560,1';
  const header =
    `[Script Info]\n` +
    `ScriptType: v4.00+\n` +
    `PlayResX: ${width}\n` +
    `PlayResY: ${height}\n` +
    `WrapStyle: 2\n` +
    `ScaledBorderAndShadow: yes\n\n` +
    `[V4+ Styles]\n` +
    `Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n` +
    `${style}\n` +
    `${ESTILO_DESTAQUE}\n` +
    `${ESTILOS_GRAFICO.join('\n')}\n\n` +
    `[Events]\n` +
    `Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n`;
  const events = chunks
    .filter((c) => c.text)
    .map((c) => `Dialogue: 0,${msToAss(c.start)},${msToAss(c.end)},Main,,0,0,0,,${assEscape(c.text)}`)
    .join('\n');
  // Destaques numéricos entram numa camada acima, no topo da tela.
  const stats = destaques.length ? '\n' + eventosDestaque(destaques, msToAss, assEscape) : '';
  // Gráfico explicativo (short educativo), no miolo da tela.
  const graf = grafico && graficoCoerente(grafico)
    ? (() => {
        const ev = eventosGrafico(grafico, janelaGrafico(grafico, cues, duracaoMs), msToAss, assEscape);
        return ev ? '\n' + ev : '';
      })()
    : '';
  return header + events + stats + graf + '\n';
}

// --- Fundo ----------------------------------------------------------------

// Fonte de vídeo lavfi: gradiente radial escuro com leve movimento (menos "chapado").
function backgroundSource(width, height, durationSec) {
  return (
    `gradients=s=${width}x${height}:c0=0x0a1930:c1=0x0f2038:c2=0x152a48:` +
    `x0=0:y0=0:x1=${width}:y1=${height}:type=radial:speed=0.02:duration=${durationSec}`
  );
}

// Quantos cortes um roteiro desta duração pede (e, portanto, quantos clipes
// distintos vale baixar). Exportado para teste.
export function segmentCount(durationSec, segmentSec = 5) {
  return Math.min(Math.max(Math.ceil(durationSec / segmentSec), 2), 10);
}

/**
 * Argumentos do ffmpeg para montar o fundo com VÁRIOS clipes alternando.
 * Um clipe por segmento, corte seco a cada ~segmentSec. Com menos clipes que
 * segmentos eles se alternam — e a repetição entra espelhada, para não ler como
 * a mesma cena de novo (feedback: "fica repetindo a mesma imagem").
 * Função pura, para dar para testar sem rodar o ffmpeg.
 */
export function brollRenderArgs({ clips, segments, durationSec, width, height, assPath, audioPath, outPath }) {
  const segLen = durationSec / segments;
  const fps = 30;
  const inputs = [];
  const filters = [];
  for (let i = 0; i < segments; i++) {
    const clip = clips[i % clips.length];
    // Aceita tanto string (compatibilidade) quanto { path, tipo }.
    const caminho = typeof clip === 'string' ? clip : clip.path;
    const ehFoto = typeof clip !== 'string' && clip.tipo === 'foto';

    if (ehFoto) {
      // Foto parada num short é morte: entra com movimento lento de câmera
      // (Ken Burns). A direção alterna entre segmentos, para não virar tique.
      inputs.push('-loop', '1', '-framerate', String(fps), '-t', segLen.toFixed(3), '-i', caminho);
      const frames = Math.max(2, Math.round(segLen * fps));
      // Pré-escala maior que a saída: zoompan precisa de pixels de sobra.
      const pre = `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase,crop=${width * 2}:${height * 2}`;
      // d=1 é OBRIGATÓRIO aqui. No zoompan, `d` são quadros de SAÍDA por quadro
      // de ENTRADA — e a entrada (-loop 1 -t segLen) já tem segLen*fps quadros.
      // Passar d=frames multiplicava: 132 x 132 = 581s num segmento só, então a
      // primeira foto devorava o vídeo inteiro e o -t cortava o resto. Era a
      // causa do vídeo "estacionar numa imagem até o fim".
      const ZOOM = 0.18;
      const passo = (ZOOM / frames).toFixed(6);
      const zoomIn = i % 2 === 0;
      const z = zoomIn
        ? `'min(1+${passo}*on,${(1 + ZOOM).toFixed(2)})'`
        : `'max(${(1 + ZOOM).toFixed(2)}-${passo}*on,1)'`;
      filters.push(
        `[${i}:v]${pre},zoompan=z=${z}:d=1:` +
          `x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=${fps},` +
          `setsar=1,setpts=PTS-STARTPTS[v${i}]`
      );
    } else {
      // -stream_loop/-t antes do -i: cada entrada já sai com a duração do segmento,
      // repetindo sozinha se o clipe for mais curto. Dispensa ffprobe.
      inputs.push('-stream_loop', '-1', '-t', segLen.toFixed(3), '-i', caminho);
      filters.push(
        `[${i}:v]scale=${width}:${height}:force_original_aspect_ratio=increase,` +
          `crop=${width}:${height},setsar=1,fps=${fps}` +
          `,setpts=PTS-STARTPTS[v${i}]`
      );
    }
  }
  const refs = Array.from({ length: segments }, (_, i) => `[v${i}]`).join('');
  // Escurece (scrim) para a legenda saltar, e queima o .ass sobre a sequência.
  filters.push(
    `${refs}concat=n=${segments}:v=1:a=0[bg]`,
    `[bg]eq=brightness=-0.16:saturation=1.05,` +
      `drawbox=x=0:y=0:w=iw:h=ih:color=black@0.32:t=fill,` +
      `ass=${assPath}[vout]`
  );

  const args = [...inputs];
  if (audioPath) args.push('-i', audioPath);
  args.push('-filter_complex', filters.join(';'), '-map', '[vout]');
  if (audioPath) args.push('-map', `${segments}:a:0`);
  args.push('-t', String(durationSec), '-r', String(fps), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast');
  if (audioPath) args.push('-c:a', 'aac', '-b:a', '160k', '-shortest');
  args.push('-y', outPath);
  return args;
}

// --- Montagem -------------------------------------------------------------

// Pedir inscrição em TODO vídeo cansa e vira fórmula — exatamente o que a
// política de "conteúdo produzido em massa" pune. Aqui o convite entra numa
// fração dos shorts (config.cta.subscribeRate), sorteada pelo id: estável para
// o mesmo short e espalhada entre shorts. O texto em si vem da IA, amarrado ao
// assunto daquele vídeo, então dois convites nunca saem iguais.
export function wantsCta(id, rate = 0.4) {
  if (!(rate > 0)) return false;
  if (rate >= 1) return true;
  let h = 2166136261;
  const s = `cta:${id}`;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (Math.abs(h) % 1000) / 1000 < rate;
}

// O `hook` era gerado pela IA e nunca chegava ao vídeo: só o `script` ia para o
// TTS. O espectador abria ouvindo lide de jornal em vez do gancho escrito para
// ele — e nos Shorts os 2 primeiros segundos decidem o swipe. Aqui o hook volta
// para a narração, sem duplicar se o modelo já o repetiu no script.
export function narrationText(draft, cfg = {}) {
  const hook = String(draft.hook || '').trim();
  const script = String(draft.script || '').trim();
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();

  let base;
  if (!hook) base = script;
  else if (!script) base = hook;
  else {
    const inicio = norm(hook).split(' ').slice(0, 5).join(' ');
    base = inicio && norm(script).startsWith(inicio) ? script : `${hook.replace(/\s*$/, '')} ${script}`;
  }

  const cta = String(draft.cta || '').trim();
  if (!cta || !wantsCta(draft.id, cfg.subscribeRate ?? 0.4)) return base;
  if (norm(base).includes(norm(cta))) return base; // o modelo já colou no script
  return `${base.replace(/\s*$/, '')} ${cta}`;
}

export async function assembleVideo(draft, { config, workDir, previewDir }) {
  const dir = join(workDir, draft.id);
  await mkdir(dir, { recursive: true });

  // 1) Narração (com timing de palavras quando o provider suporta).
  // A voz/entonação variam por short, derivadas do id (estável e espalhado).
  const ttsCfg = { ...(config.tts || {}), variant: variantFor(draft.id, config.tts || {}) };
  const narracao = narrationText(draft, config.cta || {});
  const comCta = narracao !== narrationText({ ...draft, cta: '' }, config.cta || {});
  // Reescrita fonética SÓ para o áudio: a voz pt-BR lê "Hyperliquid" e tickers
  // de forma irreconhecível. O mapa devolve as legendas ao texto original.
  const fala = aplicarPronuncia(narracao, config.tts?.pronuncia);
  const tts = await synthesize(fala.texto, dir, ttsCfg);
  // Sem voz não há short: renderizar um vídeo mudo só gasta tempo e entope a fila.
  if (!tts?.audioPath) {
    warn(`Sem narração para ${draft.id} — short descartado.`);
    return { rendered: false, audioPath: null, durationSec: 0, reason: 'tts-failed' };
  }
  const durationSec = tts.durationSec || config.video?.targetDurationSec || 45;

  if (!(await hasFfmpeg())) {
    warn('ffmpeg ausente — vídeo não renderizado (roteiro/áudio prontos).');
    return { rendered: false, audioPath: tts?.audioPath || null, durationSec, reason: 'ffmpeg-missing' };
  }

  const { width = 1080, height = 1920 } = config.video || {};
  const outPath = join(dir, 'short.mp4');

  // 2) Legendas → arquivo .ass
  // As legendas têm de mostrar o texto ORIGINAL, não a reescrita fonética.
  const cuesOriginais = tts?.cues ? restaurarCues(tts.cues, fala.mapa) : null;
  const chunks = cuesOriginais ? chunksFromCues(cuesOriginais) : chunksFromScript(narracao, durationSec);
  const assPath = join(dir, 'subs.ass');
  // Destaques só fazem sentido com tempo por palavra; sem cues, não há onde ancorar.
  const destaques = cuesOriginais ? localizarDestaques(draft.destaques, cuesOriginais) : [];
  await writeFile(assPath, buildAss(chunks, {
    width, height, destaques,
    grafico: draft.grafico || null,
    cues: cuesOriginais,
    duracaoMs: Math.round(durationSec * 1000),
  }), 'utf8');

  // 3) Fundo: b-roll de vídeo (Pexels) quando disponível; senão gradiente.
  const style = config.video?.backgroundStyle || 'auto';
  const segments = segmentCount(durationSec, config.video?.brollSegmentSec || 5);
  // Um clipe por corte. Antes o teto era 6 e um short de 10 cortes reciclava os
  // mesmos clipes, espelhados para "disfarçar" — o que piorava: imagem com
  // texto saía invertida. Sem espelho, repetir é visível, então a resposta é
  // buscar clipe suficiente.
  const maxClips = config.video?.brollMaxClips || 12;
  let brollPaths = [];
  if (style === 'stock' || style === 'auto') {
    brollPaths = await fetchBrollClips(draft, dir, Math.min(segments, maxClips), width, height, {
      fotoRate: config.video?.brollFotoRate ?? 0.35,
      wikimedia: config.video?.wikimedia ?? true,
    });
  }

  let args;
  if (brollPaths.length) {
    log(`Fundo: ${segments} cortes de ~${(durationSec / segments).toFixed(1)}s com ${brollPaths.length} clipes`);
    // Sem espelhamento, clipe a menos é imagem repetida na tela. Fica no log
    // para dar para ver quando os provedores não entregaram o suficiente.
    if (brollPaths.length < segments) {
      warn(`Só ${brollPaths.length} clipes para ${segments} cortes: ${segments - brollPaths.length} se repetem.`);
    }
    args = brollRenderArgs({
      clips: brollPaths,
      segments,
      durationSec,
      width,
      height,
      assPath,
      audioPath: tts?.audioPath || null,
      outPath,
    });
  } else {
    args = ['-f', 'lavfi', '-i', backgroundSource(width, height, durationSec)];
    if (tts?.audioPath) args.push('-i', tts.audioPath);
    args.push('-vf', `vignette=PI/5,ass=${assPath}`, '-t', String(durationSec), '-r', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast');
    if (tts?.audioPath) args.push('-c:a', 'aac', '-b:a', '160k', '-shortest');
    args.push('-y', outPath);
  }

  try {
    await run(args);
    log(`Vídeo renderizado → ${outPath} (${chunks.length} blocos de legenda)`);

    // Preview leve e auto-hospedado (540x960), commitado no repo para o painel tocar.
    let previewFile = null;
    if (previewDir) {
      await mkdir(previewDir, { recursive: true });
      const prev = join(previewDir, `${draft.id}.mp4`);
      try {
        await run(['-i', outPath, '-vf', 'scale=540:960', '-c:v', 'libx264', '-crf', '30',
          '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', '-y', prev]);
        // Caminho relativo à raiz do projeto: o painel monta a URL com ele e o
        // publish.js o usa para apagar o arquivo. Derivado de previewDir para
        // funcionar em qualquer canal (data/previews ou data/<canal>/previews).
        previewFile = relative(ROOT, prev).split(sep).join('/');
        log(`Preview gerado → ${previewFile}`);
      } catch (e) {
        warn('Preview leve falhou (segue sem):', e.message);
      }
    }

    return { rendered: true, videoPath: outPath, previewFile, audioPath: tts?.audioPath || null, durationSec,
      ttsProvider: tts?.provider, ttsVoice: tts?.voice || null, ttsRate: tts?.rate || null, comCta,
      // Créditos de imagem com licença que exige atribuição (CC-BY).
      creditos: brollPaths.map((c) => c.credito).filter(Boolean),
      brollClips: brollPaths.length, cortes: brollPaths.length ? segments : 0 };
  } catch (err) {
    warn('Falha ao renderizar vídeo:', err.message);
    return { rendered: false, audioPath: tts?.audioPath || null, durationSec, reason: err.message };
  }
}

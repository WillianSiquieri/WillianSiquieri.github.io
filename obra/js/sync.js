/* Guarda tudo no aparelho e, quando conectado, num repositório PRIVADO do GitHub. */
import { normalizar, mesclar, canon, remendar } from './nucleo.js';

const K = { dados: 'obra_dados', conn: 'obra_conn', lixo: 'obra_lixo' };
const ARQ = 'dados.json';
const API = 'https://api.github.com/repos/';
export const LIMITE = 40 * 1024 * 1024;

export const demo = new URLSearchParams(location.search).has('exemplo');
const ler = (k, v) => { try { return JSON.parse(localStorage.getItem(k)) ?? v; } catch { return v; } };

export let estado = normalizar(demo ? {} : ler(K.dados, {}));
export let conn = demo ? null : ler(K.conn, null);
export let situacaoSync = { tipo: demo ? 'demo' : conn ? 'pendente' : 'local', texto: '' };

let ouvinte = () => {};
export const aoMudar = (f) => { ouvinte = f; };
const avisar = (remoto) => ouvinte(remoto);
const marcar = (tipo, texto = '') => { situacaoSync = { tipo, texto }; avisar('status'); };

export const novoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function gravarLocal() {
  if (demo) return;
  try { localStorage.setItem(K.dados, JSON.stringify(estado)); }
  catch { marcar('erro', 'O navegador não conseguiu guardar os dados neste aparelho.'); }
}
let timer;
function mudou() { gravarLocal(); avisar(); if (conn) { marcar('salvando'); clearTimeout(timer); timer = setTimeout(sincronizar, 900); } }

/* ---------- edição ---------- */
const agora = (velho) => Math.max(Date.now(), (velho || 0) + 1);
export function guardar(col, reg) { guardarVarios([[col, reg]]); return reg.id; }
export function guardarVarios(lista) {
  for (const [col, reg] of lista) {
    reg.id ||= novoId();
    const i = estado[col].findIndex((x) => x.id === reg.id);
    const novo = { ...(estado[col][i] || {}), ...reg, u: agora(estado[col][i]?.u) };
    if (i < 0) estado[col].push(novo); else estado[col][i] = novo;
  }
  mudou();
}
export function guardarConfig(c) { estado.config = { ...estado.config, ...c, u: agora(estado.config.u) }; mudou(); }
export function apagar(col, id) {
  const r = estado[col].find((x) => x.id === id);
  if (!r) return;
  estado.apagados[id] = agora(r.u);
  estado[col] = estado[col].filter((x) => x.id !== id);
  if (col === 'arquivos') {
    bdApagar(id).catch(() => {});
    if (r.caminho && !demo) localStorage.setItem(K.lixo, JSON.stringify([...ler(K.lixo, []), r.caminho]));
  }
  mudou();
}
/* Uma cópia pode trazer arquivos embutidos em `anexos` ({ id: base64 }). */
export async function importar(d) {
  for (const [id, b64] of Object.entries(d.anexos || {})) {
    if (estado.apagados[id] || estado.arquivos.find((a) => a.id === id)?.sha) continue; // já enviado ou apagado
    const blob = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))]);
    if (demo) memoria.set(id, blob); else await bdFazer('readwrite', (st) => st.put(blob, id));
  }
  estado = remendar(mesclar(estado, d), d.remendos, agora); mudou();
}
export function trocarEstado(d) { estado = normalizar(d); mudou(); }

/* ---------- arquivos ainda não enviados (IndexedDB) ---------- */
const memoria = new Map(); // modo exemplo
const bd = () => new Promise((ok, erro) => {
  const r = indexedDB.open('obra', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('arquivos');
  r.onsuccess = () => ok(r.result); r.onerror = () => erro(r.error);
});
async function bdFazer(modo, f) {
  const b = await bd();
  try {
    return await new Promise((ok, erro) => {
      const t = b.transaction('arquivos', modo), r = f(t.objectStore('arquivos'));
      t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => erro(t.error);
    });
  } finally { b.close(); }
}
const bdLer = (id) => demo ? Promise.resolve(memoria.get(id)) : bdFazer('readonly', (s) => s.get(id));
const bdApagar = (id) => demo ? Promise.resolve(memoria.delete(id)) : bdFazer('readwrite', (s) => s.delete(id));

export async function guardarArquivo(file, extra) {
  const id = novoId();
  const blob = new Blob([await file.arrayBuffer()]);
  if (demo) memoria.set(id, blob); else await bdFazer('readwrite', (s) => s.put(blob, id));
  guardar('arquivos', { ...extra, id, tamanho: file.size });
}
export async function abrirArquivo(a) {
  const local = await bdLer(a.id).catch(() => null);
  if (local) return local;
  if (!a.sha) throw new Error('Este arquivo ainda está só no aparelho onde foi adicionado. Abra o app lá, conectado, para enviá-lo.');
  if (!conn) throw new Error('Conecte ao GitHub para abrir este arquivo.');
  const r = await api('contents/' + caminhoUrl(a.caminho), { headers: { Accept: 'application/vnd.github.raw+json' } });
  if (!r.ok) throw new Error('Não consegui baixar o arquivo (erro ' + r.status + ').');
  return r.blob();
}

/* ---------- GitHub ---------- */
const caminhoUrl = (c) => c.split('/').map(encodeURIComponent).join('/');
function api(rota, op = {}, c = conn) {
  return fetch(API + c.repo + (rota ? '/' + rota : ''), {
    cache: 'no-store', ...op,
    headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + c.token, ...op.headers },
  });
}
class ErroApi extends Error { constructor(r, m) { super(m); this.status = r.status; } }
const base64 = (blob) => new Promise((ok, erro) => {
  const l = new FileReader(); l.onload = () => ok(l.result.slice(l.result.indexOf(',') + 1)); l.onerror = () => erro(l.error); l.readAsDataURL(blob);
});
const deBase64 = (t) => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

async function baixarDados(c = conn) {
  const r = await api('contents/' + ARQ, {}, c);
  if (r.status === 404) return { dados: null, sha: undefined };
  if (!r.ok) throw new ErroApi(r, 'Não consegui ler os dados (erro ' + r.status + ').');
  let j = await r.json();
  const sha = j.sha;
  if (j.encoding !== 'base64') { // acima de 1 MB a API só entrega pelo blob
    const b = await api('git/blobs/' + sha, {}, c);
    if (!b.ok) throw new ErroApi(b, 'Não consegui ler os dados (erro ' + b.status + ').');
    j = await b.json();
  }
  return { dados: JSON.parse(deBase64(j.content)), sha };
}
const enviar = (caminho, message, content, sha) => api('contents/' + caminhoUrl(caminho), { method: 'PUT', body: JSON.stringify({ message, content, sha }) });

async function enviarArquivos() {
  for (const a of estado.arquivos.filter((x) => !x.sha && !x.link)) {
    const blob = await bdLer(a.id).catch(() => null);
    if (!blob) continue; // está em outro aparelho
    const ext = (a.nome.match(/\.[a-z0-9]{1,8}$/i) || [''])[0].toLowerCase();
    const caminho = 'arquivos/' + a.id + ext;
    const conteudo = await base64(blob);
    let sha;
    for (let t = 0; t < 4 && !sha; t++) {
      const r = await enviar(caminho, 'Adiciona arquivo', conteudo);
      if (r.ok) sha = (await r.json()).content.sha;
      else if (r.status === 422) { // já tinha subido numa tentativa interrompida
        const e = await api('contents/' + caminhoUrl(caminho));
        if (e.ok) sha = (await e.json()).sha; else throw new ErroApi(r, 'O GitHub recusou o arquivo “' + a.nome + '”.');
      } else if (r.status !== 409) throw new ErroApi(r, 'Não consegui enviar “' + a.nome + '” (erro ' + r.status + ').');
    }
    if (!sha) throw new Error('Não consegui enviar “' + a.nome + '”. Vou tentar de novo.');
    const atual = estado.arquivos.find((x) => x.id === a.id);
    if (atual) Object.assign(atual, { sha, caminho, u: agora(atual.u) });
    else localStorage.setItem(K.lixo, JSON.stringify([...ler(K.lixo, []), caminho])); // apagado durante o envio
    gravarLocal();
    await bdApagar(a.id);
  }
}
async function esvaziarLixo() {
  for (const caminho of ler(K.lixo, [])) {
    const e = await api('contents/' + caminhoUrl(caminho));
    if (e.ok) {
      const r = await api('contents/' + caminhoUrl(caminho), { method: 'DELETE', body: JSON.stringify({ message: 'Remove arquivo', sha: (await e.json()).sha }) });
      if (!r.ok) return;
    } else if (e.status !== 404) return;
    localStorage.setItem(K.lixo, JSON.stringify(ler(K.lixo, []).filter((x) => x !== caminho)));
  }
}

let rodando = false, denovo = false;
export async function sincronizar() {
  if (!conn || demo) return;
  if (rodando) { denovo = true; return; }
  rodando = true;
  try {
    let ok = false;
    await enviarArquivos();
    for (let t = 0; t < 5 && !ok; t++) {
      const { dados, sha } = await baixarDados();
      const junto = mesclar(estado, dados || {});
      const novidade = canon(junto) !== canon(mesclar(estado, {}));
      estado = junto; gravarLocal();
      if (novidade) avisar('remoto');
      if (dados && canon(junto) === canon(dados)) { ok = true; break; }
      const r = await enviar(ARQ, 'Atualiza a obra', await base64(new Blob([JSON.stringify(junto, null, 1)])), sha);
      if (r.ok) ok = true;
      else if (r.status !== 409 && r.status !== 422) throw new ErroApi(r, 'Não consegui salvar no GitHub (erro ' + r.status + ').');
    }
    if (!ok) throw new Error('Outra pessoa está salvando ao mesmo tempo. Vou tentar de novo.');
    await esvaziarLixo();
    marcar('ok');
  } catch (e) {
    if (e.status === 401) marcar('erro', 'A chave do GitHub venceu ou foi cancelada. Crie outra e conecte de novo.');
    else if (e.status === 403) marcar('erro', 'O GitHub recusou: confira se a chave tem permissão “Contents: Read and write”.');
    else if (e instanceof TypeError) marcar('offline', 'Sem internet. Está salvo neste aparelho e vai subir quando a conexão voltar.');
    else marcar('erro', e.message);
  } finally {
    rodando = false;
    if (denovo) { denovo = false; sincronizar(); }
  }
}

export async function conectar(repo, token) {
  const c = { repo: repo.trim().replace(/^https:\/\/github\.com\//i, '').replace(/(\.git)?\/?$/, ''), token: token.trim() };
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) throw new Error('Escreva o repositório como dono/nome.');
  let r;
  try { r = await api('', {}, c); } catch { throw new Error('Não consegui falar com o GitHub. Confira a internet e se a chave foi colada inteira.'); }
  if (r.status === 401) throw new Error('O GitHub não aceitou essa chave. Confira se copiou inteira.');
  if (r.status === 404) throw new Error('Não achei esse repositório. Confira o nome e se a chave dá acesso a ele.');
  if (!r.ok) throw new Error('O GitHub respondeu com erro ' + r.status + '.');
  const info = await r.json();
  if (info.private !== true) throw new Error('Esse repositório é público: qualquer pessoa veria seus contratos. Use um repositório privado.');
  const { dados } = await baixarDados(c);
  // Quem entra numa obra que já existe não troca o nome nem o orçamento dela.
  if (dados?.config?.nome) estado.config = {};
  conn = c;
  localStorage.setItem(K.conn, JSON.stringify(c));
  marcar('salvando');
  await sincronizar();
}
export function desconectar() { conn = null; localStorage.removeItem(K.conn); marcar('local'); }

/* ---------- manter em dia ---------- */
if (!demo) {
  addEventListener('online', sincronizar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sincronizar(); else if (situacaoSync.tipo === 'salvando') { clearTimeout(timer); sincronizar(); } });
  setInterval(() => { if (!document.hidden) sincronizar(); }, 60000);
  addEventListener('storage', (e) => {
    if (e.key === K.dados && e.newValue) { estado = mesclar(estado, JSON.parse(e.newValue)); avisar('remoto'); }
    if (e.key === K.conn) { conn = ler(K.conn, null); marcar(conn ? 'pendente' : 'local'); sincronizar(); }
  });
}

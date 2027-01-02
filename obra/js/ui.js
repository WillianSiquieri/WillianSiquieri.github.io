/* Peças de tela: html com escape automático, ícones, avisos e formulários. */
import { lerValor, reais } from './nucleo.js';

class Cru { constructor(s) { this.s = s; } toString() { return this.s; } }
export const cru = (s) => new Cru(s);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const parte = (v) => v == null || v === false ? '' : v instanceof Cru ? v.s : Array.isArray(v) ? v.map(parte).join('') : esc(v);
export const html = (t, ...v) => new Cru(t.reduce((s, x, i) => s + x + (i < v.length ? parte(v[i]) : ''), ''));

const D = {
  inicio: 'M3 11 12 4l9 7M6 9v11h12V9M10 20v-6h4v6', semana: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M8 15l2.5 2.5L16 13',
  etapas: 'M4 6h9M4 12h13M4 18h6M17 6h3M14 18h6', gastos: 'M3 7h18v12H3zM3 7l12-4v4M16 13h2', cotacoes: 'M12 4v16M7 20h10M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z',
  arquivos: 'M3 6h7l2 2h9v11H3z', mais: 'M12 5v14M5 12h14', ajustes: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4h4V5zM6 15v4h4v-4z', editar: 'M4 20h4L20 8l-4-4L4 16zM14 6l4 4',
  ant: 'M15 5l-7 7 7 7', prox: 'M9 5l7 7-7 7', fechar: 'M6 6l12 12M18 6 6 18', telefone: 'M5 3h4l2 5-3 2a12 12 0 0 0 6 6l2-3 5 2v4c0 1-1 2-2 2C11 21 3 13 3 5c0-1 1-2 2-2z',
  anexo: 'M20 11l-8 8a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8', link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1', nuvem: 'M7 18a4 4 0 0 1 0-8 5.5 5.5 0 0 1 10.5-1A4.5 4.5 0 0 1 17 18zM12 16v-5M10 13l2-2 2 2',
  Vistoriar: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.5 15.5 21 21', 'Fechar fornecedor': 'M4 20h16M5 15c4-10 7-10 6-4s1 5 3 1 3-1 5-1', Comprar: 'M3 4h3l2 11h10l2-8H7M9 20h.01M17 20h.01', Pagar: 'M3 6h18v12H3zM3 10h18M7 15h3', Agendar: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2', Resolver: 'M5 12l5 5L20 7',
  conferir: 'M9 4h6v3H9zM9 5H5v16h14V5h-4M8 14l3 3 5-6',
  doc: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', imagem: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 4M15 9h.01',
};
export const icone = (n) => cru(`<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${D[n] || D.Resolver}"/></svg>`);

export function aviso(texto, erro) {
  const e = document.createElement('div');
  e.textContent = texto; if (erro) e.className = 'erro';
  document.getElementById('avisos').append(e);
  setTimeout(() => e.remove(), erro ? 7000 : 3500);
}

export function janela(titulo, corpo) {
  const d = document.createElement('dialog');
  d.setAttribute('aria-labelledby', 'jan-t');
  d.innerHTML = html`<div class="jan"><header><h2 id="jan-t">${titulo}</h2><button type="button" class="so" data-x aria-label="Fechar">${icone('fechar')}</button></header>${corpo}</div>`;
  d.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) d.close(); });
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  return d;
}

export const confirmar = (titulo, texto, botao = 'Apagar') => new Promise((ok) => {
  const d = janela(titulo, html`<p>${texto}</p><footer><button type="button" class="b" data-x>Cancelar</button><button type="button" class="b perigo" data-sim>${botao}</button></footer>`);
  let r = false;
  d.querySelector('[data-sim]').onclick = () => { r = true; d.close(); };
  d.addEventListener('close', () => ok(r));
});

const campo = (c, v) => {
  const id = 'f-' + c.k.replace(/\W/g, '_'), a = cru(`id="${id}" name="${esc(c.k)}"${c.obr ? ' required' : ''}`);
  const dica = c.dica && html`<small>${c.dica}</small>`;
  if (c.t === 'nota') return html`<fieldset class="campo"><legend>${c.l}</legend><div class="notas">${[0, 1, 2, 3, 4, 5].map((n) => html`<label><input type="radio" name="${c.k}" value="${n}" ${(v || 0) === n && cru('checked')}><span>${n || 'Sem nota'}</span></label>`)}</div></fieldset>`;
  if (c.t === 'sim') return html`<label class="campo marca"><input type="checkbox" ${a} ${v && cru('checked')}> <span>${c.l}${dica}</span></label>`;
  let e;
  if (c.t === 'texto') e = html`<textarea ${a} rows="${c.linhas || 2}" placeholder="${c.ex || ''}">${v ?? ''}</textarea>`;
  else if (c.t === 'escolha') e = html`<select ${a}>${c.op.map(([x, n]) => html`<option value="${x}" ${x === (v ?? '') && cru('selected')}>${n}</option>`)}</select>`;
  else if (c.t === 'valor') e = html`<span class="rs"><i>R$</i><input ${a} inputmode="decimal" autocomplete="off" placeholder="0,00" value="${v == null ? '' : reais(v).replace(/^R\$\s*/, '')}"></span>`;
  else if (c.t === 'faixa') e = html`<span class="faixa"><input type="range" min="0" max="100" step="5" ${a} value="${v || 0}"><output>${v || 0}%</output></span>`;
  else e = html`<input type="${{ data: 'date', numero: 'number', senha: 'password', tel: 'tel' }[c.t] || 'text'}" ${c.t === 'numero' && cru('min="0" step="1"')} ${a} ${c.lista && html`list="${id}-l"`} autocomplete="off" placeholder="${c.ex || ''}" value="${v ?? ''}">${c.lista && html`<datalist id="${id}-l">${c.lista.map((x) => html`<option value="${x}"></option>`)}</datalist>`}`;
  return html`<div class="campo ${c.meio && 'meio'}"><label for="${id}">${c.l}</label>${e}${dica}</div>`;
};
export const campos = (lista, val = {}) => html`<div class="campos">${lista.map((c) => campo(c, val[c.k]))}</div>`;

export function lerCampos(form, lista) {
  const r = {};
  for (const c of lista) {
    const e = form.elements[c.k];
    if (c.t === 'sim') { r[c.k] = e.checked; continue; }
    let v = e.value.trim();
    if (c.t === 'valor') { v = lerValor(v); if (Number.isNaN(v)) throw new Error(`“${c.l}” precisa ser um valor, como 1.500,00.`); }
    if (c.t === 'numero') v = v === '' ? null : Number(v);
    if (c.t === 'faixa' || c.t === 'nota') v = Number(v);
    if (c.obr && (v === '' || v === null)) throw new Error(`Preencha “${c.l}”.`);
    r[c.k] = v;
  }
  return r;
}

export function formulario({ titulo, intro, lista, val, salvar, apagar, botao = 'Salvar' }) {
  const d = janela(titulo, html`<form>${intro}${campos(lista, val)}<p class="msg" role="alert"></p><footer>${apagar && html`<button type="button" class="b perigo esq" data-apagar>Apagar</button>`}<button type="button" class="b" data-x>Cancelar</button><button class="b p">${botao}</button></footer></form>`);
  const f = d.querySelector('form');
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const b = f.querySelector('.p'), m = f.querySelector('.msg');
    m.textContent = ''; b.disabled = true;
    try { await salvar(lerCampos(f, lista)); d.close(); } catch (er) { m.textContent = er.message; } finally { b.disabled = false; }
  });
  if (apagar) f.querySelector('[data-apagar]').onclick = async () => { if (await apagar()) d.close(); };
  return d;
}
document.addEventListener('input', (e) => { if (e.target.type === 'range') { const o = e.target.parentElement.querySelector('output'); if (o) o.textContent = e.target.value + '%'; } });

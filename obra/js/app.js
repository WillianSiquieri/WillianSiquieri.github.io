import * as N from './nucleo.js';
import * as S from './sync.js';
import { html, cru, icone, aviso, janela, confirmar, campos, lerCampos, formulario } from './ui.js';
import { exemplo } from './exemplo.js';

const { reais, fmtData, hoje, somarDias } = N;
const app = document.getElementById('app');
const e = () => S.estado;
const achar = (col, id) => e()[col].find((x) => x.id === id);
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const TIPOS = ['Vistoriar', 'Fechar fornecedor', 'Comprar', 'Pagar', 'Agendar', 'Resolver'];
const TIPOS_ARQ = ['Contrato', 'Escopo', 'Cronograma', 'Planta', 'Orçamento', 'Nota fiscal', 'Foto', 'Garantia', 'Outro'];
const ABAS = [['inicio', 'Início'], ['semana', 'Semana'], ['etapas', 'Etapas'], ['gastos', 'Gastos'], ['cotacoes', 'Cotações'], ['arquivos', 'Arquivos']];
// Estado só da tela (filtros, semana visível).
const v = { semana: N.segunda(hoje()), gStatus: '', gCat: '', gBusca: '', cVer: 'comparar', fBusca: '', aTipo: '', aBusca: '', tTipo: 'Resolver', tDia: '' };

/* ---------- peças ---------- */
const bt = (a, texto, { id = '', cls = '', ic, rotulo } = {}) => html`<button type="button" class="${cls || 'b'}" data-a="${a}" data-id="${id}" ${rotulo && html`aria-label="${rotulo}" title="${rotulo}"`}>${ic && icone(ic)}${texto}</button>`;
const titulo = (t, sub, acoes) => html`<header class="tit"><div><h1>${t}</h1>${sub && html`<p>${sub}</p>`}</div><div class="acoes">${acoes}</div></header>`;
const vazio = (t, p, b) => html`<div class="vazio"><strong>${t}</strong><p>${p}</p>${b}</div>`;
const nomeForn = (id) => achar('fornecedores', id)?.nome || '';
const nomeEtapa = (id) => achar('etapas', id)?.nome || '';
const op = (l, nada) => [['', nada], ...l.map((x) => [x.id, x.nome])];
const opEtapas = () => op(N.ordemEtapas(e().etapas), 'Nenhuma');
const opCats = () => op([...e().categorias].sort((a, b) => a.nome.localeCompare(b.nome)), 'Sem categoria');
const nomesForn = () => e().fornecedores.map((f) => f.nome).sort((a, b) => a.localeCompare(b));
const igual = (a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0;
const contem = (t, q) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(q.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
/* Acha o fornecedor pelo nome ou cadastra um novo. */
function fornPorNome(nome, especialidade = '') {
  if (!nome) return '';
  const f = e().fornecedores.find((x) => igual(x.nome, nome));
  return f ? f.id : S.guardar('fornecedores', { nome, especialidade });
}
const linkSeguro = (l) => { try { const u = new URL(l); return ['https:', 'http:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };

function tarefa(t, { dia } = {}) {
  const atrasada = !t.feito && t.data && t.data < hoje();
  const det = [t.tipo, nomeEtapa(t.etapaId), t.quem, dia && t.data && fmtData(t.data, { weekday: 'short', day: 'numeric', month: 'short' })].filter(Boolean).join(' · ');
  return html`<li class="tar ${t.feito && 'feito'}"><input type="checkbox" data-c="tarefa" data-id="${t.id}" ${t.feito && cru('checked')} aria-label="Concluir: ${t.titulo}">
    <button type="button" class="corpo" data-a="tarefa" data-id="${t.id}"><span>${t.titulo}</span><small>${icone(t.tipo)}${det}</small>${t.obs && html`<small>${t.obs}</small>`}</button>
    ${atrasada && bt('tarefa-hoje', 'Trazer para hoje', { id: t.id, cls: 'b mini' })}</li>`;
}
const pagamento = (g) => html`<li class="tar"><input type="checkbox" data-c="pago" data-id="${g.id}" ${g.pago && cru('checked')} aria-label="Marcar como pago: ${g.descricao}">
  <button type="button" class="corpo" data-a="gasto" data-id="${g.id}"><span>${g.descricao}</span><small>${icone('Pagar')}${g.data && g.data < hoje() ? 'Venceu' : 'Vence'} ${fmtData(g.data)}${nomeForn(g.fornecedorId) && ' · ' + nomeForn(g.fornecedorId)}</small></button><b class="num">${reais(g.valor)}</b></li>`;

/* Conferências pendentes num intervalo de dias, juntas por etapa. */
function aConferir(de, ate) {
  const m = new Map();
  for (const y of e().verificacoes) {
    if (y.feito) continue;
    const d = N.diaDeConferir(e(), y);
    if (!d || d < de || d > ate) continue;
    const k = d + '|' + (y.etapaId || ''); m.set(k, { dia: d, etapaId: y.etapaId || '', n: (m.get(k)?.n || 0) + 1 });
  }
  return [...m.values()].sort((a, b) => a.dia.localeCompare(b.dia));
}
const linhaConf = (g, dia) => html`<li class="marco"><a class="corpo" href="#etapas/${g.etapaId || 'geral'}"><span>${icone('conferir')}Conferir ${plural(g.n, 'item', 'itens')}: ${g.etapaId ? nomeEtapa(g.etapaId) : 'durante toda a obra'}</span>${dia && html`<small>${g.dia < hoje() ? 'Era para' : 'Até'} ${fmtData(g.dia, { weekday: 'short', day: 'numeric', month: 'short' })}</small>`}</a></li>`;
/* O que começa, termina e precisa ser conferido num dia, uma linha por etapa. */
function marcos(d) {
  const conf = aConferir(d, d), n = (id) => conf.find((g) => g.etapaId === id)?.n || 0;
  const l = N.ordemEtapas(e().etapas).map((x) => [[x.inicio === d && !(x.progresso > 0) && 'Começa', x.fim === d && x.progresso < 100 && 'Termina'].filter(Boolean).join(' e '), x]);
  return [...l.filter(([t, x]) => t || n(x.id)).map(([t, x]) => html`<li class="marco"><a class="corpo" href="#etapas/${x.id}"><span>${icone(t ? 'etapas' : 'conferir')}${t || 'Conferir'}: ${x.nome}</span>${n(x.id) > 0 && html`<small>${plural(n(x.id), 'item', 'itens')} para conferir</small>`}</a></li>`), ...conf.filter((g) => !nomeEtapa(g.etapaId)).map((g) => linhaConf(g))];
}

const planta = cru(`<svg class="planta" viewBox="0 0 560 330" aria-hidden="true"><g class="piso"><path d="M20 20h210v130H20z"/></g><g class="movel"><path d="M44 44h70v34H44zM44 52h70M150 20h80v26h-80zM204 46v50h26M166 33h10M186 33h10M60 176h64v92H60zM60 196h64M68 181h20v10H68zM96 181h20v10H96zM300 44h34v72h-34zM300 56h34M352 62a22 22 0 1 0 44 0 22 22 0 1 0-44 0zM346 130h60v22h-60zM450 40h70v92h-70zM450 62h70M456 45h26v12h-26zM488 45h26v12h-26zM268 236h54v60h-54zM295 250a10 10 0 1 0 .1 0M350 276h24v20h-24zM362 262a9 11 0 1 0 .1 0M430 210h90v24h-90zM430 270h90v26h-90z"/></g><g class="parede"><path d="M20 20h520v290H20zM230 20v84M230 150H20M180 150v40M180 232v78M430 20v56M430 122v28h110M250 190h150v120M250 190v44M250 276v34M400 190h20M462 190h78"/></g><g class="porta"><path d="M230 104a46 46 0 0 1-46 46M180 190a42 42 0 0 0-42 42h42M430 76a46 46 0 0 0-46 46h46M250 234a42 42 0 0 0-42 42h42M420 190a42 42 0 0 1 42 42v-42"/></g></svg>`);

function trena() {
  const p = N.progresso(e()), z = N.prazo(e());
  return html`<div class="trena" role="img" aria-label="Andamento da obra: ${p}%${z !== null && `. Prazo decorrido: ${z}%`}">
    <div class="fita" style="width:${Math.max(p, 2)}%"></div><div class="marcas">${[0, 25, 50, 75, 100].map((n) => html`<span style="left:${n}%">${n}</span>`)}</div>
    ${z !== null && html`<i class="agora" style="left:${z}%"></i>`}</div>
    <p class="ler"><b>${p}%</b> da obra feita${z !== null && html` <span><i></i> ${z}% do prazo passou</span>`}</p>`;
}

/* ---------- telas ---------- */
const telas = {
  inicio() {
    const s = e(), h = hoje(), r = N.resumo(s), fimSem = somarDias(h, 7);
    const tar = s.tarefas.filter((t) => !t.feito && t.data && t.data <= fimSem).sort((a, b) => a.data.localeCompare(b.data));
    const pag = s.gastos.filter((g) => !g.pago && g.data).sort((a, b) => a.data.localeCompare(b.data)).slice(0, 4);
    const abertas = s.cotacoes.filter((c) => !c.escolhida);
    const et = N.ordemEtapas(s.etapas).filter((x) => ['andamento', 'atrasada', 'comecar'].includes(N.situacao(x)));
    const conf = aConferir('', fimSem), prox = N.ordemEtapas(s.etapas).find((x) => x.inicio > h && !x.progresso);
    const falta = s.config.fim ? N.entre(h, s.config.fim) : null;
    return html`<section class="capa"><div class="txt"><h1>${s.config.nome}</h1>
      <p>${falta === null ? 'Defina a data de entrega nos ajustes para acompanhar o prazo.' : falta > 0 ? `${falta === 1 ? 'Falta 1 dia' : `Faltam ${falta} dias`} para a entrega, em ${fmtData(s.config.fim, { day: 'numeric', month: 'long' })}.` : falta === 0 ? 'A entrega é hoje.' : `A entrega era ${fmtData(s.config.fim, { day: 'numeric', month: 'long' })}.`}</p>${trena()}</div>${planta}</section>
    <div class="duas"><div>
      <section><h2>Próximos 7 dias <a href="#semana">Ver a semana</a></h2>${tar.length ? html`<ul class="lista">${tar.map((t) => tarefa(t, { dia: true }))}</ul>` : vazio('Nenhuma tarefa nos próximos 7 dias', 'Anote o que precisa vistoriar, comprar ou fechar.', bt('tarefa', 'Nova tarefa', { ic: 'mais' }))}</section>
      ${conf.length > 0 && html`<section><h2>Conferir na obra</h2><ul class="lista">${conf.map((g) => linhaConf(g, true))}</ul></section>`}
      <section><h2>Etapas em curso <a href="#etapas">Ver todas</a></h2>${et.length ? html`<ul class="lista">${et.map((x) => html`<li><a class="corpo linha tres" href="#etapas/${x.id}"><span>${x.nome}</span><span class="barra"><i style="width:${x.progresso}%"></i></span><b class="num">${x.progresso}%</b></a></li>`)}</ul>` : html`<p class="suave">${prox ? html`Nenhuma etapa em curso. A próxima é <a href="#etapas/${prox.id}">${prox.nome}</a>, ${fmtData(prox.inicio)}.` : 'Nenhuma etapa começou ainda.'}</p>`}</section>
    </div><div>
      <section class="din"><h2>Dinheiro <a href="#gastos">Ver gastos</a></h2>${dinheiro(r)}</section>
      <section><h2>Próximos pagamentos</h2>${pag.length ? html`<ul class="lista">${pag.map(pagamento)}</ul>` : html`<p class="suave">Nenhum pagamento em aberto.</p>`}</section>
      <section><h2>Falta decidir <a href="#cotacoes">Comparar</a></h2>${abertas.length ? html`<ul class="lista">${abertas.map((c) => { const ps = s.propostas.filter((p) => p.cotacaoId === c.id), vs = ps.map((p) => p.valor).filter(Boolean); return html`<li><a class="corpo linha" href="#cotacoes/${c.id}"><span>${c.nome}</span><small>${ps.length ? plural(ps.length, 'opção', 'opções') : 'sem opções ainda'}${vs.length > 0 && ` · a partir de ${reais(Math.min(...vs))}`}</small></a></li>`; })}</ul>` : html`<p class="suave">Nenhuma cotação aberta.</p>`}</section>
    </div></div>`;
  },

  semana() {
    const s = e(), h = hoje(), ini = v.semana, dias = Array.from({ length: 7 }, (_, i) => somarDias(ini, i)), fim = dias[6];
    const atual = ini === N.segunda(h);
    const doDia = (d) => s.tarefas.filter((t) => t.data === d).sort((a, b) => !!a.feito - !!b.feito || (a.u || 0) - (b.u || 0));
    const atras = s.tarefas.filter((t) => !t.feito && t.data && t.data < (ini < h ? ini : h) && !dias.includes(t.data)).sort((a, b) => a.data.localeCompare(b.data));
    const sem = s.tarefas.filter((t) => !t.data), todas = s.tarefas.filter((t) => dias.includes(t.data)), feitas = todas.filter((t) => t.feito).length;
    const confAtras = aConferir('', somarDias(ini < h ? ini : h, -1));
    return html`${titulo(atual ? 'O que fazer esta semana' : `Semana de ${fmtData(ini)}`, `${fmtData(ini)} a ${fmtData(fim)}${todas.length ? ` · ${feitas} de ${plural(todas.length, 'tarefa feita', 'tarefas feitas')}` : ''}`,
      html`${bt('sem-ant', '', { cls: 'so', ic: 'ant', rotulo: 'Semana anterior' })}${!atual && bt('sem-hoje', 'Hoje')}${bt('sem-prox', '', { cls: 'so', ic: 'prox', rotulo: 'Próxima semana' })}`)}
    <form class="rapida" data-f="tarefa"><label class="oculto" for="r-t">O que precisa ser feito?</label><input id="r-t" name="titulo" required placeholder="O que precisa ser feito?" autocomplete="off">
      <label class="oculto" for="r-k">Tipo</label><select id="r-k" name="tipo">${TIPOS.map((t) => html`<option ${t === v.tTipo && cru('selected')}>${t}</option>`)}</select>
      <label class="oculto" for="r-d">Dia</label><input id="r-d" name="data" type="date" value="${v.tDia || (atual ? h : ini)}"><button class="b p">${icone('mais')}Anotar</button></form>
    <div class="duas larga"><div class="dias">${dias.map((d) => { const ts = doDia(d), gs = s.gastos.filter((g) => !g.pago && g.data === d), ms = marcos(d); return html`<section class="dia ${d === h && 'hoje'}"><h2><b>${N.data(d).getDate()}</b><span>${d === h ? 'Hoje' : fmtData(d, { weekday: 'long' }).replace('-feira', '')}</span></h2><div>${ts.length + gs.length + ms.length ? html`<ul class="lista">${ts.map((t) => tarefa(t))}${gs.map(pagamento)}${ms}</ul>` : html`<p class="suave">Livre</p>`}</div>${bt('tarefa-dia', '', { id: d, cls: 'so', ic: 'mais', rotulo: 'Nova tarefa em ' + fmtData(d) })}</section>`; })}</div>
    <div>${atras.length + confAtras.length > 0 && html`<section><h2>Ficou para trás</h2><ul class="lista">${atras.map((t) => tarefa(t, { dia: true }))}${confAtras.map((g) => linhaConf(g, true))}</ul></section>`}
      <section><h2>Sem dia marcado</h2>${sem.length ? html`<ul class="lista">${sem.map((t) => tarefa(t))}</ul>` : html`<p class="suave">Tarefas sem data aparecem aqui.</p>`}</section></div></div>`;
  },

  etapas(id) {
    if (id === 'geral') return conferencia(null);
    if (id && achar('etapas', id)) return conferencia(achar('etapas', id));
    const s = e(), h = hoje(), l = N.ordemEtapas(s.etapas), ds = l.flatMap((x) => [x.inicio, x.fim]).filter(Boolean).sort();
    const a = ds[0], b = ds.at(-1), tot = a && a < b ? N.entre(a, b) + 1 : 0, pos = (d) => N.entre(a, d) / tot * 100;
    const meses = []; if (tot) for (let m = a.slice(0, 8) + '01'; m <= b; m = N.somarMeses(m, 1)) if (m >= a) meses.push(m);
    if (tot && a.slice(8) > '01' && (!meses[0] || pos(meses[0]) > 10)) meses.unshift(a); // primeiro mês, começado no meio
    const passo = Math.ceil(meses.length / 6);
    const ROT = { concluida: 'Concluída', atrasada: 'Atrasada', andamento: 'Em andamento', comecar: 'Era para ter começado', fazer: 'A fazer' };
    return html`${titulo('Andamento da obra', `${l.filter((x) => x.progresso >= 100).length} de ${plural(l.length, 'etapa concluída', 'etapas concluídas')}`, bt('etapa', 'Nova etapa', { cls: 'b p', ic: 'mais' }))}
    <section class="faixa-cor">${trena()}</section>
    <a class="geral" href="#etapas/geral"><span><b>Durante toda a obra</b><small>Regras e cuidados que valem em todas as etapas</small></span>${contagem('')}${icone('prox')}</a>
    ${l.length ? html`<div class="gantt">${tot > 0 && html`<div class="eixo" aria-hidden="true"><div>${meses.filter((_, i) => i % passo === 0).map((m) => html`<span style="left:${pos(m)}%">${fmtData(m, { month: 'short' })}</span>`)}</div></div>`}
    ${l.map((x) => { const st = N.situacao(x), ok = !!(tot && x.inicio && x.fim); return html`<article class="etapa ${st}"><a class="corpo" href="#etapas/${x.id}"><span>${x.nome}</span><small>${ROT[st]}${periodo(x) && ' · ' + periodo(x)}</small>${contagem(x.id)}</a>
      <div class="tempo">${ok ? html`<span class="bar" style="left:${pos(x.inicio)}%;width:${(N.entre(x.inicio, x.fim) + 1) / tot * 100}%"><i style="width:${x.progresso}%"></i></span>` : html`<small>${periodo(x) ? '' : 'Sem datas marcadas'}</small>`}${ok && h >= a && h <= b && html`<i class="agora" style="left:${pos(h)}%"></i>`}</div>
      <span class="faixa"><input type="range" min="0" max="100" step="5" value="${x.progresso}" data-c="progresso" data-id="${x.id}" aria-label="Andamento de ${x.nome}"><output>${x.progresso}%</output></span></article>`; })}</div><p class="suave">O total é a média das etapas. A linha vertical marca hoje.</p>` : vazio('Nenhuma etapa', 'Divida a obra em partes, como demolição, elétrica e pintura.', bt('etapa', 'Nova etapa', { ic: 'mais' }))}`;
  },

  gastos() {
    const s = e(), r = N.resumo(s), cats = N.porCategoria(s), max = Math.max(1, ...cats.map((c) => Math.max(c.previsto, c.pago + c.aPagar)));
    const l = gastosFiltrados(), grupos = Map.groupBy ? Map.groupBy(l, (g) => (g.data || '').slice(0, 7)) : l.reduce((m, g) => { const k = (g.data || '').slice(0, 7); m.set(k, [...(m.get(k) || []), g]); return m; }, new Map());
    const somaPrev = cats.reduce((t, c) => t + c.previsto, 0);
    return html`${titulo('Gastos da obra', '', html`${bt('csv', 'Exportar planilha')}${bt('gasto', 'Novo gasto', { cls: 'b p', ic: 'mais' })}`)}
    <section class="din grande">${dinheiro(r)}</section>
    <section><h2>Por categoria ${bt('categoria', 'Nova categoria', { cls: 'lk' })}</h2>
      ${cats.length ? html`<p class="legenda"><span class="l1">Pago</span><span class="l2">A pagar</span><span class="l3">Previsto</span></p><ul class="cats">${cats.map((c) => { const u = c.pago + c.aPagar, sobra = c.previsto - u, linha = html`<span>${c.nome}</span><span class="trilho" title="Pago ${reais(c.pago)} · A pagar ${reais(c.aPagar)} · Previsto ${reais(c.previsto)}"><i class="prev" style="width:${c.previsto / max * 100}%"></i><i class="pg" style="width:${c.pago / max * 100}%"></i><i class="ap" style="left:${c.pago / max * 100}%;width:${c.aPagar / max * 100}%"></i></span><small><b>${reais(u)}</b> ${c.previsto ? html`de ${reais(c.previsto)}${sobra < 0 && html` <em>${reais(-sobra)} acima</em>`}` : u ? 'sem previsão' : 'definir previsão'}</small>`; return html`<li>${c.id ? html`<button type="button" data-a="categoria" data-id="${c.id}">${linha}</button>` : html`<div>${linha}</div>`}</li>`; })}</ul>
      ${s.config.orcamento > 0 && somaPrev > s.config.orcamento && html`<p class="alerta">A soma das previsões (${reais(somaPrev)}) passa do orçamento total (${reais(s.config.orcamento)}).</p>`}` : html`<p class="suave">Crie categorias para ver onde o dinheiro está indo.</p>`}</section>
    <section><h2>Lançamentos</h2><div class="filtros"><label class="oculto" for="g-b">Buscar</label><input id="g-b" type="search" placeholder="Buscar gasto ou fornecedor" value="${v.gBusca}" data-v="gBusca"><label class="oculto" for="g-s">Situação</label><select id="g-s" data-v="gStatus">${[['', 'Pagos e a pagar'], ['pago', 'Só pagos'], ['aberto', 'Só a pagar']].map(([x, n]) => html`<option value="${x}" ${x === v.gStatus && cru('selected')}>${n}</option>`)}</select><label class="oculto" for="g-c">Categoria</label><select id="g-c" data-v="gCat"><option value="">Todas as categorias</option>${opCats().slice(1).map(([x, n]) => html`<option value="${x}" ${x === v.gCat && cru('selected')}>${n}</option>`)}</select></div>
      ${l.length ? [...grupos].map(([m, gs]) => html`<h3>${m ? fmtData(m + '-01', { month: 'long', year: 'numeric' }) : 'Sem data'}<b class="num">${reais(gs.reduce((t, g) => t + g.valor, 0))}</b></h3><ul class="lista">${gs.map((g) => html`<li class="tar"><input type="checkbox" data-c="pago" data-id="${g.id}" ${g.pago && cru('checked')} aria-label="Pago: ${g.descricao}"><button type="button" class="corpo" data-a="gasto" data-id="${g.id}"><span>${g.descricao}</span><small>${[g.pago ? 'Pago' : g.data && g.data < hoje() ? 'Vencido' : 'A pagar', fmtData(g.data), achar('categorias', g.categoriaId)?.nome, nomeForn(g.fornecedorId), g.forma].filter(Boolean).join(' · ')}</small></button><b class="num">${reais(g.valor)}</b></li>`)}</ul>`)
        : s.gastos.length ? html`<p class="suave">Nenhum gasto com esses filtros.</p>` : vazio('Nenhum gasto lançado', 'Lance o que já pagou e o que ainda vai pagar.', bt('gasto', 'Novo gasto', { ic: 'mais' }))}</section>`;
  },

  cotacoes(id) {
    const c = id && achar('cotacoes', id);
    if (c) return comparacao(c);
    const s = e(), hist = v.cVer === 'historico';
    const abas = html`<div class="seg" role="group" aria-label="Ver">${[['comparar', 'Comparar'], ['historico', 'Todos os fornecedores']].map(([x, n]) => html`<button type="button" data-a="ver" data-id="${x}" aria-pressed="${x === v.cVer}">${n}</button>`)}</div>`;
    if (hist) {
      const l = s.fornecedores.filter((f) => contem([f.nome, f.especialidade, f.contato, f.obs].join(' '), v.fBusca)).sort((a, b) => (a.especialidade || 'zz').localeCompare(b.especialidade || 'zz') || a.nome.localeCompare(b.nome));
      return html`${titulo('Fornecedores', 'O histórico fica aqui para a próxima obra, inclusive de quem não foi escolhido.', bt('fornecedor', 'Novo fornecedor', { cls: 'b p', ic: 'mais' }))}${abas}
      <div class="filtros"><label class="oculto" for="f-b">Buscar</label><input id="f-b" type="search" placeholder="Buscar por nome ou especialidade" value="${v.fBusca}" data-v="fBusca"></div>
      ${l.length ? html`<ul class="lista">${l.map((f) => { const ps = s.propostas.filter((p) => p.fornecedorId === f.id && achar('cotacoes', p.cotacaoId)), pago = s.gastos.filter((g) => g.fornecedorId === f.id && g.pago).reduce((t, g) => t + g.valor, 0); return html`<li class="forn"><button type="button" class="corpo" data-a="fornecedor" data-id="${f.id}"><span>${f.nome}</span><small>${[f.especialidade, f.contato, f.indicacao && 'indicação: ' + f.indicacao].filter(Boolean).join(' · ') || 'Toque para completar o cadastro'}</small>
        ${ps.map((p) => { const k = achar('cotacoes', p.cotacaoId); return html`<small>${k.nome}: ${p.valor ? reais(p.valor) : 'sem valor'} · ${k.escolhida === p.id ? html`<b>contratado</b>` : k.escolhida ? 'não escolhido' : 'em análise'}</small>`; })}${f.obs && html`<small>${f.obs}</small>`}</button>
        <div class="lado">${f.avaliacao > 0 && html`<b>Nota ${f.avaliacao} de 5</b>`}${f.contrataria && html`<small>${{ sim: 'Contrataria de novo', nao: 'Não contrataria de novo' }[f.contrataria]}</small>`}${pago > 0 && html`<small>Pago ${reais(pago)}</small>`}${fone(f)}</div></li>`; })}</ul>` : vazio(s.fornecedores.length ? 'Ninguém com esse nome' : 'Nenhum fornecedor ainda', 'Quem entra numa comparação também aparece aqui.', '')}`;
    }
    const l = [...s.cotacoes].sort((a, b) => !!a.escolhida - !!b.escolhida || a.nome.localeCompare(b.nome));
    return html`${titulo('Cotações', 'Uma comparação para cada coisa que vocês precisam contratar ou comprar.', bt('cotacao', 'Nova cotação', { cls: 'b p', ic: 'mais' }))}${abas}
    ${l.length ? html`<div class="cots">${l.map((c) => { const ps = s.propostas.filter((p) => p.cotacaoId === c.id), vs = ps.map((p) => p.valor).filter(Boolean), g = ps.find((p) => p.id === c.escolhida); return html`<a class="cot ${g && 'fechada'}" href="#cotacoes/${c.id}"><h2>${c.nome}</h2>${g ? html`<p>Fechado com <b>${nomeForn(g.fornecedorId)}</b></p><strong>${reais(g.valor)}</strong>` : html`<p>${ps.length ? plural(ps.length, 'opção', 'opções') + (vs.length < ps.length ? `, ${vs.length} com valor` : '') : 'Adicione a primeira opção'}</p><strong>${vs.length === 0 ? 'Em aberto' : vs.length === 1 ? reais(vs[0]) : `${reais(Math.min(...vs))} a ${reais(Math.max(...vs))}`}</strong>`}</a>`; })}</div>` : vazio('Nenhuma cotação', 'Crie uma para marceneiro, piso, pintor…', bt('cotacao', 'Nova cotação', { ic: 'mais' }))}`;
  },

  arquivos() {
    const s = e(), l = s.arquivos.filter((a) => (!v.aTipo || a.tipo === v.aTipo) && contem([a.nome, a.tipo, nomeForn(a.fornecedorId), nomeEtapa(a.etapaId)].join(' '), v.aBusca)).sort((a, b) => (b.data || '').localeCompare(a.data || '') || a.nome.localeCompare(b.nome));
    return html`${titulo('Arquivos', 'Contratos, plantas, notas e fotos da obra.', html`${bt('link', 'Adicionar link', { ic: 'link' })}<label class="b p" tabindex="0" role="button" data-arq>${icone('mais')}Adicionar arquivo<input type="file" multiple data-c="arquivos" class="oculto" tabindex="-1"></label>`)}
    <div class="filtros"><label class="oculto" for="a-b">Buscar</label><input id="a-b" type="search" placeholder="Buscar arquivo" value="${v.aBusca}" data-v="aBusca"></div>
    <div class="chips" role="group" aria-label="Tipo">${[['', 'Todos'], ...TIPOS_ARQ.map((t) => [t, t])].map(([x, n]) => { const q = x ? s.arquivos.filter((a) => a.tipo === x).length : s.arquivos.length; return html`<button type="button" data-a="tipo-arq" data-id="${x}" aria-pressed="${x === v.aTipo}">${n} ${q > 0 && html`<small>${q}</small>`}</button>`; })}</div>
    ${l.length ? html`<ul class="lista">${l.map(linhaArq)}</ul>` : vazio(s.arquivos.length ? 'Nada com esse filtro' : 'Nenhum arquivo ainda', 'Arraste arquivos para cá ou use o botão. Cada um pode ter até 40 MB; para maiores, guarde um link.', '')}`;
  },
};

const dinheiro = (r) => html`<p class="gasto"><b>${reais(r.pago)}</b> já gastos${r.previsto > 0 && ` de ${reais(r.previsto)}`}</p>
  ${r.previsto > 0 && html`<div class="trilho total"><i class="pg" style="width:${Math.min(100, r.pago / r.previsto * 100)}%"></i><i class="ap" style="left:${Math.min(100, r.pago / r.previsto * 100)}%;width:${Math.max(0, Math.min(100 - r.pago / r.previsto * 100, r.aPagar / r.previsto * 100))}%"></i></div>`}
  <dl><div><dt>A pagar</dt><dd>${reais(r.aPagar)}</dd></div>${r.previsto > 0 ? html`<div class="${r.livre < 0 && 'neg'}"><dt>${r.livre < 0 ? 'Acima do orçamento' : 'Ainda livre'}</dt><dd>${reais(Math.abs(r.livre))}</dd></div>` : html`<div><dt>Orçamento</dt><dd>${bt('ajustes', 'Definir', { cls: 'lk' })}</dd></div>`}</dl>`;

const fone = (f) => { const n = (f?.telefone || '').replace(/\D/g, ''); return n.length >= 8 && html`<a href="tel:${n}">${icone('telefone')}${f.telefone}</a>`; };
const linhaArq = (a) => { const sub = [a.tipo, fmtData(a.data), nomeForn(a.fornecedorId), nomeEtapa(a.etapaId), a.tamanho && (a.tamanho > 1e6 ? (a.tamanho / 1e6).toFixed(1).replace('.', ',') + ' MB' : Math.ceil(a.tamanho / 1e3) + ' KB'), !a.link && !a.sha && S.conn && 'aguardando envio'].filter(Boolean).join(' · ');
  const miolo = html`${icone(a.link ? 'link' : a.tipo === 'Foto' ? 'imagem' : 'doc')}<span>${a.nome}<small>${sub}</small></span>`, l = a.link && linkSeguro(a.link);
  return html`<li class="arq">${l ? html`<a class="corpo" href="${l}" target="_blank" rel="noopener noreferrer">${miolo}</a>` : html`<button type="button" class="corpo" data-a="abrir" data-id="${a.id}">${miolo}</button>`}${bt('arquivo', '', { id: a.id, cls: 'so', ic: 'editar', rotulo: 'Editar ' + a.nome })}</li>`; };

function gastosFiltrados() {
  return e().gastos.filter((g) => (!v.gStatus || (v.gStatus === 'pago') === !!g.pago) && (!v.gCat || g.categoriaId === v.gCat) && contem(g.descricao + ' ' + nomeForn(g.fornecedorId), v.gBusca)).sort((a, b) => (b.data || '').localeCompare(a.data || '') || (b.u || 0) - (a.u || 0));
}

const periodo = (x) => x.inicio && x.fim ? `${fmtData(x.inicio)} a ${fmtData(x.fim)}` : x.inicio ? `começa ${fmtData(x.inicio)}` : x.fim ? `até ${fmtData(x.fim)}` : '';
const verifs = (etapaId) => e().verificacoes.filter((x) => (x.etapaId || '') === etapaId).sort((a, b) => (a.ordem ?? 1e9) - (b.ordem ?? 1e9) || (a.id < b.id ? -1 : 1));
const contagem = (etapaId) => { const l = verifs(etapaId), n = l.filter((x) => x.feito).length; return l.length > 0 && html`<small class="conta ${n === l.length && 'tudo'}">${n} de ${l.length} conferidos</small>`; };
/* Página de uma etapa (ou das regras gerais, sem etapa) com o que conferir. */
function conferencia(x) {
  const eid = x?.id || '', dia = (y) => N.diaDeConferir(e(), y), l = verifs(eid).sort((a, b) => (dia(a) || '9999').localeCompare(dia(b) || '9999')), falta = l.filter((y) => !y.feito), ok = l.filter((y) => y.feito), tarefas = x ? e().tarefas.filter((t) => t.etapaId === eid && !t.feito) : [];
  const item = (y) => html`<li class="tar ${y.feito && 'feito'}"><input type="checkbox" data-c="verificacao" data-id="${y.id}" ${y.feito && cru('checked')} aria-label="Conferido: ${y.texto}"><button type="button" class="corpo" data-a="verificacao" data-id="${y.id}"><span>${y.texto}</span>${!y.feito && dia(y) && html`<small class="${dia(y) < hoje() && 'tarde'}">${icone('semana')}${y.quando === 'inicio' ? 'Antes de começar: ' : 'Até '}${fmtData(dia(y), { weekday: 'short', day: 'numeric', month: 'short' })}</small>`}${y.obs && html`<small>${y.obs}</small>`}${y.feito && y.feitoEm && html`<small>Conferido em ${fmtData(y.feitoEm)}</small>`}</button>${!y.feito && bt('verif-tarefa', '', { id: y.id, cls: 'so', ic: 'semana', rotulo: 'Pôr na agenda da semana' })}</li>`;
  return html`<a class="volta" href="#etapas">${icone('ant')}Etapas</a>${titulo(x ? x.nome : 'Durante toda a obra', x ? [periodo(x), nomeForn(x.fornecedorId)].filter(Boolean).join(' · ') : 'Regras e cuidados que valem em todas as etapas', x && bt('etapa', 'Editar etapa', { id: x.id, ic: 'editar' }))}
  ${x && html`<div class="anda"><b>Andamento</b><span class="faixa"><input type="range" min="0" max="100" step="5" value="${x.progresso || 0}" data-c="progresso" data-id="${x.id}" aria-label="Andamento de ${x.nome}"><output>${x.progresso || 0}%</output></span></div>`}${x?.obs && html`<p class="nota">${x.obs}</p>`}
  <section><h2>Conferir ${l.length > 0 && html`<small>${ok.length} de ${l.length}</small>`}</h2>
  <form class="rapida curta" data-f="verificar" data-id="${eid}"><label class="oculto" for="v-t">Novo item para conferir</label><input id="v-t" name="texto" required placeholder="Novo item para conferir" autocomplete="off"><button class="b p">${icone('mais')}Adicionar</button></form>
  ${falta.length ? html`<ul class="lista">${falta.map(item)}</ul>` : l.length ? html`<p class="suave pronto">Tudo conferido.</p>` : html`<p class="suave pronto">Nada para conferir ainda. Anote acima o que não pode passar.</p>`}</section>
  ${ok.length > 0 && html`<section><h2>Já conferido</h2><ul class="lista">${ok.map(item)}</ul></section>`}
  ${tarefas.length > 0 && html`<section><h2>Tarefas desta etapa</h2><ul class="lista">${tarefas.map((t) => tarefa(t, { dia: true }))}</ul></section>`}`;
}

function comparacao(c) {
  const s = e(), ps = s.propostas.filter((p) => p.cotacaoId === c.id).sort((a, b) => (b.id === c.escolhida) - (a.id === c.escolhida) || (a.valor || Infinity) - (b.valor || Infinity) || 0);
  const m = N.destaques(ps), max = Math.max(...ps.map((p) => p.valor || 0)), venc = ps.find((p) => p.id === c.escolhida);
  const txt = (k) => (p) => p[k];
  const linhas = [
    ['Valor', (p) => p.valor ? html`<strong class="preco">${reais(p.valor)}</strong><span class="barra"><i style="width:${p.valor / max * 100}%"></i></span>${p.valor === m.valor ? html`<mark>Menor preço</mark>` : m.valor && html`<small>${reais(p.valor - m.valor)} a mais (${Math.round((p.valor / m.valor - 1) * 100)}%)</small>`}` : html`<span class="suave">Esperando o orçamento</span>`],
    ['Prazo', (p) => p.prazo ? html`${plural(p.prazo, 'dia', 'dias')} ${p.prazo === m.prazo && html`<mark>Mais rápido</mark>`}` : ''],
    ['Nossa nota', (p) => p.nota ? html`${p.nota} de 5 ${p.nota === m.nota && html`<mark>Preferido</mark>`}` : ''],
    ...(c.criterios || []).map((k) => [k, (p) => p.extras?.[k]]),
    ['Pagamento', txt('pagamento')], ['Garantia', txt('garantia')], ['Inclui', txt('inclui')], ['Não inclui', txt('naoInclui')], ['Pontos fortes', txt('pros')], ['Pontos fracos', txt('contras')],
    ['Contato', (p) => { const f = achar('fornecedores', p.fornecedorId); return f && (f.telefone || f.contato) ? html`${f.contato} ${fone(f)}` : ''; }],
    ['Arquivos', (p) => html`${s.arquivos.filter((a) => a.fornecedorId === p.fornecedorId).map((a) => { const l = a.link && linkSeguro(a.link); return l ? html`<a class="lk" href="${l}" target="_blank" rel="noopener noreferrer">${a.nome}</a>` : bt('abrir', a.nome, { id: a.id, cls: 'lk' }); })}<label class="lk" tabindex="0" role="button" data-arq>Anexar<input type="file" multiple data-c="arquivos" data-forn="${p.fornecedorId}" class="oculto" tabindex="-1"></label>`],
  ];
  return html`<a class="volta" href="#cotacoes">${icone('ant')}Cotações</a>${titulo(c.nome, venc ? '' : ps.length > 1 ? `${ps.length} opções para comparar` : 'Adicione as opções para comparar lado a lado', html`${bt('cotacao', 'Editar', { id: c.id, ic: 'editar' })}${bt('proposta', 'Adicionar opção', { id: '', cls: 'b p', ic: 'mais' })}`)}
  ${venc && html`<section class="decisao"><div><p>Fechado com</p><h2>${nomeForn(venc.fornecedorId)} por ${reais(venc.valor)}</h2><p>${c.decididaEm && fmtData(c.decididaEm, { day: 'numeric', month: 'long', year: 'numeric' }) + '. '}${c.motivo}</p></div>${bt('reabrir', 'Reabrir', { id: c.id })}</section>`}
  ${ps.length ? html`<div class="rola" tabindex="0" role="region" aria-label="Tabela de comparação"><table class="comp" style="--n:${ps.length}"><thead><tr><td></td>${ps.map((p) => html`<th scope="col" class="${p.id === c.escolhida && 'venc'}"><button type="button" class="corpo" data-a="proposta" data-id="${p.id}">${nomeForn(p.fornecedorId)}${icone('editar')}</button></th>`)}</tr></thead>
    <tbody>${linhas.map(([n, f]) => html`<tr><th scope="row">${n}</th>${ps.map((p) => html`<td class="${p.id === c.escolhida && 'venc'}">${f(p) || html`<span class="nd">não informado</span>`}</td>`)}</tr>`)}
    ${!venc && html`<tr class="fim"><td></td>${ps.map((p) => html`<td>${bt('fechar', 'Fechar com este', { id: p.id, cls: 'b p' })}</td>`)}</tr>`}</tbody></table></div>` : vazio('Nenhuma opção ainda', 'Cadastre cada fornecedor com valor, prazo e o que está incluído. Pode deixar o valor em branco enquanto espera o orçamento.', bt('proposta', 'Adicionar opção', { ic: 'mais' }))}`;
}

/* ---------- moldura ---------- */
const SYNC = { demo: 'Exemplo: nada é salvo', local: 'Salvo só neste aparelho', pendente: 'Conectando…', salvando: 'Salvando…', ok: 'Salvo no GitHub', offline: 'Sem internet', erro: 'Não sincronizou' };
const rota = () => { const [a, id] = location.hash.slice(1).split('/'); return [telas[a] ? a : 'inicio', id]; };
const pilula = () => html`${icone('nuvem')}<span>${SYNC[S.situacaoSync.tipo]}</span>`;
let adiado = false;

function desenhar() {
  if (!e().config.nome) return boasVindas();
  const [a, id] = rota();
  if (!app.querySelector('main')) app.innerHTML = html`<nav aria-label="Principal"><strong class="marca">Nossa obra</strong>${ABAS.map(([k, n]) => html`<a href="#${k}" data-aba="${k}">${icone(k)}<span>${n}</span></a>`)}</nav><div class="col"><div class="topo"><button type="button" class="sync" data-a="conexao"></button>${bt('ajustes', '', { cls: 'so', ic: 'ajustes', rotulo: 'Ajustes da obra' })}</div><main></main></div>`;
  for (const l of app.querySelectorAll('[data-aba]')) l.toggleAttribute('aria-current', l.dataset.aba === a);
  // Mantém foco e rolagem da tabela ao redesenhar.
  const at = document.activeElement, main = app.querySelector('main'), fid = main.contains(at) && at.id, chave = main.contains(at) && !fid && at.dataset.a && [at.dataset.a, at.dataset.id], sel = fid && at.type === 'search' ? at.selectionStart : null, rol = main.querySelector('.rola')?.scrollLeft;
  main.innerHTML = telas[a](id);
  if (rol) { const r = main.querySelector('.rola'); if (r) r.scrollLeft = rol; }
  if (fid) { const n = document.getElementById(fid); n?.focus({ preventScroll: true }); if (sel !== null) n?.setSelectionRange(sel, sel); }
  else if (chave) [...main.querySelectorAll('[data-a]')].find((x) => x.dataset.a === chave[0] && x.dataset.id === chave[1])?.focus({ preventScroll: true });
  status();
}
function status() {
  const p = app.querySelector('.sync');
  if (p) { p.className = 'sync ' + S.situacaoSync.tipo; p.innerHTML = pilula(); p.title = S.situacaoSync.texto; }
}

const CAMPOS_OBRA = [{ k: 'nome', l: 'Nome da obra', obr: true, ex: 'Nosso apartamento' }, { k: 'inicio', l: 'Início', t: 'data', meio: true }, { k: 'fim', l: 'Entrega prevista', t: 'data', meio: true }, { k: 'orcamento', l: 'Orçamento total', t: 'valor', dica: 'Pode deixar para depois.' }];
const conferirObra = (x) => { if (x.inicio && x.fim && x.fim < x.inicio) throw new Error('A entrega precisa ser depois do início.'); };
function boasVindas() {
  if (app.querySelector('.bv')) return;
  app.innerHTML = html`<div class="bv"><div class="lado-cor">${planta}<h1>Vamos organizar a sua obra</h1><p>Tarefas da semana, gastos, comparação de fornecedores e documentos num lugar só.</p></div>
  <form data-f="comecar"><h2>Comece por aqui</h2>${campos([...CAMPOS_OBRA, { k: 'sug', l: 'Já trazer etapas e categorias comuns de reforma', t: 'sim', dica: cru(' Você pode mudar ou apagar tudo depois.') }], { sug: true })}<p class="msg" role="alert"></p><button class="b p">Criar a obra</button>
  <p class="suave">Já começou em outro aparelho? ${bt('conexao', 'Conecte este também', { cls: 'lk' })}. Quer ver antes? <a href="?exemplo">Abra um exemplo</a>.</p></form></div>`;
}

/* ---------- formulários ---------- */
const apagarReg = (col, id, nome, extra = '') => async () => { if (!await confirmar(`Apagar “${nome}”?`, 'Isso vale para todos os aparelhos conectados. ' + extra)) return false; S.apagar(col, id); aviso('Apagado'); return true; };

const abrir = {
  tarefa(id, pre = {}) {
    const t = achar('tarefas', id);
    formulario({ titulo: t ? 'Editar tarefa' : 'Nova tarefa', val: t || { tipo: 'Resolver', data: hoje(), ...pre }, lista: [{ k: 'titulo', l: 'O que precisa ser feito?', obr: true, ex: 'Ex.: comprar o piso' }, { k: 'tipo', l: 'Tipo', t: 'escolha', op: TIPOS.map((x) => [x, x]), meio: true }, { k: 'data', l: 'Dia', t: 'data', meio: true }, { k: 'etapaId', l: 'Etapa', t: 'escolha', op: opEtapas(), meio: true }, { k: 'quem', l: 'Quem faz', meio: true, lista: [...new Set(e().tarefas.map((x) => x.quem).filter(Boolean))] }, { k: 'obs', l: 'Observações', t: 'texto' }],
      salvar: (x) => { S.guardar('tarefas', { ...(t ? { id: t.id } : { feito: false }), ...x }); }, apagar: t && apagarReg('tarefas', t.id, t.titulo) });
  },
  etapa(id) {
    const t = achar('etapas', id);
    formulario({ titulo: t ? 'Editar etapa' : 'Nova etapa', val: t ? { ...t, forn: nomeForn(t.fornecedorId) } : {}, lista: [{ k: 'nome', l: 'Nome', obr: true }, { k: 'inicio', l: 'Começa', t: 'data', meio: true }, { k: 'fim', l: 'Termina', t: 'data', meio: true }, { k: 'progresso', l: 'Andamento', t: 'faixa' }, { k: 'forn', l: 'Quem executa', lista: nomesForn() }, { k: 'obs', l: 'Observações', t: 'texto' }],
      salvar: ({ forn, ...x }) => { if (x.inicio && x.fim && x.fim < x.inicio) throw new Error('O fim precisa ser depois do começo.'); S.guardar('etapas', { ...(t ? { id: t.id } : { ordem: e().etapas.length }), ...x, fornecedorId: fornPorNome(forn) }); }, apagar: t && (async () => { if (!await apagarReg('etapas', t.id, t.nome, 'A lista do que conferir nela também some.')()) return false; for (const y of verifs(t.id)) S.apagar('verificacoes', y.id); location.hash = 'etapas'; return true; }) });
  },
  verificacao(id) {
    const t = achar('verificacoes', id);
    formulario({ titulo: 'Item para conferir', val: t, lista: [{ k: 'texto', l: 'O que conferir', t: 'texto', linhas: 3, obr: true }, { k: 'obs', l: 'Anotações', t: 'texto', dica: 'O que viram, o que falta corrigir, com quem falaram.' }, { k: 'etapaId', l: 'Etapa', t: 'escolha', op: op(N.ordemEtapas(e().etapas), 'Durante toda a obra') }, { k: 'quando', l: 'Quando conferir', t: 'escolha', op: [['', 'Sem data'], ['inicio', 'Antes de a etapa começar'], ['fim', 'Até o fim da etapa'], ['data', 'Num dia específico']], meio: true }, { k: 'data', l: 'Dia específico', t: 'data', meio: true }], salvar: (x) => { if (x.quando === 'data' && !x.data) throw new Error('Escolha o dia.'); if (x.data && x.data !== (t.data || '')) x.quando = 'data'; S.guardar('verificacoes', { id, ...x }); }, apagar: apagarReg('verificacoes', id, t.texto) });
  },
  categoria(id) {
    const t = achar('categorias', id);
    formulario({ titulo: t ? t.nome : 'Nova categoria', val: t, lista: [{ k: 'nome', l: 'Nome', obr: true }, { k: 'previsto', l: 'Quanto pretendem gastar', t: 'valor' }], salvar: (x) => { S.guardar('categorias', { ...(t && { id: t.id }), ...x }); }, apagar: t && apagarReg('categorias', t.id, t.nome, 'Os gastos continuam, sem categoria.') });
  },
  gasto(id) {
    const t = achar('gastos', id);
    formulario({ titulo: t ? 'Editar gasto' : 'Novo gasto', val: t ? { ...t, forn: nomeForn(t.fornecedorId) } : { data: hoje(), pago: true, parcelas: 1 }, lista: [{ k: 'descricao', l: 'Descrição', obr: true, ex: 'Ex.: porcelanato da sala' }, { k: 'valor', l: t ? 'Valor' : 'Valor total', t: 'valor', obr: true, meio: true }, { k: 'data', l: 'Data ou vencimento', t: 'data', obr: true, meio: true }, { k: 'categoriaId', l: 'Categoria', t: 'escolha', op: opCats(), meio: true }, { k: 'forma', l: 'Forma', t: 'escolha', op: ['', 'Pix', 'Cartão', 'Boleto', 'Transferência', 'Dinheiro'].map((x) => [x, x || 'Não informada']), meio: true }, { k: 'forn', l: 'Fornecedor', lista: nomesForn(), meio: true }, ...(t ? [] : [{ k: 'parcelas', l: 'Parcelas mensais', t: 'numero', meio: true }]), { k: 'pago', l: t ? 'Já foi pago' : 'Já foi pago (a primeira parcela, se houver várias)', t: 'sim' }, { k: 'obs', l: 'Observações', t: 'texto' }],
      salvar: ({ forn, parcelas, ...x }) => {
        const n = t ? 1 : parcelas || 1; if (n > 60 || !Number.isInteger(n)) throw new Error('Use de 1 a 60 parcelas.');
        x.fornecedorId = fornPorNome(forn);
        if (t) S.guardar('gastos', { id: t.id, ...x }); else lancar(x, n);
      }, apagar: t && apagarReg('gastos', t.id, t.descricao) });
  },
  cotacao(id) {
    const t = achar('cotacoes', id);
    formulario({ titulo: t ? 'Editar cotação' : 'Nova cotação', val: t ? { ...t, criterios: (t.criterios || []).join('\n') } : {}, lista: [{ k: 'nome', l: 'O que vão contratar ou comprar?', obr: true, ex: 'Ex.: marcenaria' }, { k: 'categoriaId', l: 'Categoria nos gastos', t: 'escolha', op: opCats() }, { k: 'criterios', l: 'O que mais comparar', t: 'texto', linhas: 4, ex: 'Material\nFerragens', dica: 'Um por linha. Valor, prazo, pagamento, garantia e o que inclui já fazem parte.' }],
      salvar: (x) => { const r = S.guardar('cotacoes', { ...(t && { id: t.id }), ...x, criterios: [...new Set(x.criterios.split('\n').map((l) => l.trim()).filter(Boolean))] }); if (!t) location.hash = 'cotacoes/' + r; },
      apagar: t && (async () => {
        if (!await confirmar(`Apagar “${t.nome}”?`, 'A comparação e os valores de cada opção somem. Os fornecedores continuam no cadastro.')) return false;
        for (const p of e().propostas.filter((p) => p.cotacaoId === t.id)) S.apagar('propostas', p.id);
        S.apagar('cotacoes', t.id); location.hash = 'cotacoes'; return true;
      }) });
  },
  proposta(id) {
    const t = achar('propostas', id), c = achar('cotacoes', t ? t.cotacaoId : rota()[1]), f = t && achar('fornecedores', t.fornecedorId), ks = c.criterios || [];
    formulario({ titulo: t ? nomeForn(t.fornecedorId) : `Nova opção para ${c.nome}`, val: t ? { ...t, forn: f?.nome, telefone: f?.telefone, ...Object.fromEntries(ks.map((k, i) => ['x' + i, t.extras?.[k]])) } : {}, lista: [{ k: 'forn', l: 'Fornecedor', obr: true, lista: nomesForn() }, { k: 'telefone', l: 'Telefone', t: 'tel', meio: true }, { k: 'valor', l: 'Valor', t: 'valor', meio: true }, { k: 'prazo', l: 'Prazo em dias', t: 'numero', meio: true }, { k: 'garantia', l: 'Garantia', meio: true }, { k: 'pagamento', l: 'Condição de pagamento', ex: 'Ex.: 40% de entrada e 3 vezes' }, ...ks.map((k, i) => ({ k: 'x' + i, l: k })), { k: 'inclui', l: 'O que inclui', t: 'texto' }, { k: 'naoInclui', l: 'O que não inclui', t: 'texto' }, { k: 'pros', l: 'Pontos fortes', t: 'texto', meio: true }, { k: 'contras', l: 'Pontos fracos', t: 'texto', meio: true }, { k: 'nota', l: 'Nossa nota', t: 'nota' }],
      salvar: ({ forn, telefone, ...x }) => {
        const extras = { ...(t?.extras || {}) }; ks.forEach((k, i) => { extras[k] = x['x' + i]; delete x['x' + i]; });
        // Ao editar, corrigir o nome renomeia o cadastro, a não ser que já exista outro com ele.
        const outro = e().fornecedores.find((y) => igual(y.nome, forn));
        let fid = outro?.id || f?.id;
        if (!fid) fid = S.guardar('fornecedores', { nome: forn, especialidade: c.nome, telefone }); else S.guardar('fornecedores', { id: fid, nome: forn, ...((telefone || fid === f?.id) && { telefone }) });
        if (e().propostas.some((p) => p.cotacaoId === c.id && p.fornecedorId === fid && p.id !== t?.id)) throw new Error('Esse fornecedor já está nesta comparação.');
        S.guardar('propostas', { ...(t && { id: t.id }), ...x, extras, cotacaoId: c.id, fornecedorId: fid });
      },
      apagar: t && (async () => { if (!await confirmar(`Tirar “${nomeForn(t.fornecedorId)}” da comparação?`, 'Os valores desta opção somem. O cadastro do fornecedor continua.', 'Tirar')) return false; if (c.escolhida === t.id) S.guardar('cotacoes', { id: c.id, escolhida: '', decididaEm: '' }); S.apagar('propostas', t.id); return true; }) });
  },
  fornecedor(id) {
    const t = achar('fornecedores', id);
    formulario({ titulo: t ? t.nome : 'Novo fornecedor', val: t, lista: [{ k: 'nome', l: 'Nome', obr: true }, { k: 'especialidade', l: 'Especialidade', meio: true, lista: [...new Set(e().fornecedores.map((f) => f.especialidade).filter(Boolean))] }, { k: 'contato', l: 'Falar com', meio: true }, { k: 'telefone', l: 'Telefone', t: 'tel', meio: true }, { k: 'email', l: 'E-mail ou Instagram', meio: true }, { k: 'indicacao', l: 'Quem indicou' }, { k: 'avaliacao', l: 'Nota do serviço', t: 'nota' }, { k: 'contrataria', l: 'Contrataria de novo?', t: 'escolha', op: [['', 'Ainda não sei'], ['sim', 'Sim'], ['nao', 'Não']] }, { k: 'obs', l: 'Como foi? O que lembrar na próxima obra?', t: 'texto', linhas: 3 }],
      salvar: (x) => { if (e().fornecedores.some((f) => igual(f.nome, x.nome) && f.id !== t?.id)) throw new Error('Já existe um fornecedor com esse nome.'); S.guardar('fornecedores', { ...(t && { id: t.id }), ...x }); },
      apagar: t && (async () => { if (e().propostas.some((p) => p.fornecedorId === t.id)) { aviso('Ele está numa comparação. Tire de lá antes de apagar.', true); return false; } return apagarReg('fornecedores', t.id, t.nome)(); }) });
  },
  arquivo(id) {
    const t = achar('arquivos', id);
    formulario({ titulo: 'Editar arquivo', val: { ...t, forn: nomeForn(t.fornecedorId) }, lista: camposArq(t.link !== undefined), salvar: ({ forn, ...x }) => { checarLink(x); S.guardar('arquivos', { id, ...x, fornecedorId: fornPorNome(forn) }); }, apagar: apagarReg('arquivos', id, t.nome, t.link ? '' : 'O histórico do repositório privado ainda guarda uma cópia.') });
  },
  link() { formulario({ titulo: 'Adicionar link', val: { tipo: 'Outro', data: hoje() }, lista: camposArq(true), salvar: ({ forn, ...x }) => { checarLink(x); S.guardar('arquivos', { ...x, fornecedorId: fornPorNome(forn) }); } }); },
  fechar(id) {
    const p = achar('propostas', id), c = achar('cotacoes', p.cotacaoId);
    formulario({ titulo: `Fechar com ${nomeForn(p.fornecedorId)}`, botao: 'Fechar negócio', val: { valor: p.valor, parcelas: 1, data: hoje(), lancar: true }, lista: [{ k: 'valor', l: 'Valor combinado', t: 'valor', obr: true }, { k: 'motivo', l: 'Por que escolheram este?', t: 'texto', dica: 'Fica no histórico para a próxima obra.' }, { k: 'lancar', l: 'Lançar nos gastos como “a pagar”', t: 'sim' }, { k: 'parcelas', l: 'Parcelas mensais', t: 'numero', meio: true }, { k: 'data', l: 'Primeiro pagamento', t: 'data', meio: true }],
      salvar: (x) => {
        const n = x.parcelas || 1; if (n > 60) throw new Error('Use de 1 a 60 parcelas.');
        if (x.lancar && !x.data) throw new Error('Escolha a data do primeiro pagamento.');
        S.guardarVarios([['propostas', { id, valor: x.valor }], ['cotacoes', { id: c.id, escolhida: id, motivo: x.motivo, decididaEm: hoje() }]]);
        if (x.lancar) lancar({ descricao: `${c.nome}: ${nomeForn(p.fornecedorId)}`, valor: x.valor, data: x.data, categoriaId: c.categoriaId || '', fornecedorId: p.fornecedorId, pago: false }, n);
        aviso('Negócio fechado');
      } });
  },
  ajustes() {
    const d = formulario({ titulo: 'Ajustes da obra', val: e().config, lista: CAMPOS_OBRA, salvar: (x) => { conferirObra(x); S.guardarConfig(x); } });
    d.querySelector('form').insertAdjacentHTML('beforebegin', html`<div class="extra">${bt('conexao', 'Conexão com o GitHub', { ic: 'nuvem' })}${bt('backup', 'Baixar cópia dos dados')}<label class="b" tabindex="0" role="button" data-arq>Restaurar cópia<input type="file" accept=".json,application/json" data-c="restaurar" class="oculto" tabindex="-1"></label></div>`);
  },
  conexao() {
    if (S.demo) { location.href = location.pathname; return; }
    const { texto } = S.situacaoSync;
    if (S.conn) {
      const d = janela('Conexão com o GitHub', html`<p>Os dados e arquivos ficam no repositório privado <b>${S.conn.repo}</b>.</p>${texto && html`<p class="alerta">${texto}</p>`}<p>Para usar em outro celular ou computador, abra este mesmo endereço nele e conecte com o mesmo repositório e a mesma chave.</p><footer><button type="button" class="b perigo esq" data-des>Desconectar</button><button type="button" class="b" data-x>Fechar</button><button type="button" class="b p" data-ja>Sincronizar agora</button></footer>`);
      d.querySelector('[data-ja]').onclick = () => { S.sincronizar(); d.close(); };
      d.querySelector('[data-des]').onclick = async () => { if (await confirmar('Desconectar este aparelho?', 'A chave é esquecida aqui. Os dados já carregados continuam neste navegador e no GitHub.', 'Desconectar')) { S.desconectar(); d.close(); } };
      return;
    }
    const dono = location.hostname.endsWith('.github.io') ? location.hostname.split('.')[0] : '', url = `https://github.com/new?name=obra-dados&visibility=private${dono && '&owner=' + dono}`;
    formulario({ titulo: 'Guardar no GitHub', botao: 'Conectar', val: { repo: dono && dono + '/obra-dados' },
      intro: html`${texto && html`<p class="alerta">${texto}</p>`}<p>Sem conectar, tudo fica só neste navegador. Conectando, vocês veem a mesma obra em todos os aparelhos.</p><ol class="passos"><li><a href="${url}" target="_blank" rel="noopener">Crie um repositório privado</a> chamado <b>obra-dados</b>. Se já criou, pule.</li><li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Crie uma chave de acesso</a>. Em <i>Repository access</i>, escolha só o <b>obra-dados</b>. Em <i>Permissions</i>, adicione <b>Contents</b> com <b>Read and write</b>.</li><li>Cole a chave aqui. Ela fica guardada só neste aparelho.</li></ol>`,
      lista: [{ k: 'repo', l: 'Repositório', obr: true, ex: 'dono/obra-dados' }, { k: 'token', l: 'Chave de acesso', t: 'senha', obr: true, ex: 'github_pat_…' }],
      salvar: async (x) => { await S.conectar(x.repo, x.token); if (S.situacaoSync.tipo === 'ok') aviso('Conectado e sincronizado'); else { const m = S.situacaoSync.texto; S.desconectar(); throw new Error(m || 'Não consegui sincronizar.'); } desenhar(); } });
  },
};
const camposArq = (link, varios) => [...(varios ? [] : [{ k: 'nome', l: 'Nome', obr: true }]), ...(link ? [{ k: 'link', l: 'Endereço', obr: true, ex: 'https://' }] : []), { k: 'tipo', l: 'Tipo', t: 'escolha', op: TIPOS_ARQ.map((x) => [x, x]), meio: true }, { k: 'data', l: 'Data', t: 'data', meio: true }, { k: 'forn', l: 'Fornecedor', lista: nomesForn(), meio: true }, { k: 'etapaId', l: 'Etapa', t: 'escolha', op: opEtapas(), meio: true }];
const checarLink = (x) => { if (x.link !== undefined && !linkSeguro(x.link)) throw new Error('O endereço precisa começar com https://'); };

function lancar(x, n) {
  const vs = N.parcelar(x.valor, n);
  S.guardarVarios(vs.map((valor, i) => ['gastos', { ...x, valor, descricao: n > 1 ? `${x.descricao} (${i + 1}/${n})` : x.descricao, data: N.somarMeses(x.data, i), pago: !!x.pago && i === 0 }]));
}

function adicionarArquivos(files, fornId) {
  const grandes = files.filter((f) => f.size > S.LIMITE);
  if (grandes.length) aviso(`${grandes.map((f) => f.name).join(', ')} passa de 40 MB. Guarde no Drive e adicione o link.`, true);
  files = files.filter((f) => f.size <= S.LIMITE);
  if (!files.length) return;
  const tipo = files.every((f) => f.type.startsWith('image/')) ? 'Foto' : fornId ? 'Orçamento' : /contrat/i.test(files[0].name) ? 'Contrato' : /plant/i.test(files[0].name) ? 'Planta' : 'Outro';
  formulario({ titulo: files.length === 1 ? 'Adicionar arquivo' : `Adicionar ${files.length} arquivos`, intro: html`<p class="suave">${files.map((f) => f.name).join(', ')}</p>`, val: { tipo, data: hoje(), forn: nomeForn(fornId) }, lista: camposArq(false, true),
    salvar: async ({ forn, ...x }) => { const fornecedorId = fornPorNome(forn); for (const f of files) await S.guardarArquivo(f, { ...x, fornecedorId, nome: f.name }); aviso(S.conn ? 'Guardado. Enviando para o GitHub…' : 'Guardado neste aparelho'); } });
}

const baixar = (blob, nome) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); };
// Só estes tipos abrem na tela; o resto (html, svg…) só baixa, para nunca rodar código de um arquivo aqui.
const VER = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };
async function verArquivo(a) {
  const d = janela(a.nome, html`<div class="ver"><p>Abrindo…</p></div>`), area = d.querySelector('.ver');
  try {
    const bruto = await S.abrirArquivo(a), ext = (a.caminho || a.nome).split('.').pop().toLowerCase(), mime = VER[ext] || VER[a.nome.split('.').pop().toLowerCase()];
    const url = URL.createObjectURL(new Blob([bruto], { type: mime || 'application/octet-stream' }));
    d.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url), 60000));
    const nome = /\.[a-z0-9]{1,8}$/i.test(a.nome) || !a.caminho?.includes('.') ? a.nome : `${a.nome}.${ext}`;
    area.innerHTML = html`${mime?.startsWith('image/') && html`<img src="${url}" alt="${a.nome}">`}<footer><a class="b" href="${url}" download="${nome}">Baixar</a>${mime && html`<a class="b p" href="${url}" target="_blank" rel="noopener">Abrir</a>`}</footer>`;
  } catch (er) { area.innerHTML = html`<p class="alerta">${er.message}</p>`; }
}

/* ---------- ações ---------- */
const acoes = {
  ...abrir,
  'tarefa-dia': (d) => abrir.tarefa('', { data: d }),
  'verif-tarefa': (id) => { const y = achar('verificacoes', id); abrir.tarefa('', { titulo: y.texto, tipo: 'Vistoriar', etapaId: y.etapaId || '', data: [N.diaDeConferir(e(), y), hoje()].sort().at(-1) }); },
  'tarefa-hoje': (id) => S.guardar('tarefas', { id, data: hoje() }),
  'sem-ant': () => { v.semana = somarDias(v.semana, -7); v.tDia = ''; desenhar(); }, 'sem-prox': () => { v.semana = somarDias(v.semana, 7); v.tDia = ''; desenhar(); }, 'sem-hoje': () => { v.semana = N.segunda(hoje()); v.tDia = ''; desenhar(); },
  ver: (x) => { v.cVer = x; desenhar(); }, 'tipo-arq': (x) => { v.aTipo = x; desenhar(); },
  abrir: (id) => verArquivo(achar('arquivos', id)),
  async reabrir(id) { if (await confirmar('Reabrir esta cotação?', 'A escolha é desfeita. Os pagamentos já lançados continuam nos gastos; apague lá os que não valem mais.', 'Reabrir')) S.guardar('cotacoes', { id, escolhida: '', decididaEm: '' }); },
  csv() {
    // Aspas simples na frente de = + - @ evita que a planilha execute o texto como fórmula.
    const q = (x) => `"${String(x ?? '').replace(/^[=+\-@\t]/, "'$&").replace(/"/g, '""')}"`;
    const l = gastosFiltrados().map((g) => [g.data, g.descricao, achar('categorias', g.categoriaId)?.nome, nomeForn(g.fornecedorId), g.forma, g.pago ? 'Pago' : 'A pagar', g.valor.toFixed(2).replace('.', ',')]);
    baixar(new Blob(['\ufeff' + [['Data', 'Descrição', 'Categoria', 'Fornecedor', 'Forma', 'Situação', 'Valor'], ...l].map((r) => r.map(q).join(';')).join('\r\n')], { type: 'text/csv' }), `gastos-${hoje()}.csv`);
  },
  backup() { baixar(new Blob([JSON.stringify(e(), null, 1)], { type: 'application/json' }), `obra-${hoje()}.json`); },
};
document.addEventListener('click', (ev) => { const b = ev.target.closest('[data-a]'); if (b && acoes[b.dataset.a]) acoes[b.dataset.a](b.dataset.id); });
document.addEventListener('keydown', (ev) => { if ((ev.key === 'Enter' || ev.key === ' ') && ev.target.matches?.('[data-arq]')) { ev.preventDefault(); ev.target.querySelector('input').click(); } });
document.addEventListener('change', async (ev) => {
  const t = ev.target, { c, id } = t.dataset;
  if (c === 'tarefa') S.guardar('tarefas', { id, feito: t.checked, feitoEm: t.checked ? hoje() : '' });
  if (c === 'verificacao') S.guardar('verificacoes', { id, feito: t.checked, feitoEm: t.checked ? hoje() : '' });
  if (c === 'pago') S.guardar('gastos', { id, pago: t.checked });
  if (c === 'progresso') S.guardar('etapas', { id, progresso: Number(t.value) });
  if (c === 'arquivos') { const f = [...t.files]; t.value = ''; adicionarArquivos(f, t.dataset.forn); }
  if (c === 'restaurar' && t.files[0]) {
    try {
      const d = JSON.parse(await t.files[0].text());
      if (!d?.remendos && (!d?.config || !Array.isArray(d.gastos))) throw 0;
      if (await confirmar(d.resumo ? 'Atualizar a obra?' : 'Restaurar esta cópia?', d.resumo || 'Ela é somada ao que já existe. Em cada item, vale a edição mais recente.', d.resumo ? 'Atualizar' : 'Restaurar')) { await S.importar(d); aviso(d.resumo ? 'Obra atualizada' : 'Cópia restaurada'); }
    } catch { aviso('Esse arquivo não é uma cópia da obra.', true); }
    t.value = '';
  }
  if (t.dataset.v && t.tagName === 'SELECT') { v[t.dataset.v] = t.value; desenhar(); }
});
document.addEventListener('input', (ev) => { const k = ev.target.dataset?.v; if (k && ev.target.type === 'search') { v[k] = ev.target.value; desenhar(); } });
document.addEventListener('submit', async (ev) => {
  const f = ev.target, k = f.dataset.f;
  if (!k) return;
  ev.preventDefault();
  if (k === 'tarefa') {
    const x = lerCampos(f, [{ k: 'titulo' }, { k: 'tipo' }, { k: 'data' }]);
    if (!x.titulo) return;
    v.tTipo = x.tipo; v.tDia = x.data;
    if (x.data) v.semana = N.segunda(x.data);
    S.guardar('tarefas', { ...x, feito: false });
  }
  if (k === 'verificar') {
    const { texto } = lerCampos(f, [{ k: 'texto' }]);
    if (texto) S.guardar('verificacoes', { texto, etapaId: f.dataset.id, feito: false, quando: 'fim', ordem: Date.now() });
  }
  if (k === 'comecar') {
    try {
      const { sug, ...x } = lerCampos(f, [...CAMPOS_OBRA, { k: 'sug', t: 'sim' }]);
      conferirObra(x);
      if (sug) await S.importar(N.sugestoes());
      S.guardarConfig(x);
      scrollTo(0, 0);
    } catch (er) { f.querySelector('.msg').textContent = er.message; }
  }
});
// Arrastar e soltar na aba de arquivos.
addEventListener('dragover', (ev) => ev.preventDefault());
addEventListener('drop', (ev) => { ev.preventDefault(); if (rota()[0] === 'arquivos' && e().config.nome && !document.querySelector('dialog') && ev.dataTransfer.files.length) adicionarArquivos([...ev.dataTransfer.files]); });

/* ---------- início ---------- */
const digitando = () => { const a = document.activeElement; return a?.closest?.('main, .bv') && a.matches('input:not([type=checkbox]):not([type=search]), select, textarea'); };
S.aoMudar((o) => {
  if (o === 'status') return status();
  if (o === 'remoto' && digitando()) { adiado = true; return; } // não apaga o que está sendo escrito
  desenhar();
});
document.addEventListener('focusout', () => { if (adiado) setTimeout(() => { if (!digitando()) { adiado = false; desenhar(); } }, 200); });
addEventListener('hashchange', () => { desenhar(); scrollTo(0, 0); });
if (S.demo) S.trocarEstado(exemplo()); else desenhar();
S.sincronizar();

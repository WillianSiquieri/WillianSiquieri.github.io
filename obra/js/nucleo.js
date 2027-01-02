/* Regras puras (sem tela e sem rede): datas, dinheiro, mesclagem e contas. */

export const COLECOES = ['etapas', 'tarefas', 'categorias', 'gastos', 'cotacoes', 'propostas', 'fornecedores', 'arquivos', 'verificacoes'];

/* ---------- estado ---------- */
export function normalizar(d) {
  const o = d && typeof d === 'object' ? d : {};
  const s = { versao: 1, config: o.config && typeof o.config === 'object' ? o.config : {}, apagados: o.apagados && typeof o.apagados === 'object' ? o.apagados : {} };
  for (const c of COLECOES) s[c] = Array.isArray(o[c]) ? o[c].filter((r) => r && typeof r.id === 'string') : [];
  return s;
}

const ordenado = (v) => Array.isArray(v) ? v.map(ordenado)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, ordenado(v[k])])) : v;
export const canon = (d) => JSON.stringify(ordenado(d));

// Em empate de horário escolhe sempre o mesmo lado, para os aparelhos convergirem.
const maisNovo = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  const x = a.u || 0, y = b.u || 0;
  return x !== y ? (x > y ? a : b) : (canon(a) >= canon(b) ? a : b);
};

/* Junta dois estados registro a registro: vale a edição mais recente de cada um. */
export function mesclar(a, b) {
  a = normalizar(a); b = normalizar(b);
  const r = { versao: 1, config: maisNovo(a.config, b.config), apagados: { ...a.apagados } };
  for (const [id, t] of Object.entries(b.apagados)) r.apagados[id] = Math.max(t, r.apagados[id] || 0);
  for (const c of COLECOES) {
    const m = new Map();
    for (const x of [...a[c], ...b[c]]) m.set(x.id, maisNovo(m.get(x.id), x));
    r[c] = [...m.values()].filter((x) => !(r.apagados[x.id] >= (x.u || 0))).sort((x, y) => (x.id < y.id ? -1 : 1));
  }
  return r;
}

/* ---------- datas (sempre AAAA-MM-DD no fuso local) ---------- */
const p2 = (n) => String(n).padStart(2, '0');
export const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const data = (s) => { const [a, m, d] = s.split('-').map(Number); return new Date(a, m - 1, d, 12); };
export const hoje = () => iso(new Date());
export const somarDias = (s, n) => { const d = data(s); d.setDate(d.getDate() + n); return iso(d); };
export const somarMeses = (s, n) => {
  const [a, m, d] = s.split('-').map(Number);
  const ultimo = new Date(a, m + n, 0).getDate();
  return iso(new Date(a, m - 1 + n, Math.min(d, ultimo), 12));
};
export const segunda = (s) => somarDias(s, -((data(s).getDay() + 6) % 7));
export const entre = (a, b) => Math.round((data(b) - data(a)) / 864e5);
export const fmtData = (s, op = { day: 'numeric', month: 'short' }) => s ? data(s).toLocaleDateString('pt-BR', op).replace(/\./g, '') : '';

/* ---------- dinheiro ---------- */
export const reais = (v) => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: Number.isInteger(v || 0) ? 0 : 2, maximumFractionDigits: 2 });
/* Aceita "1.234,56", "1234,56", "1234.56", "R$ 12.000". Vazio → null; inválido → NaN. */
export function lerValor(t) {
  let s = String(t ?? '').replace(/R\$|\s/g, '');
  if (!s) return null;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) / 100 : NaN;
}
/* Divide em parcelas sem perder centavos (a diferença fica na primeira). */
export function parcelar(total, n) {
  const c = Math.round(total * 100), base = Math.floor(c / n);
  return Array.from({ length: n }, (_, i) => (i ? base : c - base * (n - 1)) / 100);
}

/* ---------- contas ---------- */
const soma = (l) => Math.round(l.reduce((s, g) => s + (g.valor || 0), 0) * 100) / 100;
export function resumo(s) {
  const pago = soma(s.gastos.filter((g) => g.pago)), aPagar = soma(s.gastos.filter((g) => !g.pago));
  const previsto = s.config.orcamento || Math.round(s.categorias.reduce((t, c) => t + (c.previsto || 0), 0) * 100) / 100;
  return { pago, aPagar, previsto, livre: Math.round((previsto - pago - aPagar) * 100) / 100 };
}
export function porCategoria(s) {
  const ids = new Set(s.categorias.map((c) => c.id));
  const linha = (c, l) => ({ ...c, previsto: c.previsto || 0, pago: soma(l.filter((g) => g.pago)), aPagar: soma(l.filter((g) => !g.pago)) });
  const r = s.categorias.map((c) => linha(c, s.gastos.filter((g) => g.categoriaId === c.id)));
  const soltos = s.gastos.filter((g) => !ids.has(g.categoriaId));
  if (soltos.length) r.push(linha({ id: '', nome: 'Sem categoria' }, soltos));
  return r.sort((a, b) => Math.max(b.previsto, b.pago + b.aPagar) - Math.max(a.previsto, a.pago + a.aPagar) || a.nome.localeCompare(b.nome));
}
export const progresso = (s) => s.etapas.length ? Math.round(s.etapas.reduce((t, e) => t + (e.progresso || 0), 0) / s.etapas.length) : 0;
export function prazo(s, dia = hoje()) {
  const { inicio, fim } = s.config;
  if (!inicio || !fim || fim <= inicio) return null;
  return Math.max(0, Math.min(100, Math.round(entre(inicio, dia) / entre(inicio, fim) * 100)));
}
export function situacao(e, dia = hoje()) {
  if (e.progresso >= 100) return 'concluida';
  if (e.fim && e.fim < dia) return 'atrasada';
  if (e.progresso > 0) return 'andamento';
  return e.inicio && e.inicio <= dia ? 'comecar' : 'fazer';
}
export const ordemEtapas = (l) => [...l].sort((a, b) => (a.inicio || a.fim || '9999').localeCompare(b.inicio || b.fim || '9999') || (a.ordem ?? 99) - (b.ordem ?? 99) || a.nome.localeCompare(b.nome));
/* Dia de conferir um item: uma data própria, ou o começo/fim da etapa (sem etapa, da obra toda). */
export function diaDeConferir(s, y) {
  if (y.quando === 'data') return y.data || '';
  if (y.quando !== 'inicio' && y.quando !== 'fim') return '';
  const e = y.etapaId ? s.etapas.find((x) => x.id === y.etapaId) : s.config;
  return e?.[y.quando] || '';
}
/* Aplica só os campos informados, sem mexer no resto do registro (marcações, anotações…). */
export function remendar(s, remendos, agora) {
  for (const c of COLECOES) for (const r of remendos?.[c] || []) {
    const x = s[c].find((y) => y.id === r.id);
    if (!x) continue; // foi apagado neste aparelho: continua apagado
    Object.assign(x, r, { u: agora(x.u) });
    if (x.etapaId && !s.etapas.some((e) => e.id === x.etapaId)) x.etapaId = '';
  }
  if (remendos?.config) s.config = { ...s.config, ...remendos.config, u: agora(s.config.u) };
  return s;
}
/* Destaques de uma comparação; só valem quando há pelo menos dois para comparar. */
export function destaques(props) {
  const melhor = (k, f) => { const v = props.map((p) => p[k]).filter((x) => x > 0); return v.length > 1 && new Set(v).size > 1 ? f(...v) : null; };
  return { valor: melhor('valor', Math.min), prazo: melhor('prazo', Math.min), nota: melhor('nota', Math.max) };
}

/* ---------- ponto de partida sugerido ---------- */
// Ids fixos e u=1: se dois aparelhos começarem do zero, nada duplica ao sincronizar.
export function sugestoes() {
  const etapas = ['Projeto e aprovação no condomínio', 'Demolição', 'Hidráulica', 'Elétrica', 'Impermeabilização', 'Gesso e forro', 'Pisos e revestimentos', 'Pintura', 'Marcenaria', 'Louças, metais e iluminação', 'Limpeza e mudança'];
  const cats = ['Projeto', 'Mão de obra', 'Hidráulica', 'Elétrica', 'Gesso e forro', 'Pisos e revestimentos', 'Pintura', 'Marcenaria', 'Louças e metais', 'Iluminação', 'Eletrodomésticos', 'Móveis e decoração', 'Imprevistos'];
  return {
    etapas: etapas.map((nome, i) => ({ id: 'et-' + p2(i), u: 1, nome, ordem: i, progresso: 0 })),
    categorias: cats.map((nome, i) => ({ id: 'cat-' + p2(i), u: 1, nome })),
    cotacoes: [{ id: 'cot-marcenaria', u: 1, nome: 'Marcenaria', categoriaId: 'cat-07', criterios: ['Material (MDF, cor)', 'Ferragens', 'Montagem inclusa'] }],
  };
}

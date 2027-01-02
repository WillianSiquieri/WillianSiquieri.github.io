import test from 'node:test';
import assert from 'node:assert/strict';
import * as N from '../js/nucleo.js';

test('dinheiro brasileiro', () => {
  for (const [a, b] of [['1.234,56', 1234.56], ['1234,5', 1234.5], ['12.000', 12000], ['R$ 1.200.000', 1200000], ['1234.56', 1234.56], ['0', 0], ['', null]]) assert.equal(N.lerValor(a), b, a);
  for (const a of ['abc', '-5', '1,2,3']) assert.ok(Number.isNaN(N.lerValor(a)), a);
  for (const x of [0, 7, 1234.5, 46800, 1999999.99]) assert.equal(N.lerValor(N.reais(x)), x);
});
test('parcelas somam o total', () => {
  assert.deepEqual(N.parcelar(100, 3), [33.34, 33.33, 33.33]);
  for (const [t, n] of [[46800, 7], [0.05, 3], [1234.56, 12]]) assert.equal(Math.round(N.parcelar(t, n).reduce((a, b) => a + b) * 100), Math.round(t * 100));
});
test('datas', () => {
  assert.equal(N.segunda('2027-01-03'), '2026-12-28'); // domingo
  assert.equal(N.segunda('2027-01-04'), '2027-01-04');
  assert.equal(N.somarMeses('2027-01-31', 1), '2027-02-28');
  assert.equal(N.somarMeses('2027-11-30', 3), '2028-02-29');
  assert.equal(N.entre('2026-12-28', '2027-01-04'), 7);
});
test('mescla edições de dois aparelhos', () => {
  const a = { config: { nome: 'x', u: 5 }, gastos: [{ id: '1', u: 2, valor: 10 }, { id: '2', u: 1 }, { id: '4', u: 1 }] };
  const b = { config: { nome: 'y', u: 3 }, gastos: [{ id: '1', u: 3, valor: 20 }, { id: '3', u: 1 }, { id: '4', u: 1 }], apagados: { 2: 9, 4: 9 } };
  const r = N.mesclar(a, b);
  assert.equal(N.canon(r), N.canon(N.mesclar(b, a)));
  assert.equal(N.canon(r), N.canon(N.mesclar(r, a)));
  assert.equal(r.config.nome, 'x');
  assert.deepEqual(r.gastos.map((g) => g.id), ['1', '3']);
  assert.equal(r.gastos[0].valor, 20);
  assert.equal(N.canon(N.mesclar({ gastos: [{ id: '1', u: 1, x: 1 }] }, { gastos: [{ id: '1', u: 1, x: 2 }] })), N.canon(N.mesclar({ gastos: [{ id: '1', u: 1, x: 2 }] }, { gastos: [{ id: '1', u: 1, x: 1 }] })));
});
test('orçamento e destaques', () => {
  const s = N.normalizar({ config: { orcamento: 100 }, categorias: [{ id: 'c', nome: 'C', previsto: 50 }], gastos: [{ id: '1', valor: 30.1, pago: true, categoriaId: 'c' }, { id: '2', valor: 80.2, categoriaId: 'sumiu' }] });
  assert.deepEqual(N.resumo(s), { pago: 30.1, aPagar: 80.2, previsto: 100, livre: -10.3 });
  assert.equal(N.porCategoria(s).find((c) => c.nome === 'Sem categoria').aPagar, 80.2);
  assert.deepEqual(N.destaques([{ valor: 5, nota: 3 }, { valor: 9, nota: 3 }, {}]), { valor: 5, prazo: null, nota: null });
});
test('dia de conferir acompanha a etapa', () => {
  const s = N.normalizar({ config: { inicio: '2027-01-04', fim: '2027-05-04' }, etapas: [{ id: 'a', inicio: '2027-01-08', fim: '2027-01-30' }] });
  assert.equal(N.diaDeConferir(s, { etapaId: 'a', quando: 'inicio' }), '2027-01-08');
  assert.equal(N.diaDeConferir(s, { etapaId: 'a', quando: 'fim' }), '2027-01-30');
  assert.equal(N.diaDeConferir(s, { etapaId: '', quando: 'fim' }), '2027-05-04');
  assert.equal(N.diaDeConferir(s, { etapaId: 'x', quando: 'data', data: '2027-02-02' }), '2027-02-02');
  assert.equal(N.diaDeConferir(s, { etapaId: 'sumiu', quando: 'fim' }), '');
});
test('remendo preserva marcações e não ressuscita apagados', () => {
  const s = N.normalizar({ config: { nome: 'x', u: 5 }, verificacoes: [{ id: '1', u: 9, feito: true, obs: 'oi', etapaId: 'sumiu' }] });
  N.remendar(s, { config: { fim: '2027-05-04' }, verificacoes: [{ id: '1', quando: 'fim' }, { id: '2', quando: 'fim' }] }, (u) => u + 1);
  assert.deepEqual(s.verificacoes, [{ id: '1', u: 10, feito: true, obs: 'oi', etapaId: '', quando: 'fim' }]);
  assert.deepEqual(s.config, { nome: 'x', u: 6, fim: '2027-05-04' });
});

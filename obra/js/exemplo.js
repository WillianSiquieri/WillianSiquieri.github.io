/* Dados inventados, só para mostrar o app funcionando (?exemplo). Nada é salvo. */
import { hoje, somarDias as d, segunda, sugestoes, normalizar } from './nucleo.js';

export function exemplo() {
  const h = hoje(), s = segunda(h), b = sugestoes();
  const ini = d(h, -62), faixas = [[0, 14, 100], [14, 24, 100], [22, 42, 100], [26, 50, 80], [40, 50, 100], [46, 60, 45], [58, 82, 15], [80, 98, 0], [96, 118, 0], [116, 126, 0], [126, 132, 0]];
  b.etapas.forEach((e, i) => { const [a, f, p] = faixas[i]; Object.assign(e, { inicio: d(ini, a), fim: d(ini, f), progresso: p }); });
  const prev = [9000, 42000, 9000, 11000, 8000, 26000, 9000, 48000, 14000, 7000, 22000, 18000, 12000];
  b.categorias.forEach((c, i) => { c.previsto = prev[i]; });
  const f = (id, nome, especialidade, extra) => ({ id, u: 1, nome, especialidade, ...extra });
  const g = (i, descricao, valor, dias, pago, cat, fornecedorId) => ({ id: 'g' + i, u: 1, descricao, valor, data: d(h, dias), pago, categoriaId: 'cat-' + String(cat).padStart(2, '0'), fornecedorId });
  const t = (i, titulo, tipo, dia, feito, extra) => ({ id: 't' + i, u: 1, titulo, tipo, data: dia, feito, ...extra });
  const p = (i, cotacaoId, fornecedorId, o) => ({ id: 'p' + i, u: 1, cotacaoId, fornecedorId, ...o });
  return normalizar({
    config: { u: 1, nome: 'Apartamento (exemplo)', inicio: ini, fim: d(ini, 132), orcamento: 235000 },
    ...b,
    cotacoes: [...b.cotacoes, { id: 'cot-piso', u: 1, nome: 'Porcelanato da sala', categoriaId: 'cat-05', criterios: ['Formato', 'Entrega'] }, { id: 'cot-gesso', u: 1, nome: 'Gesso', categoriaId: 'cat-04', criterios: [], escolhida: 'p6', motivo: 'Mostrou duas obras prontas no mesmo prédio e incluiu a sanca.', decididaEm: d(h, -24) }],
    fornecedores: [
      f('f1', 'Marcenaria Ipê', 'Marcenaria', { telefone: '(11) 5550-0101', contato: 'Sérgio', indicacao: 'Arquiteta' }),
      f('f2', 'Ateliê da Madeira', 'Marcenaria', { telefone: '(11) 5550-0102', contato: 'Paula' }),
      f('f3', 'Planejados Norte', 'Marcenaria', { telefone: '(11) 5550-0103' }),
      f('f4', 'Casa do Porcelanato', 'Pisos'), f('f5', 'Depósito Central', 'Pisos'),
      f('f6', 'Gesso & Forma', 'Gesso', { telefone: '(11) 5550-0106', avaliacao: 5, contrataria: 'sim', obs: 'Pontual e limpo. Avisar o condomínio com um dia de antecedência.' }),
      f('f7', 'JR Forros', 'Gesso'), f('f8', 'Elétrica Lima', 'Elétrica', { avaliacao: 4, contrataria: 'sim' }),
    ],
    propostas: [
      p(1, 'cot-marcenaria', 'f1', { valor: 46800, prazo: 45, pagamento: '40% + 3x', garantia: '5 anos', nota: 5, inclui: 'Cozinha, 2 quartos, banheiros e painel da sala', naoInclui: 'Puxadores especiais', pros: 'Visita técnica já feita, projeto 3D incluso', contras: 'Agenda só no mês que vem', extras: { 'Material (MDF, cor)': 'MDF 18 mm freijó', Ferragens: 'Blum, com amortecedor', 'Montagem inclusa': 'Sim' } }),
      p(2, 'cot-marcenaria', 'f2', { valor: 52300, prazo: 60, pagamento: '50% + entrega', garantia: '3 anos', nota: 4, inclui: 'Tudo, com iluminação de LED', naoInclui: 'Retirada do entulho', pros: 'Acabamento muito bom', contras: 'Mais caro e mais demorado', extras: { 'Material (MDF, cor)': 'MDF 18 mm laca', Ferragens: 'Hettich', 'Montagem inclusa': 'Sim' } }),
      p(3, 'cot-marcenaria', 'f3', { valor: 39900, prazo: 35, pagamento: '10x sem juros', garantia: '1 ano', nota: 3, inclui: 'Cozinha e 2 quartos', naoInclui: 'Banheiros e painel da sala', pros: 'Mais barato e rápido', contras: 'Escopo menor, MDF mais fino', extras: { 'Material (MDF, cor)': 'MDP 15 mm', Ferragens: 'Nacional', 'Montagem inclusa': 'Cobrada à parte' } }),
      p(4, 'cot-piso', 'f4', { valor: 11900, prazo: 12, nota: 4, extras: { Formato: '90 × 90 cm', Entrega: 'Inclusa' } }),
      p(5, 'cot-piso', 'f5', { extras: {} }),
      p(6, 'cot-gesso', 'f6', { valor: 8200, prazo: 14, nota: 5, extras: {} }), p(7, 'cot-gesso', 'f7', { valor: 7600, prazo: 20, nota: 3, extras: {} }),
    ],
    gastos: [
      g(1, 'Projeto de arquitetura', 8500, -60, true, 0), g(2, 'Demolição e caçambas', 9800, -45, true, 1), g(3, 'Encanador, mão de obra', 6400, -30, true, 2), g(4, 'Tubos e conexões', 2950, -32, true, 2),
      g(5, 'Elétrica, 1ª parcela', 5500, -28, true, 3, 'f8'), g(6, 'Gesso, entrada', 4100, -22, true, 4, 'f6'), g(7, 'Pedreiro, 1ª medição', 12000, -18, true, 1), g(8, 'Manta e impermeabilizante', 3100, -15, true, 1),
      g(9, 'Gesso, final', 4100, 3, false, 4, 'f6'), g(10, 'Elétrica, 2ª parcela', 5500, 6, false, 3, 'f8'), g(11, 'Argamassa e rejunte', 1840, -3, true, 5), g(12, 'Pedreiro, 2ª medição', 12000, 19, false, 1),
    ],
    tarefas: [
      t(1, 'Conferir o caimento do box', 'Vistoriar', d(h, -3), false, { etapaId: 'et-04' }), t(2, 'Vistoriar os pontos de tomada da cozinha', 'Vistoriar', h, false, { etapaId: 'et-03', quem: 'Arquiteta' }),
      t(3, 'Comprar o porcelanato da sala', 'Comprar', d(h, 1), false, { etapaId: 'et-06' }), t(4, 'Fechar o marceneiro', 'Fechar fornecedor', d(s, 6), false, { obs: 'Comparar o que cada um inclui' }),
      t(5, 'Pedir a nota fiscal do gesso', 'Resolver', s, true), t(6, 'Agendar o elevador de serviço', 'Agendar', d(h, 2), false), t(7, 'Escolher as luminárias do corredor', 'Comprar', '', false), t(8, 'Medir os nichos do banheiro', 'Vistoriar', d(s, 9), false),
    ],
    verificacoes: [['et-03', 'Quadro com todos os circuitos identificados', true], ['et-03', 'Testes dos pontos demonstrados', false], ['et-03', 'Fotos dos conduítes antes de fechar a parede', false], ['et-04', 'Teste de estanqueidade de 72 h', true], ['et-06', 'Contrapiso nivelado antes de assentar', false], ['', 'Proteção do elevador e das áreas comuns', false]].map(([etapaId, texto, feito], i) => ({ id: 'v' + i, u: 1, ordem: i, etapaId, texto, feito, quando: 'fim', feitoEm: feito ? d(h, -5) : '' })),
    arquivos: [{ id: 'a1', u: 1, nome: 'Planta com medidas', tipo: 'Planta', link: 'https://example.com/planta', data: d(h, -58) }, { id: 'a2', u: 1, nome: 'Contrato do gesso', tipo: 'Contrato', link: 'https://example.com/contrato', data: d(h, -24), fornecedorId: 'f6' }],
  });
}

// Catálogo de temas educativos de finanças.
//
// O canal era só notícia. Notícia envelhece e depende de o dia render manchete
// boa; explicação de mecanismo não envelhece, e dá para mostrar um EXEMPLO na
// tela — que é o que um gráfico resolve e o b-roll não.
//
// `grafico` é a sugestão de dado a desenhar: a IA pode ajustar os números, mas
// a forma da comparação já vem pensada, para não sair gráfico sem sentido.
export const CONCEITOS = [
  {
    id: 'juros-compostos',
    titulo: 'Juros compostos',
    pergunta: 'Por que o dinheiro rende cada vez mais rápido com o tempo?',
    visual: ['coins stacking growth', 'calculator desk finance', 'hourglass time passing', 'plant growing timelapse'],
    grafico: { titulo: 'R$ 1.000 a 10% ao ano', itens: ['Ano 1', 'Ano 5', 'Ano 10'] },
  },
  {
    id: 'oferta-demanda',
    titulo: 'Oferta e demanda',
    pergunta: 'Por que o preço sobe quando falta produto?',
    visual: ['empty supermarket shelf', 'crowd shopping queue', 'farmer harvest crates', 'price tag changing'],
    grafico: { titulo: 'Preço quando a oferta cai', itens: ['Oferta normal', 'Oferta -30%'] },
  },
  {
    id: 'inflacao',
    titulo: 'Inflação',
    pergunta: 'Por que o mesmo dinheiro compra menos cada ano?',
    visual: ['grocery cart receipt', 'bread bakery counter', 'coins hand close up', 'supermarket aisle walking'],
    grafico: { titulo: 'O que R$ 100 compravam', itens: ['2016', '2021', '2026'] },
  },
  {
    id: 'selic',
    titulo: 'Taxa Selic',
    pergunta: 'O que a Selic faz com o seu empréstimo e com a sua poupança?',
    visual: ['bank counter queue', 'person signing contract', 'government building columns', 'calculator receipts desk'],
    grafico: { titulo: 'Parcela de R$ 10 mil em 12x', itens: ['Selic 10%', 'Selic 15%'] },
  },
  {
    id: 'cambio',
    titulo: 'Câmbio',
    pergunta: 'Por que o dólar sobe e desce todo dia?',
    visual: ['currency exchange office', 'traveler airport counter', 'cargo port container', 'hands counting cash'],
    grafico: { titulo: 'Custo de US$ 1.000 em reais', itens: ['R$ 5,00', 'R$ 6,00'] },
  },
  {
    id: 'spread',
    titulo: 'Spread bancário',
    pergunta: 'Por que o banco te paga pouco e cobra muito?',
    visual: ['bank facade building', 'atm machine person', 'contract papers pen', 'city financial district'],
    grafico: { titulo: 'O que o banco paga e cobra', itens: ['Paga a você', 'Cobra de você'] },
  },
  {
    id: 'renda-fixa-variavel',
    titulo: 'Renda fixa e renda variável',
    pergunta: 'Qual a diferença real entre as duas?',
    visual: ['stock market screen', 'safe deposit box', 'investor laptop charts', 'roller coaster motion'],
    grafico: { titulo: 'Oscilação em 1 ano', itens: ['Renda fixa', 'Renda variável'] },
  },
  {
    id: 'diversificacao',
    titulo: 'Diversificação',
    pergunta: 'Por que não colocar tudo num investimento só?',
    visual: ['eggs in basket', 'portfolio pie documents', 'multiple screens trading', 'warehouse shelves variety'],
    grafico: { titulo: 'Perda com um ativo caindo 50%', itens: ['Tudo num ativo', 'Dividido em 5'] },
  },
  {
    id: 'liquidez',
    titulo: 'Liquidez',
    pergunta: 'Por que ter dinheiro preso é um risco?',
    visual: ['water pouring glass', 'house for sale sign', 'atm cash withdrawal', 'locked safe door'],
    grafico: { titulo: 'Dias para virar dinheiro', itens: ['Conta', 'Ação', 'Imóvel'] },
  },
  {
    id: 'dividendos',
    titulo: 'Dividendos',
    pergunta: 'Como uma ação te paga sem você vender nada?',
    visual: ['company office building', 'coins falling slow', 'shareholder meeting room', 'bank statement paper'],
    grafico: { titulo: 'Retorno de R$ 10 mil ao ano', itens: ['Dividendos 6%', 'Poupança 6%'] },
  },
  {
    id: 'ordem-mercado',
    titulo: 'Como uma ordem é executada',
    pergunta: 'O que acontece entre apertar comprar e ter a ação?',
    visual: ['trading floor screens', 'server room blue lights', 'smartphone trading app', 'data center racks'],
    grafico: { titulo: 'Tempo de cada etapa', itens: ['Envio', 'Casamento', 'Liquidação'] },
  },
  {
    id: 'risco-retorno',
    titulo: 'Risco e retorno',
    pergunta: 'Por que retorno alto sempre vem com risco alto?',
    visual: ['tightrope walker balance', 'poker chips table', 'mountain climber rope', 'stock chart volatile'],
    grafico: { titulo: 'Retorno médio ao ano', itens: ['Baixo risco', 'Risco médio', 'Alto risco'] },
  },
  {
    id: 'imposto-investimento',
    titulo: 'Imposto sobre investimento',
    pergunta: 'Quanto o leão leva do seu rendimento?',
    visual: ['tax documents desk', 'calculator receipts', 'government building facade', 'person filling form'],
    grafico: { titulo: 'Imposto por prazo', itens: ['Até 180 dias', 'Acima de 720'] },
  },
  {
    id: 'fundo-imobiliario',
    titulo: 'Fundos imobiliários',
    pergunta: 'Como receber aluguel sem comprar imóvel?',
    visual: ['apartment building facade', 'shopping mall interior', 'warehouse logistics', 'keys handover'],
    grafico: { titulo: 'Entrada necessária', itens: ['Imóvel direto', 'Via fundo'] },
  },
  {
    id: 'reserva-emergencia',
    titulo: 'Reserva de emergência',
    pergunta: 'Quanto você precisa ter guardado antes de investir?',
    visual: ['piggy bank coins', 'car repair garage', 'hospital corridor', 'family kitchen table'],
    grafico: { titulo: 'Meses de gasto guardados', itens: ['Mínimo', 'Recomendado'] },
  },
  {
    id: 'poder-de-compra',
    titulo: 'Rendimento real',
    pergunta: 'Seu investimento rendeu de verdade ou só empatou?',
    visual: ['treadmill running', 'price tags supermarket', 'bank statement reading', 'coins and bread'],
    grafico: { titulo: 'Rendeu 10% com inflação de 8%', itens: ['Nominal', 'Real'] },
  },
];

/** Devolve o próximo conceito ainda não usado, no formato de item do pipeline. */
export function proximoConceito(usados = new Set()) {
  const livre = CONCEITOS.filter((c) => !usados.has(`edu:${c.id}`));
  const lista = livre.length ? livre : CONCEITOS; // ciclou o catálogo: recomeça
  const c = lista[Math.floor(Math.random() * lista.length)];
  return {
    title: c.titulo,
    summary: c.pergunta,
    link: `edu:${c.id}`,
    sourceLabel: 'Educativo',
    visual: c.visual,
    conceito: c,
  };
}

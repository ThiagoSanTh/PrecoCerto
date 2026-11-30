import test from 'node:test';
import assert from 'node:assert/strict';
import {
  obterPesosUrgencia,
  obterFatorClimatico,
  calcularScoreContextual,
  ofertaElegivelParaRanking,
  ranquearOfertasContextualmente,
  enriquecerEOrdenarResultadosBusca,
} from '../insights.js';
import { calcularDistanciaKm, coordenadaValida } from '../geo.js';

test('PFC 4.5.4 Cenário 1 — Clima estável (fc=1.0) e Baixa urgência (wp=0.7, wd=0.3): Score A = 36.20 (1º), Score B = 38.04 (2º)', () => {
  const pesos = obterPesosUrgencia('baixa');
  assert.deepEqual(pesos, { urgencia: 'baixa', wp: 0.7, wd: 0.3 });
  assert.equal(obterFatorClimatico('estavel'), 1.0);

  const scoreA = calcularScoreContextual({
    preco: 50.0,
    distanciaKm: 4.0,
    urgencia: 'baixa',
    clima: 'estavel',
  });
  const scoreB = calcularScoreContextual({
    preco: 54.0,
    distanciaKm: 0.8,
    urgencia: 'baixa',
    clima: 'estavel',
  });

  assert.equal(scoreA, 36.2);
  assert.equal(scoreB, 38.04);

  const ranking = ranquearOfertasContextualmente(
    [
      { id: 'B', produtoId: 'p1', nome: 'Arroz 5kg', preco: 54.0, distanciaKm: 0.8, disponivel: true, quantidadeEstoque: 10 },
      { id: 'A', produtoId: 'p1', nome: 'Arroz 5kg', preco: 50.0, distanciaKm: 4.0, disponivel: true, quantidadeEstoque: 15 },
    ],
    { urgencia: 'baixa', clima: 'estavel' }
  );

  assert.equal(ranking.length, 2);
  assert.equal(ranking[0].id, 'A');
  assert.equal(ranking[0].scoreContextual, 36.2);
  assert.equal(ranking[0].posicaoRanking, 1);
  assert.equal(ranking[0].melhorOpcaoContextual, true);

  assert.equal(ranking[1].id, 'B');
  assert.equal(ranking[1].scoreContextual, 38.04);
  assert.equal(ranking[1].posicaoRanking, 2);
  assert.equal(ranking[1].melhorOpcaoContextual, false);
});

test('PFC 4.5.4 Cenário 2 — Chuva (fc=2.0) e Alta urgência (wp=0.3, wd=0.7): Score B = 17.32 (1º), Score A = 20.60 (2º)', () => {
  const pesos = obterPesosUrgencia('alta');
  assert.deepEqual(pesos, { urgencia: 'alta', wp: 0.3, wd: 0.7 });
  assert.equal(obterFatorClimatico('chuva'), 2.0);

  const scoreA = calcularScoreContextual({
    preco: 50.0,
    distanciaKm: 4.0,
    urgencia: 'alta',
    clima: 'chuva',
  });
  const scoreB = calcularScoreContextual({
    preco: 54.0,
    distanciaKm: 0.8,
    urgencia: 'alta',
    clima: 'chuva',
  });

  assert.equal(scoreA, 20.6);
  assert.equal(scoreB, 17.32);

  const ranking = ranquearOfertasContextualmente(
    [
      { id: 'A', produtoId: 'p1', nome: 'Arroz 5kg', preco: 50.0, distanciaKm: 4.0, disponivel: true, quantidadeEstoque: 15 },
      { id: 'B', produtoId: 'p1', nome: 'Arroz 5kg', preco: 54.0, distanciaKm: 0.8, disponivel: true, quantidadeEstoque: 10 },
    ],
    { urgencia: 'alta', clima: 'chuva' }
  );

  assert.equal(ranking.length, 2);
  assert.equal(ranking[0].id, 'B');
  assert.equal(ranking[0].scoreContextual, 17.32);
  assert.equal(ranking[0].posicaoRanking, 1);
  assert.equal(ranking[0].melhorOpcaoContextual, true);

  assert.equal(ranking[1].id, 'A');
  assert.equal(ranking[1].scoreContextual, 20.6);
  assert.equal(ranking[1].posicaoRanking, 2);
});

test('Distâncias calculadas por Haversine (R=6371 km) a partir das coordenadas do consumidor e das lojas', () => {
  const cliente = { latitude: -22.92, longitude: -42.51 };
  const lojaA = { id: 'LA', nomeFantasia: 'Loja A (~4km)', latitude: -22.884027, longitude: -42.51 };
  const lojaB = { id: 'LB', nomeFantasia: 'Loja B (~0.8km)', latitude: -22.912805, longitude: -42.51 };

  const dA = calcularDistanciaKm(cliente.latitude, cliente.longitude, lojaA.latitude, lojaA.longitude);
  const dB = calcularDistanciaKm(cliente.latitude, cliente.longitude, lojaB.latitude, lojaB.longitude);

  assert.ok(dA > 3.99 && dA < 4.01, `Distância A esperada ~4.0 km, obtida ${dA}`);
  assert.ok(dB > 0.79 && dB < 0.81, `Distância B esperada ~0.8 km, obtida ${dB}`);

  const ofertas = [
    { id: 'A', produtoId: 'p1', nome: 'Arroz 5kg', lojaId: 'LA', preco: 50.0, disponivel: true },
    { id: 'B', produtoId: 'p1', nome: 'Arroz 5kg', lojaId: 'LB', preco: 54.0, disponivel: true },
  ];

  const cenario1 = enriquecerEOrdenarResultadosBusca(ofertas, [lojaA, lojaB], cliente, {
    ordenarPor: 'contextual',
    urgencia: 'baixa',
    clima: 'estavel',
  });
  assert.equal(cenario1[0].id, 'A');
  assert.equal(cenario1[0].scoreContextual, 36.2);
  assert.equal(cenario1[1].id, 'B');
  assert.equal(cenario1[1].scoreContextual, 38.04);

  const cenario2 = enriquecerEOrdenarResultadosBusca(ofertas, [lojaA, lojaB], cliente, {
    ordenarPor: 'contextual',
    urgencia: 'alta',
    clima: 'chuva',
  });
  assert.equal(cenario2[0].id, 'B');
  assert.equal(cenario2[0].scoreContextual, 17.32);
  assert.equal(cenario2[1].id, 'A');
  assert.equal(cenario2[1].scoreContextual, 20.6);
});

test('Ofertas com preços iguais desempatam pela menor distância e distâncias iguais pelo menor preço', () => {
  const precosIguais = ranquearOfertasContextualmente(
    [
      { id: 'longe', produtoId: 'p1', nome: 'Feijão', preco: 30.0, distanciaKm: 3.0, disponivel: true },
      { id: 'perto', produtoId: 'p1', nome: 'Feijão', preco: 30.0, distanciaKm: 1.0, disponivel: true },
    ],
    { urgencia: 'baixa', clima: 'estavel' }
  );
  assert.equal(precosIguais[0].id, 'perto');
  assert.equal(precosIguais[0].scoreContextual, 21.3);
  assert.equal(precosIguais[1].scoreContextual, 21.9);

  const distanciasIguais = ranquearOfertasContextualmente(
    [
      { id: 'caro', produtoId: 'p1', nome: 'Feijão', preco: 25.0, distanciaKm: 2.0, disponivel: true },
      { id: 'barato', produtoId: 'p1', nome: 'Feijão', preco: 20.0, distanciaKm: 2.0, disponivel: true },
    ],
    { urgencia: 'baixa', clima: 'estavel' }
  );
  assert.equal(distanciasIguais[0].id, 'barato');
  assert.equal(distanciasIguais[0].scoreContextual, 14.6);
  assert.equal(distanciasIguais[1].scoreContextual, 18.1);
});

test('Coordenadas inválidas ou localização ausente não geram distância artificial', () => {
  assert.equal(coordenadaValida(95, -42), false);
  assert.equal(coordenadaValida(-22, -195), false);
  assert.equal(coordenadaValida(0, 0), false);
  assert.equal(coordenadaValida(null, undefined), false);
  assert.equal(calcularDistanciaKm(95, -42, -22.9, -42.5), null);
  assert.equal(calcularDistanciaKm(null, null, -22.9, -42.5), null);

  const semLocalizacao = ranquearOfertasContextualmente(
    [
      { id: 'item1', produtoId: 'p1', nome: 'Leite', preco: 10.0, latitude: 999, longitude: 999, disponivel: true },
    ],
    { localizacaoCliente: null, urgencia: 'baixa', clima: 'estavel' }
  );

  assert.equal(semLocalizacao.length, 1);
  assert.equal(semLocalizacao[0].distanciaKm, null);
  // S = 10.0 * 0.7 + 0 = 7.00 (sem distância mágica 999 km)
  assert.equal(semLocalizacao[0].scoreContextual, 7.0);
});

test('Oferta indisponível, inativa, preço <= 0 ou sem estoque positivo é excluída do ranking', () => {
  assert.equal(ofertaElegivelParaRanking({ preco: 10, disponivel: false }), false);
  assert.equal(ofertaElegivelParaRanking({ preco: 10, ativo: false }), false);
  assert.equal(ofertaElegivelParaRanking({ preco: 0, disponivel: true }), false);
  assert.equal(ofertaElegivelParaRanking({ preco: -5, disponivel: true }), false);
  assert.equal(ofertaElegivelParaRanking({ preco: 10, disponivel: true, quantidadeEstoque: 0 }), false);
  assert.equal(ofertaElegivelParaRanking({ preco: 10, disponivel: true, quantidadeEstoque: -2 }), false);
  assert.equal(ofertaElegivelParaRanking({ preco: 10, disponivel: true, quantidadeEstoque: 3 }), true);

  const ranking = ranquearOfertasContextualmente([
    { id: 'indisp', produtoId: 'p1', nome: 'Café', preco: 10, distanciaKm: 1, disponivel: false },
    { id: 'sem_estoque', produtoId: 'p1', nome: 'Café', preco: 10, distanciaKm: 1, disponivel: true, quantidadeEstoque: 0 },
    { id: 'preco_zero', produtoId: 'p1', nome: 'Café', preco: 0, distanciaKm: 1, disponivel: true, quantidadeEstoque: 5 },
    { id: 'valida', produtoId: 'p1', nome: 'Café', preco: 20, distanciaKm: 1, disponivel: true, quantidadeEstoque: 5 },
  ]);

  assert.equal(ranking.length, 1);
  assert.equal(ranking[0].id, 'valida');
});

test('Produtos diferentes não são misturados no mesmo ranking comparativo', () => {
  const misturados = [
    { id: 'sal', produtoId: 'p-sal', nome: 'Sal 1kg', preco: 2.0, distanciaKm: 0.5, disponivel: true },
    { id: 'arrozA', produtoId: 'p-arroz', nome: 'Arroz 5kg', preco: 50.0, distanciaKm: 4.0, disponivel: true },
    { id: 'arrozB', produtoId: 'p-arroz', nome: 'Arroz 5kg', preco: 54.0, distanciaKm: 0.8, disponivel: true },
  ];

  const porAlvo = ranquearOfertasContextualmente(misturados, {
    produtoAlvo: 'Arroz 5kg',
    urgencia: 'baixa',
    clima: 'estavel',
  });
  assert.equal(porAlvo.length, 2);
  assert.deepEqual(
    porAlvo.map((x) => x.id),
    ['arrozA', 'arrozB']
  );

  // Sem produtoAlvo explícito: agrupa pela chave do 1º produto elegível sem misturar outros produtos
  const semAlvo = ranquearOfertasContextualmente(
    [misturados[1], misturados[0], misturados[2]],
    { urgencia: 'baixa', clima: 'estavel' }
  );
  assert.equal(semAlvo.length, 2);
  assert.deepEqual(
    semAlvo.map((x) => x.id),
    ['arrozA', 'arrozB']
  );
});

test('Mudança de urgência e de clima (string, WMO ou payload weatherService) altera pesos e fator climático', () => {
  assert.equal(obterFatorClimatico(61), 2.0);
  assert.equal(obterFatorClimatico(95), 2.0);
  assert.equal(obterFatorClimatico(0), 1.0);
  assert.equal(obterFatorClimatico({ atual: { codigoClima: 63, descricao: 'Chuva moderada' } }), 2.0);
  assert.equal(obterFatorClimatico({ atual: { codigoClima: 1, icone: 'sunny', precipitacao: 0 } }), 1.0);

  // Mesma oferta (P=50, D=4) nos 4 quadrantes (Urgência x Clima):
  assert.equal(calcularScoreContextual({ preco: 50, distanciaKm: 4, urgencia: 'baixa', clima: 'estavel' }), 36.2);
  assert.equal(calcularScoreContextual({ preco: 50, distanciaKm: 4, urgencia: 'baixa', clima: 'chuva' }), 37.4);
  assert.equal(calcularScoreContextual({ preco: 50, distanciaKm: 4, urgencia: 'alta', clima: 'estavel' }), 17.8);
  assert.equal(calcularScoreContextual({ preco: 50, distanciaKm: 4, urgencia: 'alta', clima: 'chuva' }), 20.6);
});

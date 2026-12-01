import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  COORDENADAS_SAQUAREMA,
  SAQUAREMA_CENTER,
  SAQUAREMA_ZOOM,
  BAIRROS_SAQUAREMA,
  listarBairrosReferencia,
  obterBairroReferencia,
  resolverLocalizacaoReferencia,
  temCoordenadasValidas,
  calcularRegiaoMapa,
} from '../mapaUtils.js';
import {
  buildLeafletMapHtml,
  buildLojasMapHtml,
  prepararDadosMapaLeaflet,
  prepararDadosMapaLojas,
} from '../leafletMapHtml.js';
import {
  enriquecerEOrdenarResultadosBusca,
  ranquearOfertasContextualmente,
} from '../insights.js';
import { calcularDistanciaKm } from '../geo.js';
import {
  STATUS_LOCALIZACAO,
  MENSAGENS_ERRO_LOCALIZACAO,
  obterMensagemErroLocalizacao,
  validarCoordenadasGps,
  solicitarLocalizacaoGps,
  obterLocalizacaoAtual,
} from '../../services/locationService.js';

const LOJA_CENTRO = {
  id: 'L-centro',
  nomeFantasia: 'Mercado Centro Saquarema',
  latitude: -22.9331,
  longitude: -42.5112,
};
const LOJA_BACAXA = {
  id: 'L-bacaxa',
  nomeFantasia: 'Supermercado Bacaxá',
  latitude: -22.8988,
  longitude: -42.4673,
};

const OFERTAS_ARROZ = [
  {
    id: 'of-centro',
    produtoId: 'p-arroz',
    nome: 'Arroz 5kg',
    lojaId: 'L-centro',
    lojaNome: 'Mercado Centro Saquarema',
    preco: 26.0,
    disponivel: true,
    quantidadeEstoque: 10,
  },
  {
    id: 'of-bacaxa',
    produtoId: 'p-arroz',
    nome: 'Arroz 5kg',
    lojaId: 'L-bacaxa',
    lojaNome: 'Supermercado Bacaxá',
    preco: 26.0,
    disponivel: true,
    quantidadeEstoque: 10,
  },
];

test('Cenário 1 — GPS permitido: captura latitude/longitude, valida coordenadas e calcula distâncias e ranking contextual', async () => {
  const providerMock = {
    hasServicesEnabledAsync: async () => true,
    requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
    getLastKnownPositionAsync: async () => null,
    getCurrentPositionAsync: async () => ({
      coords: { latitude: -22.9329, longitude: -42.5114 },
    }),
  };

  const res = await solicitarLocalizacaoGps({
    allowCached: false,
    locationProvider: providerMock,
  });

  assert.equal(res.ok, true);
  assert.equal(res.status, STATUS_LOCALIZACAO.GRANTED);
  assert.equal(res.origem, 'gps');
  assert.equal(res.mensagem, null);
  assert.deepEqual(res.coords, { latitude: -22.9329, longitude: -42.5114 });
  assert.equal(res.latitude, -22.9329);
  assert.equal(res.longitude, -42.5114);
  assert.equal(validarCoordenadasGps(res.coords), true);

  // Retrocompatibilidade com obterLocalizacaoAtual()
  const atual = await obterLocalizacaoAtual({
    allowCached: false,
    locationProvider: providerMock,
  });
  assert.equal(atual.latitude, -22.9329);
  assert.equal(atual.longitude, -42.5114);

  // Usa localização GPS para calcular distâncias Haversine e ranking contextual
  const resultados = enriquecerEOrdenarResultadosBusca(
    OFERTAS_ARROZ,
    [LOJA_CENTRO, LOJA_BACAXA],
    res.coords,
    { ordenarPor: 'contextual', urgencia: 'alta', clima: 'estavel' }
  );

  assert.equal(resultados.length, 2);
  assert.equal(resultados[0].id, 'of-centro');
  assert.ok(resultados[0].distanciaKm < 0.1, 'Loja do Centro deve estar a < 100m do GPS no Centro');
  assert.ok(resultados[1].distanciaKm > 4.0, 'Loja de Bacaxá deve estar a > 4km do Centro');
  assert.ok(resultados[0].scoreContextual < resultados[1].scoreContextual);
});

test('Cenário 2 — GPS negado: retorna permission_denied com mensagem amigável em PT-BR e permite fallback manual sem bloquear busca', async () => {
  const providerNegado = {
    hasServicesEnabledAsync: async () => true,
    requestForegroundPermissionsAsync: async () => ({ status: 'denied' }),
  };

  const res = await solicitarLocalizacaoGps({ locationProvider: providerNegado });
  assert.equal(res.ok, false);
  assert.equal(res.status, STATUS_LOCALIZACAO.PERMISSION_DENIED);
  assert.equal(res.coords, null);
  assert.ok(res.mensagem && res.mensagem.includes('Saquarema'));
  assert.equal(res.mensagem, MENSAGENS_ERRO_LOCALIZACAO[STATUS_LOCALIZACAO.PERMISSION_DENIED]);

  // obtenerLocalizacaoAtual com throwOnError: false não lança exceção
  const diag = await obterLocalizacaoAtual({
    locationProvider: providerNegado,
    throwOnError: false,
  });
  assert.equal(diag.ok, false);
  assert.equal(diag.status, STATUS_LOCALIZACAO.PERMISSION_DENIED);
});

test('Cenário 3 — GPS indisponível: retorna unavailable com mensagem amigável em PT-BR sem bloquear busca', async () => {
  const providerDesativado = {
    hasServicesEnabledAsync: async () => false,
  };

  const res = await solicitarLocalizacaoGps({ locationProvider: providerDesativado });
  assert.equal(res.ok, false);
  assert.equal(res.status, STATUS_LOCALIZACAO.UNAVAILABLE);
  assert.equal(res.coords, null);
  assert.equal(res.mensagem, obterMensagemErroLocalizacao(STATUS_LOCALIZACAO.UNAVAILABLE));
  assert.ok(res.mensagem.includes('indisponível'));
});

test('Cenário 4 — Timeout do GPS: retorna timeout com mensagem amigável em PT-BR', async () => {
  const providerLento = {
    hasServicesEnabledAsync: async () => true,
    requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
    getLastKnownPositionAsync: async () => null,
    getCurrentPositionAsync: () =>
      new Promise((resolve) => {
        setTimeout(() => resolve({ coords: { latitude: -22.9329, longitude: -42.5114 } }), 200);
      }),
  };

  const res = await solicitarLocalizacaoGps({
    allowCached: false,
    timeoutMs: 25,
    locationProvider: providerLento,
  });

  assert.equal(res.ok, false);
  assert.equal(res.status, STATUS_LOCALIZACAO.TIMEOUT);
  assert.equal(res.coords, null);
  assert.equal(res.mensagem, obterMensagemErroLocalizacao(STATUS_LOCALIZACAO.TIMEOUT));
  assert.ok(res.mensagem.toLowerCase().includes('tempo limite'));
});

test('Cenário 5 — Coordenadas inválidas do GPS: rejeita (0,0), fora de faixa e NaN com status invalid_coords', async () => {
  for (const coordsInvalidas of [
    { latitude: 0, longitude: 0 },
    { latitude: 95, longitude: -42.51 },
    { latitude: -22.93, longitude: -195 },
    { latitude: NaN, longitude: -42.51 },
    { latitude: null, longitude: null },
  ]) {
    assert.equal(validarCoordenadasGps(coordsInvalidas), false);
    assert.equal(temCoordenadasValidas(coordsInvalidas), false);

    const providerInvalido = {
      hasServicesEnabledAsync: async () => true,
      requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
      getLastKnownPositionAsync: async () => null,
      getCurrentPositionAsync: async () => ({ coords: coordsInvalidas }),
    };

    const res = await solicitarLocalizacaoGps({
      allowCached: false,
      locationProvider: providerInvalido,
    });

    assert.equal(res.ok, false);
    assert.equal(res.status, STATUS_LOCALIZACAO.INVALID_COORDS);
    assert.equal(res.coords, null);
    assert.equal(res.mensagem, obterMensagemErroLocalizacao(STATUS_LOCALIZACAO.INVALID_COORDS));
  }
});

test('Cenário 6 — Seleção manual de bairro ou referência de Saquarema: resolve catálogo determinístico com coordenadas válidas', () => {
  const bairros = listarBairrosReferencia();
  assert.ok(Array.isArray(bairros) && bairros.length >= 6);
  assert.deepEqual(bairros, BAIRROS_SAQUAREMA);

  const centro = obterBairroReferencia('centro');
  assert.ok(centro);
  assert.equal(centro.latitude, -22.9329);
  assert.equal(centro.longitude, -42.5114);
  assert.equal(centro.zoom, 13);

  const bacaxaPorNome = obterBairroReferencia('Bacaxá');
  const bacaxaSemAcento = obterBairroReferencia('bacaxa');
  assert.ok(bacaxaPorNome);
  assert.deepEqual(bacaxaPorNome, bacaxaSemAcento);
  assert.equal(temCoordenadasValidas(bacaxaPorNome), true);

  const itauna = obterBairroReferencia('Itaúna');
  assert.ok(itauna && temCoordenadasValidas(itauna));
  assert.equal(obterBairroReferencia('bairro-inexistente-xyz'), null);

  const refManual = resolverLocalizacaoReferencia({
    gpsLocation: { latitude: -22.9329, longitude: -42.5114 },
    manualLocation: 'Bacaxá',
  });
  assert.equal(refManual.origem, 'manual');
  assert.equal(refManual.bairroId, 'bacaxa');
  assert.equal(refManual.bairroNome, 'Bacaxá');
  assert.equal(refManual.latitude, bacaxaPorNome.latitude);
  assert.equal(refManual.longitude, bacaxaPorNome.longitude);
});

test('Cenário 7 — Busca sem GPS e sem seleção manual: nunca bloqueia a busca e não gera distância artificial', () => {
  const refVazia = resolverLocalizacaoReferencia({
    gpsLocation: null,
    manualLocation: null,
    fallbackPadrao: false,
  });
  assert.equal(refVazia, null);

  const resultadosSemGps = enriquecerEOrdenarResultadosBusca(
    [
      { ...OFERTAS_ARROZ[0], preco: 28.5 },
      { ...OFERTAS_ARROZ[1], preco: 24.9 },
    ],
    [LOJA_CENTRO, LOJA_BACAXA],
    null,
    { ordenarPor: 'contextual', urgencia: 'baixa', clima: 'estavel' }
  );

  assert.equal(resultadosSemGps.length, 2);
  assert.equal(resultadosSemGps[0].id, 'of-bacaxa');
  assert.equal(resultadosSemGps[0].distanciaKm, null);
  assert.equal(resultadosSemGps[1].distanciaKm, null);
  // Sem GPS (D = 0): S = P * 0.7 -> 24.9 * 0.7 = 17.43; 28.5 * 0.7 = 19.95
  assert.equal(resultadosSemGps[0].scoreContextual, 17.43);
  assert.equal(resultadosSemGps[1].scoreContextual, 19.95);
});

test('Cenário 8 — Inicialização do mapa sem GPS: inicia em Saquarema/RJ (-22.9329, -42.5114, zoom 13) e permanece móvel', () => {
  assert.equal(COORDENADAS_SAQUAREMA.latitude, -22.9329);
  assert.equal(COORDENADAS_SAQUAREMA.longitude, -42.5114);
  assert.equal(COORDENADAS_SAQUAREMA.zoom, 13);
  assert.deepEqual(SAQUAREMA_CENTER, [-22.9329, -42.5114]);
  assert.equal(SAQUAREMA_ZOOM, 13);

  const regiaoSemPontos = calcularRegiaoMapa(null, []);
  assert.equal(regiaoSemPontos.latitude, -22.9329);
  assert.equal(regiaoSemPontos.longitude, -42.5114);
  assert.equal(regiaoSemPontos.zoom, 13);

  const dadosLeaflet = prepararDadosMapaLeaflet(null, []);
  assert.deepEqual(dadosLeaflet.view.center, [-22.9329, -42.5114]);
  assert.equal(dadosLeaflet.view.zoom, 13);

  const dadosLojas = prepararDadosMapaLojas([], null);
  assert.deepEqual(dadosLojas.view.center, [-22.9329, -42.5114]);
  assert.equal(dadosLojas.view.zoom, 13);

  const htmlLojas = buildLojasMapHtml({ lojas: [], localizacaoCliente: null });
  assert.ok(htmlLojas.includes('-22.9329'));
  assert.ok(htmlLojas.includes('-42.5114'));
  assert.ok(htmlLojas.includes('dragging: true'));
  assert.ok(htmlLojas.includes('touchZoom: true'));
  assert.ok(htmlLojas.includes('scrollWheelZoom: true'));

  const htmlProdutos = buildLeafletMapHtml({ localizacaoCliente: null, produtos: [] });
  assert.ok(htmlProdutos.includes('dragging: true'));
});

test('Cenário 9 — Busca utilizando localização manual: recalcula distâncias Haversine e inverte ranking contextual para o bairro escolhido', () => {
  const refCentro = resolverLocalizacaoReferencia({ manualLocation: 'Centro' });
  const refBacaxa = resolverLocalizacaoReferencia({ manualLocation: 'Bacaxá' });

  // Mesmo preço (R$ 26,00): quando usuário seleciona Centro, Loja Centro fica em 1º;
  // quando seleciona Bacaxá, Supermercado Bacaxá passa para 1º lugar.
  const rankingNoCentro = ranquearOfertasContextualmente(OFERTAS_ARROZ, {
    lojas: [LOJA_CENTRO, LOJA_BACAXA],
    localizacaoCliente: refCentro,
    urgencia: 'alta',
    clima: 'estavel',
  });
  assert.equal(rankingNoCentro[0].id, 'of-centro');
  assert.ok(rankingNoCentro[0].distanciaKm < 0.1);

  const rankingEmBacaxa = ranquearOfertasContextualmente(OFERTAS_ARROZ, {
    lojas: [LOJA_CENTRO, LOJA_BACAXA],
    localizacaoCliente: refBacaxa,
    urgencia: 'alta',
    clima: 'estavel',
  });
  assert.equal(rankingEmBacaxa[0].id, 'of-bacaxa');
  assert.ok(rankingEmBacaxa[0].distanciaKm < 0.1);
  assert.ok(
    calcularDistanciaKm(
      refBacaxa.latitude,
      refBacaxa.longitude,
      LOJA_BACAXA.latitude,
      LOJA_BACAXA.longitude
    ) < 0.1
  );
});

test('Privacidade (RF02/RF10): coordenadas pessoais do consumidor ficam apenas em memória e são removidas antes de gravar sessão em disco', () => {
  const authSrc = fs.readFileSync(path.resolve('Mobile/src/context/AuthContext.js'), 'utf8');
  const searchSrc = fs.readFileSync(
    path.resolve('Mobile/src/screens/catalog/SearchScreen.js'),
    'utf8'
  );

  // AuthContext deve sanitizar latitudeAtual/longitudeAtual antes de AsyncStorage.setItem(SESSION_KEY, ...)
  assert.ok(authSrc.includes('export function sanitizarSessaoParaDisco'));
  assert.ok(authSrc.includes('latitudeAtual: _lat'));
  assert.ok(authSrc.includes('longitudeAtual: _lng'));
  assert.equal(/atualizarLocalizacaoCliente\(/.test(authSrc), false, 'AuthContext não deve enviar GPS pessoal para persistência remota na conta');
  assert.equal(/AsyncStorage\.setItem\([^)]*userLocation/.test(authSrc), false);
  assert.equal(/AsyncStorage\.setItem|localStorage\.setItem/.test(searchSrc), false, 'SearchScreen não deve persistir localização em disco');
});

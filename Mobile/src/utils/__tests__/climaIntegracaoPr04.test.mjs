import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  STATUS_CLIMA,
  limparCacheClima,
  normalizarClima,
  obterClima,
} from '../../services/weatherService.js';
import {
  ehCodigoClimaChuva,
  obterFatorClimatico,
  enriquecerEOrdenarResultadosBusca,
} from '../insights.js';

const COORDS_SAQUAREMA = { latitude: -22.9329, longitude: -42.5114 };

const LOJAS_BASE = [
  { id: 'LA', nomeFantasia: 'Loja A (~4km)', latitude: -22.896927, longitude: -42.5114 },
  { id: 'LB', nomeFantasia: 'Loja B (~0.8km)', latitude: -22.925705, longitude: -42.5114 },
];

const OFERTAS_BASE = [
  { id: 'A', produtoId: 'p1', nome: 'Arroz 5kg', lojaId: 'LA', preco: 50.0, disponivel: true, quantidadeEstoque: 10 },
  { id: 'B', produtoId: 'p1', nome: 'Arroz 5kg', lojaId: 'LB', preco: 54.0, disponivel: true, quantidadeEstoque: 10 },
];

test('Cenário 1 — Resposta de clima estável retorna status ok e fator climático fc = 1.0', async () => {
  limparCacheClima();
  const apiMock = {
    get: async () => ({
      data: {
        localidade: { latitude: -22.93, longitude: -42.51, cidade: 'Saquarema', estado: 'RJ' },
        atual: { temperatura: 28, precipitacao: 0, codigoClima: 0, descricao: 'Céu limpo', icone: 'clear' },
      },
    }),
  };

  const res = await obterClima({ ...COORDS_SAQUAREMA, apiClient: apiMock });
  assert.equal(res.status, STATUS_CLIMA.OK);
  assert.equal(res.fatorClimatico, 1.0);
  assert.equal(res.chuva, false);
  assert.equal(obterFatorClimatico(res), 1.0);
});

test('Cenário 2 — Resposta indicando chuva (código WMO, código OWM ou precipitação > 0) retorna fc = 2.0', async () => {
  limparCacheClima();

  // 2a) Chuva por código WMO 61
  const resWmo = await obterClima({
    ...COORDS_SAQUAREMA,
    force: true,
    apiClient: {
      get: async () => ({
        data: { atual: { temperatura: 22, precipitacao: 0, codigoClima: 61, descricao: 'Chuva', icone: 'rain' } },
      }),
    },
  });
  assert.equal(resWmo.status, STATUS_CLIMA.OK);
  assert.equal(resWmo.fatorClimatico, 2.0);
  assert.equal(resWmo.chuva, true);
  assert.equal(obterFatorClimatico(resWmo), 2.0);

  // 2b) Chuva por volume de precipitação > 0 com código neutro (3 = nublado)
  limparCacheClima();
  const resPrecip = await obterClima({
    ...COORDS_SAQUAREMA,
    force: true,
    apiClient: {
      get: async () => ({
        data: { atual: { temperatura: 23, precipitacao: 1.8, codigoClima: 3, descricao: 'Nublado', icone: 'cloudy' } },
      }),
    },
  });
  assert.equal(resPrecip.status, STATUS_CLIMA.OK);
  assert.equal(resPrecip.fatorClimatico, 2.0);
  assert.equal(resPrecip.chuva, true);
  assert.equal(obterFatorClimatico(resPrecip), 2.0);

  // 2c) Payload estilo OpenWeatherMap (weather[0].id = 500 / rain['1h'] > 0)
  limparCacheClima();
  const resOwm = await obterClima({
    ...COORDS_SAQUAREMA,
    force: true,
    apiClient: {
      get: async () => ({
        data: {
          main: { temp: 21, humidity: 88 },
          weather: [{ id: 500, main: 'Rain', description: 'light rain' }],
          rain: { '1h': 0.9 },
        },
      }),
    },
  });
  assert.equal(resOwm.status, STATUS_CLIMA.OK);
  assert.equal(resOwm.fatorClimatico, 2.0);
  assert.equal(resOwm.chuva, true);
  assert.equal(ehCodigoClimaChuva(500), true);
  assert.equal(ehCodigoClimaChuva(61), true);
  assert.equal(ehCodigoClimaChuva(800), false);
});

test('Cenário 3 — Timeout na consulta meteorológica não trava e aplica fallback neutro fc = 1.0', async () => {
  limparCacheClima();
  const apiLenta = {
    get: () =>
      new Promise((resolve) => {
        setTimeout(() => resolve({ data: { atual: { temperatura: 25, codigoClima: 61 } } }), 250);
      }),
  };

  const res = await obterClima({
    ...COORDS_SAQUAREMA,
    apiClient: apiLenta,
    timeoutMs: 25,
  });

  assert.equal(res.status, STATUS_CLIMA.TIMEOUT);
  assert.equal(res.data, null);
  assert.equal(res.fatorClimatico, 1.0);
  assert.equal(res.chuva, false);
  assert.equal(obterFatorClimatico(res), 1.0);
});

test('Cenário 4 — Erro HTTP (500/503) retorna status erro-http e fallback neutro fc = 1.0', async () => {
  limparCacheClima();
  const apiErroHttp = {
    get: async () => {
      const err = new Error('Request failed with status code 503');
      err.response = { status: 503, data: { message: 'Service Unavailable' } };
      throw err;
    },
  };

  const res = await obterClima({ ...COORDS_SAQUAREMA, apiClient: apiErroHttp });
  assert.equal(res.status, STATUS_CLIMA.ERRO_HTTP);
  assert.equal(res.data, null);
  assert.equal(res.fatorClimatico, 1.0);
  assert.equal(res.chuva, false);
  assert.equal(obterFatorClimatico(res), 1.0);
});

test('Cenário 5 — Falha de conexão / rede offline retorna status offline e fallback neutro fc = 1.0', async () => {
  limparCacheClima();
  const apiOffline = {
    get: async () => {
      throw new Error('Network Error');
    },
  };

  const res = await obterClima({ ...COORDS_SAQUAREMA, apiClient: apiOffline });
  assert.equal(res.status, STATUS_CLIMA.OFFLINE);
  assert.equal(res.data, null);
  assert.equal(res.fatorClimatico, 1.0);
  assert.equal(res.chuva, false);
  assert.equal(obterFatorClimatico(res), 1.0);
});

test('Cenário 6 — Limite de cota (HTTP 429) retorna status cota-excedida e fallback neutro fc = 1.0', async () => {
  limparCacheClima();
  const api429 = {
    get: async () => {
      const err = new Error('Too Many Requests');
      err.response = { status: 429, data: { message: 'Quota exceeded' } };
      throw err;
    },
  };

  const res = await obterClima({ ...COORDS_SAQUAREMA, apiClient: api429 });
  assert.equal(res.status, STATUS_CLIMA.COTA_EXCEDIDA);
  assert.equal(res.data, null);
  assert.equal(res.fatorClimatico, 1.0);
  assert.equal(res.chuva, false);
  assert.equal(obterFatorClimatico(res), 1.0);
});

test('Cenário 7 — Resposta inválida / payload malformado retorna resposta-invalida e aplica fc = 1.0', async () => {
  for (const payloadRuim of [null, undefined, 'html-erro', [], {}, { atual: {} }]) {
    limparCacheClima();
    assert.equal(normalizarClima(payloadRuim), null);

    const res = await obterClima({
      ...COORDS_SAQUAREMA,
      apiClient: { get: async () => ({ data: payloadRuim }) },
    });

    assert.equal(res.status, STATUS_CLIMA.RESPOSTA_INVALIDA);
    assert.equal(res.data, null);
    assert.equal(res.fatorClimatico, 1.0);
    assert.equal(res.chuva, false);
    assert.equal(obterFatorClimatico(res), 1.0);
  }
});

test('Cenário 8 — Busca concluída normalmente com clima indisponível aplicando fator neutro fc = 1.0', async () => {
  limparCacheClima();
  const climaIndisponivel = await obterClima({
    ...COORDS_SAQUAREMA,
    apiClient: {
      get: async () => {
        const err = new Error('timeout of 5000ms exceeded');
        err.code = 'ECONNABORTED';
        throw err;
      },
    },
  });

  assert.equal(climaIndisponivel.status, STATUS_CLIMA.TIMEOUT);
  assert.equal(obterFatorClimatico(climaIndisponivel), 1.0);

  // Busca contextual com baixa urgência + clima indisponível (fc = 1.0):
  // Oferta A (P=50, D~4km) -> S = 36.20 (1º); Oferta B (P=54, D~0.8km) -> S = 38.04 (2º)
  const resultados = enriquecerEOrdenarResultadosBusca(
    OFERTAS_BASE,
    LOJAS_BASE,
    COORDS_SAQUAREMA,
    {
      ordenarPor: 'contextual',
      urgencia: 'baixa',
      clima: climaIndisponivel,
    }
  );

  assert.equal(resultados.length, 2);
  assert.equal(resultados[0].id, 'A');
  assert.equal(resultados[0].scoreContextual, 36.2);
  assert.equal(resultados[1].id, 'B');
  assert.equal(resultados[1].scoreContextual, 38.04);
});

test('Cenário 9 — Deduplicação concorrente, cache, cooldown de erro e ausência de chaves privadas expostas no Mobile', async () => {
  limparCacheClima();
  let chamadas = 0;
  let liberar;
  const bloqueio = new Promise((resolve) => {
    liberar = resolve;
  });

  const apiMock = {
    get: async () => {
      chamadas += 1;
      await bloqueio;
      return {
        data: {
          atual: { temperatura: 27, precipitacao: 0, codigoClima: 0, icone: 'clear' },
        },
      };
    },
  };

  // 4 chamadas concorrentes para a mesma região -> apenas 1 chamada real à API
  const p1 = obterClima({ ...COORDS_SAQUAREMA, apiClient: apiMock });
  const p2 = obterClima({ ...COORDS_SAQUAREMA, apiClient: apiMock });
  const p3 = obterClima({ latitude: -22.931, longitude: -42.512, apiClient: apiMock });
  const p4 = obterClima({ ...COORDS_SAQUAREMA, apiClient: apiMock });

  liberar();
  const [r1, r2, r3, r4] = await Promise.all([p1, p2, p3, p4]);
  assert.equal(chamadas, 1);
  assert.equal(r1.status, STATUS_CLIMA.OK);
  assert.equal(r2.status, STATUS_CLIMA.OK);
  assert.equal(r3.status, STATUS_CLIMA.OK);
  assert.equal(r4.status, STATUS_CLIMA.OK);

  // Chamada subsequente dentro do TTL usa cache sem nova chamada HTTP
  const r5 = await obterClima({ ...COORDS_SAQUAREMA, apiClient: apiMock });
  assert.equal(chamadas, 1);
  assert.equal(r5.fromCache, true);

  // Cooldown de erro: evita flood repetido imediato quando API falha
  limparCacheClima();
  let chamadasErro = 0;
  const apiFalha = {
    get: async () => {
      chamadasErro += 1;
      const err = new Error('500');
      err.response = { status: 500 };
      throw err;
    },
  };
  const e1 = await obterClima({ ...COORDS_SAQUAREMA, apiClient: apiFalha, cooldownMs: 5000 });
  const e2 = await obterClima({ ...COORDS_SAQUAREMA, apiClient: apiFalha, cooldownMs: 5000 });
  assert.equal(chamadasErro, 1);
  assert.equal(e1.status, STATUS_CLIMA.ERRO_HTTP);
  assert.equal(e2.status, STATUS_CLIMA.ERRO_HTTP);
  assert.equal(e2.fatorClimatico, 1.0);

  // Segurança: nenhuma chave privada de OpenWeatherMap/clima exposta em Mobile/src
  const weatherSrc = fs.readFileSync(path.resolve('Mobile/src/services/weatherService.js'), 'utf8');
  assert.equal(/OPENWEATHER_API_KEY|EXPO_PUBLIC_OPENWEATHER|appid=|api\.openweathermap\.org/i.test(weatherSrc), false);
});

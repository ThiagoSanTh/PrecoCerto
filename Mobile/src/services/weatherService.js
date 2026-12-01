import { obterCache, obterCacheStale, salvarCache, invalidarCache } from './feedCache.js';
import { ehCodigoClimaChuva, obterFatorClimatico } from '../utils/insights.js';

let cachedApiClient = null;
async function resolverApiClient(apiClient) {
  if (apiClient) return apiClient;
  if (!cachedApiClient) {
    const mod = await import('./api.js');
    cachedApiClient = mod.default || mod;
  }
  return cachedApiClient;
}

const NS = 'clima';
const TTL_MS = 15 * 60 * 1000;
const WEATHER_TIMEOUT_MS = 5000;
const ERROR_COOLDOWN_MS = 5000;

export const STATUS_CLIMA = Object.freeze({
  OK: 'ok',
  SEM_LOCALIZACAO: 'sem-localizacao',
  TIMEOUT: 'timeout',
  COTA_EXCEDIDA: 'cota-excedida',
  ERRO_HTTP: 'erro-http',
  OFFLINE: 'offline',
  RESPOSTA_INVALIDA: 'resposta-invalida',
  ERRO: 'erro',
});

const inFlightRequests = new Map();
const recentErrors = new Map();

export function limparCacheClima() {
  inFlightRequests.clear();
  recentErrors.clear();
  invalidarCache(NS);
}

function arredondar(valor) {
  if (valor == null || valor === '' || typeof valor === 'boolean') return null;
  const n = Number(valor);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100) / 100;
}

export function normalizarCoordenadasClima(latitude, longitude) {
  const lat = arredondar(latitude);
  const lng = arredondar(longitude);
  if (lat == null || lng == null) return null;
  if (lat === 0 && lng === 0) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { latitude: lat, longitude: lng };
}

function chaveCoordenadas(coords) {
  return `${coords.latitude.toFixed(2)}:${coords.longitude.toFixed(2)}`;
}

function numeroFinitoOuNulo(valor) {
  if (valor == null || valor === '' || typeof valor === 'boolean') return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function normalizarPrevisao(item) {
  if (!item || typeof item !== 'object') return null;
  return {
    dataHora: item.dataHora ?? item.DataHora ?? null,
    temperatura: numeroFinitoOuNulo(item.temperatura ?? item.Temperatura),
    temperaturaMinima: numeroFinitoOuNulo(item.temperaturaMinima ?? item.TemperaturaMinima),
    temperaturaMaxima: numeroFinitoOuNulo(item.temperaturaMaxima ?? item.TemperaturaMaxima),
    sensacaoTermica: numeroFinitoOuNulo(item.sensacaoTermica ?? item.SensacaoTermica),
    precipitacao: numeroFinitoOuNulo(item.precipitacao ?? item.Precipitacao),
    probabilidadePrecipitacao: numeroFinitoOuNulo(
      item.probabilidadePrecipitacao ?? item.ProbabilidadePrecipitacao
    ),
    codigoClima: numeroFinitoOuNulo(item.codigoClima ?? item.CodigoClima),
    descricao: item.descricao ?? item.Descricao ?? '',
    icone: item.icone ?? item.Icone ?? 'cloudy',
  };
}

export function normalizarClima(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;

  // Suporte tanto ao contrato do BackEnd (/api/Weather) quanto a payloads no formato OpenWeatherMap/Open-Meteo
  const temAtualBackend =
    (data.atual && typeof data.atual === 'object' && !Array.isArray(data.atual)) ||
    (data.Atual && typeof data.Atual === 'object' && !Array.isArray(data.Atual));
  const temCurrentOpenMeteo =
    data.current && typeof data.current === 'object' && !Array.isArray(data.current);
  const temOpenWeather =
    (data.main && typeof data.main === 'object') ||
    (Array.isArray(data.weather) && data.weather.length > 0);

  if (!temAtualBackend && !temCurrentOpenMeteo && !temOpenWeather) {
    return null;
  }

  const localidade = data.localidade ?? data.Localidade ?? {};
  const atual = data.atual ?? data.Atual ?? data.current ?? {};
  const owmWeather = Array.isArray(data.weather) ? data.weather[0] : null;
  const owmMain = data.main && typeof data.main === 'object' ? data.main : null;

  const temperatura = numeroFinitoOuNulo(
    atual.temperatura ??
      atual.Temperatura ??
      atual.temperature_2m ??
      owmMain?.temp
  );
  const sensacaoTermica = numeroFinitoOuNulo(
    atual.sensacaoTermica ??
      atual.SensacaoTermica ??
      atual.apparent_temperature ??
      owmMain?.feels_like
  );
  const umidade = numeroFinitoOuNulo(
    atual.umidade ??
      atual.Umidade ??
      atual.relative_humidity_2m ??
      owmMain?.humidity
  );
  const velocidadeVento = numeroFinitoOuNulo(
    atual.velocidadeVento ??
      atual.VelocidadeVento ??
      atual.wind_speed_10m ??
      data.wind?.speed
  );
  const precipitacao = numeroFinitoOuNulo(
    atual.precipitacao ??
      atual.Precipitacao ??
      atual.precipitation ??
      data.rain?.['1h'] ??
      data.rain?.['3h'] ??
      atual.rain?.['1h'] ??
      atual.rain?.['3h']
  );
  const probabilidadePrecipitacao = numeroFinitoOuNulo(
    atual.probabilidadePrecipitacao ?? atual.ProbabilidadePrecipitacao
  );
  const codigoClima = numeroFinitoOuNulo(
    atual.codigoClima ??
      atual.CodigoClima ??
      atual.weather_code ??
      owmWeather?.id
  );
  const descricao = String(
    atual.descricao ??
      atual.Descricao ??
      owmWeather?.description ??
      owmWeather?.main ??
      ''
  ).trim();
  const iconeBruto = String(
    atual.icone ?? atual.Icone ?? owmWeather?.main ?? ''
  )
    .trim()
    .toLowerCase();

  // Rejeita resposta vazia/malformada onde nenhum indicador meteorológico útil existe
  if (
    temperatura == null &&
    precipitacao == null &&
    codigoClima == null &&
    !descricao &&
    !iconeBruto
  ) {
    return null;
  }

  let icone = iconeBruto || 'cloudy';
  if (icone === 'thunderstorm') icone = 'thunder';
  else if (icone === 'clear') icone = 'clear';
  else if (icone === 'clouds') icone = 'cloudy';
  else if (
    icone !== 'rain' &&
    icone !== 'drizzle' &&
    icone !== 'thunder' &&
    ehCodigoClimaChuva(codigoClima)
  ) {
    icone = 'rain';
  }

  const chuvaDetectada =
    Boolean(atual.chuvaDetectada ?? atual.ChuvaDetectada ?? data.chuvaDetectada ?? data.ChuvaDetectada) ||
    ehCodigoClimaChuva(codigoClima) ||
    (precipitacao != null && precipitacao > 0) ||
    icone === 'rain' ||
    icone === 'drizzle' ||
    icone === 'thunder' ||
    descricao.toLowerCase().includes('chuva') ||
    descricao.toLowerCase().includes('garoa') ||
    descricao.toLowerCase().includes('tempestade');

  const fatorClimatico = chuvaDetectada ? 2.0 : 1.0;

  return {
    localidade: {
      latitude: numeroFinitoOuNulo(
        localidade.latitude ?? localidade.Latitude ?? data.coord?.lat
      ),
      longitude: numeroFinitoOuNulo(
        localidade.longitude ?? localidade.Longitude ?? data.coord?.lon
      ),
      cidade: localidade.cidade ?? localidade.Cidade ?? data.name ?? null,
      estado: localidade.estado ?? localidade.Estado ?? null,
      pais: localidade.pais ?? localidade.Pais ?? data.sys?.country ?? null,
    },
    atual: {
      temperatura,
      sensacaoTermica,
      umidade,
      velocidadeVento,
      precipitacao,
      probabilidadePrecipitacao,
      codigoClima,
      descricao,
      icone,
      momento: atual.momento ?? atual.Momento ?? atual.time ?? null,
      chuvaDetectada,
      fatorClimatico,
    },
    chuvaDetectada,
    fatorClimatico,
    horaria: Array.isArray(data.horaria ?? data.Horaria)
      ? (data.horaria ?? data.Horaria).map(normalizarPrevisao).filter(Boolean)
      : [],
    diaria: Array.isArray(data.diaria ?? data.Diaria)
      ? (data.diaria ?? data.Diaria).map(normalizarPrevisao).filter(Boolean)
      : [],
    obtidoEm: data.obtidoEm ?? data.ObtidoEm ?? null,
    deCache: Boolean(data.deCache ?? data.DeCache),
    desatualizado: Boolean(data.desatualizado ?? data.Desatualizado),
    provedor: data.provedor ?? data.Provedor ?? (temOpenWeather ? 'openweathermap' : 'open-meteo'),
  };
}

function classificarErroClima(error) {
  const code = String(error?.code || '').toUpperCase();
  const name = String(error?.name || '');
  const msg = String(error?.message || '').toLowerCase();

  if (
    code === 'ECONNABORTED' ||
    code === 'ETIMEDOUT' ||
    name === 'AbortError' ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('tempo limite')
  ) {
    return STATUS_CLIMA.TIMEOUT;
  }

  const httpStatus = Number(error?.response?.status ?? error?.status);
  if (httpStatus === 429) {
    return STATUS_CLIMA.COTA_EXCEDIDA;
  }
  if (Number.isFinite(httpStatus) && httpStatus >= 400) {
    return STATUS_CLIMA.ERRO_HTTP;
  }

  if (!error?.response) {
    return STATUS_CLIMA.OFFLINE;
  }

  return STATUS_CLIMA.ERRO;
}

function montarRespostaFallbackNeutro(status, extras = {}) {
  return {
    status,
    data: null,
    fatorClimatico: 1.0,
    chuva: false,
    fromCache: false,
    ...extras,
  };
}

/**
 * Consome GET /api/Weather (nunca chama o provedor meteorológico externo com chave privada no cliente).
 * Em qualquer falha (timeout, HTTP 4xx/5xx, cota 429, offline ou resposta inválida), nunca lança exceção
 * e aplica o fator climático neutro (fatorClimatico = 1.0, chuva = false).
 */
export async function obterClima({
  latitude,
  longitude,
  force = false,
  apiClient = null,
  timeoutMs = WEATHER_TIMEOUT_MS,
  allowStaleOnError = true,
  cooldownMs = ERROR_COOLDOWN_MS,
} = {}) {
  const coords = normalizarCoordenadasClima(latitude, longitude);
  if (!coords) {
    return montarRespostaFallbackNeutro(STATUS_CLIMA.SEM_LOCALIZACAO);
  }

  const cacheKey = coords;
  const inflightKey = chaveCoordenadas(coords);

  if (!force) {
    const cached = obterCache(NS, cacheKey, TTL_MS);
    if (cached) {
      const fc = obterFatorClimatico(cached);
      return {
        status: STATUS_CLIMA.OK,
        data: cached,
        fatorClimatico: fc,
        chuva: fc === 2.0,
        fromCache: true,
      };
    }

    const erroRecente = recentErrors.get(inflightKey);
    if (erroRecente && cooldownMs > 0 && Date.now() - erroRecente.ts < cooldownMs) {
      return { ...erroRecente.result, fromCooldown: true };
    }
  }

  if (inFlightRequests.has(inflightKey)) {
    return inFlightRequests.get(inflightKey);
  }

  const efetivoTimeout = Math.max(20, Number(timeoutMs) || WEATHER_TIMEOUT_MS);

  const promessa = (async () => {
    let timerId = null;
    try {
      const client = await resolverApiClient(apiClient);
      const requestPromise = client.get('/Weather', {
        params: { latitude: coords.latitude, longitude: coords.longitude },
        timeout: efetivoTimeout,
      });

      const timeoutPromise = new Promise((_, reject) => {
        timerId = setTimeout(() => {
          const err = new Error('Weather timeout');
          err.code = 'ECONNABORTED';
          reject(err);
        }, efetivoTimeout);
      });

      const response = await Promise.race([requestPromise, timeoutPromise]);
      const payload = response && 'data' in response ? response.data : response;
      const normalizado = normalizarClima(payload);

      if (!normalizado) {
        const resInvalida = montarRespostaFallbackNeutro(STATUS_CLIMA.RESPOSTA_INVALIDA);
        recentErrors.set(inflightKey, { ts: Date.now(), result: resInvalida });
        return resInvalida;
      }

      recentErrors.delete(inflightKey);
      salvarCache(NS, cacheKey, normalizado);
      const fc = obterFatorClimatico(normalizado);
      return {
        status: STATUS_CLIMA.OK,
        data: normalizado,
        fatorClimatico: fc,
        chuva: fc === 2.0,
        fromCache: false,
      };
    } catch (error) {
      const statusErro = classificarErroClima(error);
      if (allowStaleOnError) {
        const stale = obterCacheStale(NS, cacheKey);
        if (stale) {
          const fcStale = obterFatorClimatico(stale);
          return {
            status: STATUS_CLIMA.OK,
            data: { ...stale, desatualizado: true },
            fatorClimatico: fcStale,
            chuva: fcStale === 2.0,
            fromCache: true,
            stale: true,
            erroOriginal: statusErro,
          };
        }
      }

      const fallback = montarRespostaFallbackNeutro(statusErro);
      recentErrors.set(inflightKey, { ts: Date.now(), result: fallback });
      return fallback;
    } finally {
      if (timerId) clearTimeout(timerId);
      inFlightRequests.delete(inflightKey);
    }
  })();

  inFlightRequests.set(inflightKey, promessa);
  return promessa;
}

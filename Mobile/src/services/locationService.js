const GPS_TIMEOUT_MS = 8000;
const CACHE_MAX_AGE_MS = 5 * 60 * 1000;

let cachedExpoLocation = null;

async function resolverLocationProvider(locationProvider) {
  if (locationProvider) return locationProvider;
  if (!cachedExpoLocation) {
    cachedExpoLocation = await import('expo-location');
  }
  return cachedExpoLocation;
}

export const STATUS_LOCALIZACAO = Object.freeze({
  GRANTED: 'granted',
  PERMISSION_DENIED: 'permission_denied',
  UNAVAILABLE: 'unavailable',
  TIMEOUT: 'timeout',
  INVALID_COORDS: 'invalid_coords',
});

export const MENSAGENS_ERRO_LOCALIZACAO = Object.freeze({
  [STATUS_LOCALIZACAO.PERMISSION_DENIED]:
    'Localização via GPS não autorizada. Selecione um bairro ou referência em Saquarema para calcular distâncias.',
  [STATUS_LOCALIZACAO.UNAVAILABLE]:
    'Serviço de GPS indisponível no momento. Selecione um bairro ou referência em Saquarema para continuar.',
  [STATUS_LOCALIZACAO.TIMEOUT]:
    'Tempo limite do GPS esgotado. Selecione um bairro ou referência em Saquarema para calcular distâncias.',
  [STATUS_LOCALIZACAO.INVALID_COORDS]:
    'Coordenadas do GPS inválidas. Selecione um bairro ou referência em Saquarema manualmente.',
});

export function obterMensagemErroLocalizacao(status) {
  if (!status || status === STATUS_LOCALIZACAO.GRANTED) return null;
  return (
    MENSAGENS_ERRO_LOCALIZACAO[status] ||
    MENSAGENS_ERRO_LOCALIZACAO[STATUS_LOCALIZACAO.UNAVAILABLE]
  );
}

export function validarCoordenadasGps(coords) {
  if (!coords || typeof coords !== 'object') return false;
  if (coords.latitude == null || coords.longitude == null) return false;
  if (coords.latitude === '' || coords.longitude === '') return false;
  const lat = Number(coords.latitude);
  const lng = Number(coords.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

function classificarErroGps(error) {
  const msg = String(error?.message || error?.code || '').toLowerCase();
  if (msg.includes('timeout') || msg.includes('timed out') || msg.includes('tempo limite')) {
    return STATUS_LOCALIZACAO.TIMEOUT;
  }
  if (
    msg.includes('denied') ||
    msg.includes('permiss') ||
    msg.includes('not authorized') ||
    msg.includes('unauthorized')
  ) {
    return STATUS_LOCALIZACAO.PERMISSION_DENIED;
  }
  if (msg.includes('invalid') || msg.includes('coordenada')) {
    return STATUS_LOCALIZACAO.INVALID_COORDS;
  }
  return STATUS_LOCALIZACAO.UNAVAILABLE;
}

/**
 * Solicita localização GPS com diagnóstico completo sem lançar exceção (RF02 / RF10 / CT02).
 * Retorna { ok, status, coords, latitude, longitude, origem, mensagem }.
 */
export async function solicitarLocalizacaoGps({
  allowCached = true,
  timeoutMs = GPS_TIMEOUT_MS,
  locationProvider = null,
} = {}) {
  try {
    const provider = await resolverLocationProvider(locationProvider);

    if (typeof provider.hasServicesEnabledAsync === 'function') {
      const enabled = await provider.hasServicesEnabledAsync();
      if (enabled === false) {
        const status = STATUS_LOCALIZACAO.UNAVAILABLE;
        return {
          ok: false,
          status,
          coords: null,
          latitude: null,
          longitude: null,
          origem: null,
          mensagem: obterMensagemErroLocalizacao(status),
        };
      }
    }

    if (typeof provider.requestForegroundPermissionsAsync !== 'function') {
      const status = STATUS_LOCALIZACAO.UNAVAILABLE;
      return {
        ok: false,
        status,
        coords: null,
        latitude: null,
        longitude: null,
        origem: null,
        mensagem: obterMensagemErroLocalizacao(status),
      };
    }

    const perm = await provider.requestForegroundPermissionsAsync();
    if (!perm || perm.status !== 'granted') {
      const status = STATUS_LOCALIZACAO.PERMISSION_DENIED;
      return {
        ok: false,
        status,
        coords: null,
        latitude: null,
        longitude: null,
        origem: null,
        mensagem: obterMensagemErroLocalizacao(status),
      };
    }

    if (allowCached && typeof provider.getLastKnownPositionAsync === 'function') {
      try {
        const last = await provider.getLastKnownPositionAsync({
          maxAge: CACHE_MAX_AGE_MS,
        });
        if (last?.coords && validarCoordenadasGps(last.coords)) {
          const latitude = Number(last.coords.latitude);
          const longitude = Number(last.coords.longitude);
          return {
            ok: true,
            status: STATUS_LOCALIZACAO.GRANTED,
            coords: { latitude, longitude },
            latitude,
            longitude,
            origem: 'gps',
            mensagem: null,
          };
        }
      } catch {
        /* segue para posição atual */
      }
    }

    if (typeof provider.getCurrentPositionAsync !== 'function') {
      const status = STATUS_LOCALIZACAO.UNAVAILABLE;
      return {
        ok: false,
        status,
        coords: null,
        latitude: null,
        longitude: null,
        origem: null,
        mensagem: obterMensagemErroLocalizacao(status),
      };
    }

    const accuracy = provider?.Accuracy?.Balanced ?? 3;
    let timerId = null;
    const position = await Promise.race([
      provider.getCurrentPositionAsync({ accuracy }),
      new Promise((_, reject) => {
        timerId = setTimeout(() => {
          const err = new Error('GPS timeout');
          err.code = STATUS_LOCALIZACAO.TIMEOUT;
          reject(err);
        }, Math.max(10, Number(timeoutMs) || GPS_TIMEOUT_MS));
      }),
    ]).finally(() => {
      if (timerId) clearTimeout(timerId);
    });

    if (!position?.coords || !validarCoordenadasGps(position.coords)) {
      const status = STATUS_LOCALIZACAO.INVALID_COORDS;
      return {
        ok: false,
        status,
        coords: null,
        latitude: null,
        longitude: null,
        origem: null,
        mensagem: obterMensagemErroLocalizacao(status),
      };
    }

    const latitude = Number(position.coords.latitude);
    const longitude = Number(position.coords.longitude);
    return {
      ok: true,
      status: STATUS_LOCALIZACAO.GRANTED,
      coords: { latitude, longitude },
      latitude,
      longitude,
      origem: 'gps',
      mensagem: null,
    };
  } catch (error) {
    const status = classificarErroGps(error);
    return {
      ok: false,
      status,
      coords: null,
      latitude: null,
      longitude: null,
      origem: null,
      mensagem: obterMensagemErroLocalizacao(status),
    };
  }
}

/**
 * Solicita permissão e obtém coordenadas do dispositivo.
 * Por padrão lança erro amigável em PT-BR (com error.status e error.diagnostico) se falhar,
 * ou retorna o objeto de diagnóstico completo quando { throwOnError: false } é passado.
 */
export async function obterLocalizacaoAtual({
  allowCached = true,
  timeoutMs = GPS_TIMEOUT_MS,
  locationProvider = null,
  throwOnError = true,
} = {}) {
  const resultado = await solicitarLocalizacaoGps({
    allowCached,
    timeoutMs,
    locationProvider,
  });

  if (!resultado.ok) {
    if (!throwOnError) {
      return resultado;
    }
    const err = new Error(resultado.mensagem || 'Não foi possível obter a localização.');
    err.status = resultado.status;
    err.diagnostico = resultado;
    throw err;
  }

  return resultado;
}

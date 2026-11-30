const DELTA_PADRAO = 0.05;
const DELTA_MIN = 0.02;

export function temCoordenadasValidas(ponto) {
  if (!ponto || typeof ponto !== 'object') return false;
  if (ponto.latitude == null || ponto.longitude == null) return false;
  if (ponto.latitude === '' || ponto.longitude === '') return false;
  const lat = Number(ponto.latitude);
  const lng = Number(ponto.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

export function filtrarProdutosComCoordenadas(produtos) {
  return (produtos || []).filter(temCoordenadasValidas);
}

export function contarProdutosSemCoordenadas(produtos) {
  return (produtos || []).filter((p) => !temCoordenadasValidas(p)).length;
}

export function formatarPrecoBrl(valor) {
  return Number(valor).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

/**
 * Coordenadas de referência padrão: Saquarema, RJ (RF02 / RF10 / CT02 do PFC)
 */
export const COORDENADAS_SAQUAREMA = Object.freeze({
  latitude: -22.9329,
  longitude: -42.5114,
  zoom: 13,
});
export const SAQUAREMA_CENTER = Object.freeze([-22.9329, -42.5114]);
export const SAQUAREMA_ZOOM = 13;

/**
 * Catálogo determinístico de bairros e referências de Saquarema/RJ para fallback manual (RF02 / RF10 / CT02).
 */
export const BAIRROS_SAQUAREMA = Object.freeze([
  Object.freeze({
    id: 'centro',
    nome: 'Centro',
    latitude: -22.9329,
    longitude: -42.5114,
    zoom: 13,
  }),
  Object.freeze({
    id: 'bacaxa',
    nome: 'Bacaxá',
    latitude: -22.8986,
    longitude: -42.4675,
    zoom: 14,
  }),
  Object.freeze({
    id: 'itauna',
    nome: 'Itaúna',
    latitude: -22.9328,
    longitude: -42.4872,
    zoom: 14,
  }),
  Object.freeze({
    id: 'boqueirao',
    nome: 'Boqueirão',
    latitude: -22.9347,
    longitude: -42.4958,
    zoom: 14,
  }),
  Object.freeze({
    id: 'barra-nova',
    nome: 'Barra Nova',
    latitude: -22.9369,
    longitude: -42.4811,
    zoom: 14,
  }),
  Object.freeze({
    id: 'jacone',
    nome: 'Jaconé',
    latitude: -22.9439,
    longitude: -42.6331,
    zoom: 14,
  }),
  Object.freeze({
    id: 'sampaio-correa',
    nome: 'Sampaio Corrêa',
    latitude: -22.8475,
    longitude: -42.5872,
    zoom: 14,
  }),
  Object.freeze({
    id: 'vilatur',
    nome: 'Vilatur',
    latitude: -22.9361,
    longitude: -42.3967,
    zoom: 14,
  }),
]);

function normalizarTextoBairro(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

export function listarBairrosReferencia() {
  return BAIRROS_SAQUAREMA.map((b) => ({ ...b }));
}

export function obterBairroReferencia(idOuNome) {
  if (!idOuNome) return null;
  if (typeof idOuNome === 'object') {
    if (temCoordenadasValidas(idOuNome)) {
      const id = normalizarTextoBairro(idOuNome.id || idOuNome.nome || 'manual');
      return {
        id: id || 'manual',
        nome: String(idOuNome.nome || idOuNome.bairroNome || idOuNome.label || 'Saquarema').trim(),
        latitude: Number(idOuNome.latitude),
        longitude: Number(idOuNome.longitude),
        zoom: Number(idOuNome.zoom) || SAQUAREMA_ZOOM,
      };
    }
    const chaveObj = idOuNome.id || idOuNome.nome || idOuNome.bairroId || idOuNome.bairroNome;
    if (!chaveObj) return null;
    return obterBairroReferencia(String(chaveObj));
  }

  const alvo = normalizarTextoBairro(idOuNome);
  if (!alvo) return null;

  const encontrado = BAIRROS_SAQUAREMA.find(
    (b) =>
      normalizarTextoBairro(b.id) === alvo ||
      normalizarTextoBairro(b.nome) === alvo
  );
  return encontrado ? { ...encontrado } : null;
}

/**
 * Resolve a localização ativa do consumidor priorizando seleção manual válida ou GPS válido.
 * Se usarFallbackPadrao === true e nenhuma localização existir, retorna Saquarema padrão (-22.9329, -42.5114, zoom 13).
 */
export function resolverLocalizacaoReferencia({
  gpsLocation = null,
  manualLocation = null,
  fallbackPadrao = false,
} = {}) {
  const manualResolvido =
    typeof manualLocation === 'string'
      ? obterBairroReferencia(manualLocation)
      : temCoordenadasValidas(manualLocation)
        ? manualLocation
        : obterBairroReferencia(manualLocation);

  if (manualResolvido && temCoordenadasValidas(manualResolvido)) {
    const bairro = obterBairroReferencia(manualResolvido.id || manualResolvido.nome || manualResolvido.bairroNome);
    const nomeBairro =
      manualResolvido.bairroNome ||
      manualResolvido.nome ||
      bairro?.nome ||
      'Referência manual';
    return {
      latitude: Number(manualResolvido.latitude),
      longitude: Number(manualResolvido.longitude),
      zoom: Number(manualResolvido.zoom || bairro?.zoom || SAQUAREMA_ZOOM),
      origem: 'manual',
      bairroId: manualResolvido.id || bairro?.id || normalizarTextoBairro(nomeBairro),
      bairroNome: nomeBairro,
      label: `${nomeBairro}, Saquarema - RJ`,
    };
  }

  if (gpsLocation && temCoordenadasValidas(gpsLocation)) {
    return {
      latitude: Number(gpsLocation.latitude),
      longitude: Number(gpsLocation.longitude),
      zoom: Number(gpsLocation.zoom) || SAQUAREMA_ZOOM,
      origem: gpsLocation.origem === 'manual' ? 'manual' : 'gps',
      bairroId: gpsLocation.bairroId || null,
      bairroNome: gpsLocation.bairroNome || null,
      label: gpsLocation.label || (gpsLocation.bairroNome ? `${gpsLocation.bairroNome}, Saquarema - RJ` : 'GPS atual'),
    };
  }

  if (fallbackPadrao) {
    return {
      latitude: COORDENADAS_SAQUAREMA.latitude,
      longitude: COORDENADAS_SAQUAREMA.longitude,
      zoom: SAQUAREMA_ZOOM,
      origem: 'padrao',
      bairroId: 'centro',
      bairroNome: 'Saquarema',
      label: 'Saquarema - RJ',
    };
  }

  return null;
}

/**
 * Calcula região do mapa incluindo cliente e pins dos produtos.
 */
export function calcularRegiaoMapa(localizacaoCliente, produtosComCoordenadas) {
  const pontos = [];

  if (temCoordenadasValidas(localizacaoCliente)) {
    pontos.push({
      latitude: Number(localizacaoCliente.latitude),
      longitude: Number(localizacaoCliente.longitude),
    });
  }

  (produtosComCoordenadas || []).filter(temCoordenadasValidas).forEach((p) => {
    pontos.push({
      latitude: Number(p.latitude),
      longitude: Number(p.longitude),
    });
  });

  if (pontos.length === 0) {
    return {
      latitude: COORDENADAS_SAQUAREMA.latitude,
      longitude: COORDENADAS_SAQUAREMA.longitude,
      zoom: SAQUAREMA_ZOOM,
      latitudeDelta: 0.05,
      longitudeDelta: 0.05,
    };
  }

  if (pontos.length === 1) {
    return {
      latitude: pontos[0].latitude,
      longitude: pontos[0].longitude,
      latitudeDelta: DELTA_PADRAO,
      longitudeDelta: DELTA_PADRAO,
    };
  }

  let minLat = pontos[0].latitude;
  let maxLat = pontos[0].latitude;
  let minLng = pontos[0].longitude;
  let maxLng = pontos[0].longitude;

  pontos.forEach((p) => {
    minLat = Math.min(minLat, p.latitude);
    maxLat = Math.max(maxLat, p.latitude);
    minLng = Math.min(minLng, p.longitude);
    maxLng = Math.max(maxLng, p.longitude);
  });

  const latitude = (minLat + maxLat) / 2;
  const longitude = (minLng + maxLng) / 2;
  const latitudeDelta = Math.max(maxLat - minLat + DELTA_MIN, DELTA_PADRAO);
  const longitudeDelta = Math.max(maxLng - minLng + DELTA_MIN, DELTA_PADRAO);

  return { latitude, longitude, latitudeDelta, longitudeDelta };
}

export function inicialPlaceholder(nome) {
  const letra = (nome || '?').trim().charAt(0).toUpperCase();
  return letra || '?';
}

/** Normaliza loja da API para o marcador do mapa. */
export function normalizarLojaParaMapa(loja) {
  const lat =
    loja?.latitude ??
    loja?.Latitude ??
    loja?.endereco?.latitude ??
    loja?.Endereco?.Latitude;
  const lng =
    loja?.longitude ??
    loja?.Longitude ??
    loja?.endereco?.longitude ??
    loja?.Endereco?.Longitude;
  const nome = loja?.nomeFantasia ?? loja?.NomeFantasia ?? 'Loja';
  const logradouro = loja?.endereco?.logradouro ?? loja?.Endereco?.Logradouro ?? '';
  const cidade = loja?.endereco?.cidade ?? loja?.Endereco?.Cidade ?? '';

  return {
    id: loja?.id ?? loja?.Id,
    lat: lat != null && lat !== '' ? Number(lat) : null,
    lng: lng != null && lng !== '' ? Number(lng) : null,
    nome,
    endereco: [logradouro, cidade].filter(Boolean).join(' — '),
    media: loja?.mediaAvaliacoes ?? loja?.MediaAvaliacoes ?? null,
    inicial: inicialPlaceholder(nome),
  };
}

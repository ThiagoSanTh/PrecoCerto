import {
  formatarPrecoBrl,
  inicialPlaceholder,
  temCoordenadasValidas,
  COORDENADAS_SAQUAREMA,
  SAQUAREMA_CENTER,
  SAQUAREMA_ZOOM,
} from './mapaUtils.js';
import { nomeProduto } from './produtoUtils.js';
import {
  escapeHtml,
  safeJsonForScript,
  sanitizeHttpImageUrl,
} from './securityUtils.js';

export const MAPBOX_PUBLIC_TOKEN = process.env.EXPO_PUBLIC_MAPBOX_TOKEN || '';

/** Minúsculas, sem acento, espaços colapsados. */
export function normalizarEnderecoMapa(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function chaveCoordLoja(lat, lng) {
  return `${Number(lat).toFixed(5)},${Number(lng).toFixed(5)}`;
}

/** Chave de texto só com número de porta. Sem número, a coordenada decide. */
function chaveEnderecoComNumero(loja) {
  if (Object.prototype.hasOwnProperty.call(loja, 'enderecoGrupo')) {
    const norm = normalizarEnderecoMapa(loja.enderecoGrupo);
    return /\d/.test(norm) ? norm : '';
  }
  const norm = normalizarEnderecoMapa(loja.endereco);
  return /\d/.test(norm) ? norm : '';
}

/**
 * Junta lojas pelo endereço só quando há número, ou pela coordenada (~5 casas).
 * Grupo com 1 loja continua pin comum; 2+ vira o pin de prédio.
 */
export function agruparLojasPorEndereco(lojas) {
  const items = [];
  for (const loja of lojas || []) {
    if (loja?.lat == null || loja?.lat === '' || loja?.lng == null || loja?.lng === '') continue;
    const lat = Number(loja.lat);
    const lng = Number(loja.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    items.push(loja);
  }

  const parent = items.map((_, i) => i);
  const find = (i) => {
    let x = i;
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unite = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const byEnd = new Map();
  const byGeo = new Map();
  items.forEach((loja, i) => {
    const end = chaveEnderecoComNumero(loja);
    if (end) {
      const prev = byEnd.get(end);
      if (prev == null) byEnd.set(end, i);
      else unite(prev, i);
    }
    const geo = chaveCoordLoja(loja.lat, loja.lng);
    const prevGeo = byGeo.get(geo);
    if (prevGeo == null) byGeo.set(geo, i);
    else unite(prevGeo, i);
  });

  const grupos = new Map();
  items.forEach((loja, i) => {
    const root = find(i);
    let grupo = grupos.get(root);
    if (!grupo) {
      grupo = { lojas: [] };
      grupos.set(root, grupo);
    }
    grupo.lojas.push(loja);
  });

  return [...grupos.values()].map((grupo) => {
    let lat = 0;
    let lng = 0;
    for (const loja of grupo.lojas) {
      lat += Number(loja.lat);
      lng += Number(loja.lng);
    }
    return {
      lat: lat / grupo.lojas.length,
      lng: lng / grupo.lojas.length,
      lojas: grupo.lojas,
    };
  });
}

export function prepararDadosMapaLeaflet(localizacaoCliente, produtos) {
  const marcadores = (produtos || [])
    .filter(temCoordenadasValidas)
    .map((p) => {
      const nome = nomeProduto(p);
      return {
        id: p.id,
        lat: Number(p.latitude),
        lng: Number(p.longitude),
        nome,
        preco: formatarPrecoBrl(p.preco),
        loja: p.lojaNomeFantasia || '',
        endereco: [p.logradouro, p.cidade].filter(Boolean).join(' — '),
        imagemUrl: sanitizeHttpImageUrl(p.imagemUrl),
        inicial: inicialPlaceholder(nome),
      };
    });

  const pontos = marcadores.map((m) => [m.lat, m.lng]);
  const clienteValido = temCoordenadasValidas(localizacaoCliente);

  if (clienteValido) {
    pontos.push([
      Number(localizacaoCliente.latitude),
      Number(localizacaoCliente.longitude),
    ]);
  }

  let view = { center: SAQUAREMA_CENTER, zoom: SAQUAREMA_ZOOM, bounds: null };

  if (pontos.length === 1) {
    const zoomUnico =
      clienteValido && Number.isFinite(Number(localizacaoCliente?.zoom))
        ? Number(localizacaoCliente.zoom)
        : SAQUAREMA_ZOOM;
    view = { center: pontos[0], zoom: zoomUnico, bounds: null };
  } else if (pontos.length > 1) {
    let minLat = pontos[0][0];
    let maxLat = pontos[0][0];
    let minLng = pontos[0][1];
    let maxLng = pontos[0][1];
    pontos.forEach(([lat, lng]) => {
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
    });
    view = {
      center: [(minLat + maxLat) / 2, (minLng + maxLng) / 2],
      zoom: SAQUAREMA_ZOOM,
      bounds: [
        [minLat, minLng],
        [maxLat, maxLng],
      ],
    };
  }

  const cliente = clienteValido
    ? {
        lat: Number(localizacaoCliente.latitude),
        lng: Number(localizacaoCliente.longitude),
      }
    : null;

  return { marcadores, cliente, view };
}

export function buildLeafletMapHtml(dadosMapa) {
  const base =
    dadosMapa?.view && Array.isArray(dadosMapa?.marcadores)
      ? dadosMapa
      : prepararDadosMapaLeaflet(
          dadosMapa?.localizacaoCliente ?? dadosMapa?.cliente ?? null,
          dadosMapa?.produtos ?? dadosMapa?.marcadores ?? []
        );
  const mapboxToken = dadosMapa?.mapboxToken || MAPBOX_PUBLIC_TOKEN;
  const payload = safeJsonForScript({ ...base, ...dadosMapa, view: base.view, mapboxToken });

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <!-- Google Fonts gera CSS dinamico por User-Agent; SRI estatico nao se aplica -->
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&family=Sora:wght@600;700&display=swap" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H" crossorigin="" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH" crossorigin=""></script>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body, #map { width: 100%; height: 100%; background: #EFF3E8; font-family: 'Manrope', system-ui, sans-serif; }
    .pin {
      width: 42px;
      height: 42px;
      border-radius: 50%;
      border: 2.5px solid #B6F035;
      background: #0E7C66;
      color: #F8FFFC;
      font-family: 'Sora', system-ui, sans-serif;
      font-weight: 700;
      font-size: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 12px rgba(15, 29, 34, 0.28);
    }
    .pin-img {
      background-color: #FFFFFF;
      overflow: hidden;
      border-radius: 50%;
    }
    .pin-img img {
      display: block;
      width: 38px;
      height: 38px;
      object-fit: cover;
      border-radius: 50%;
    }
    .pin-cliente {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: #0E7C66;
      border: 3px solid #FFFFFF;
      box-shadow: 0 0 0 4px rgba(14, 124, 102, 0.28);
    }
    .leaflet-popup-content-wrapper {
      border-radius: 16px;
      border: 1px solid #DDE5E1;
      box-shadow: 0 10px 28px rgba(15, 29, 34, 0.16);
    }
    .leaflet-popup-content { margin: 12px 14px; font-family: 'Manrope', system-ui, sans-serif; font-size: 14px; line-height: 1.4; }
    .popup-title { font-family: 'Sora', system-ui, sans-serif; font-weight: 700; font-size: 15px; color: #0F1D22; }
    .popup-price { color: #0E7C66; font-weight: 800; margin-top: 4px; font-variant-numeric: tabular-nums; }
    .popup-meta { color: #5B6E74; font-size: 12px; margin-top: 4px; }
    .popup-btn {
      display: block;
      width: 100%;
      margin-top: 10px;
      padding: 9px 12px;
      background: #0E7C66;
      color: #F8FFFC;
      font-weight: 700;
      font-size: 13px;
      border: none;
      border-radius: 10px;
      cursor: pointer;
      text-align: center;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    const DATA = ${payload};

    function esc(text) {
      return String(text == null ? '' : text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function safeImgUrl(url) {
      if (typeof url !== 'string') return null;
      var trimmed = url.trim();
      if (!/^https?:\\/\\//i.test(trimmed) || /[\\s"'<>\\\\]/.test(trimmed)) return null;
      return trimmed;
    }

    function postToApp(data) {
      var json = JSON.stringify(data);
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(json);
      } else if (window.parent && window.parent !== window) {
        window.parent.postMessage(json, '*');
      }
    }

    const map = L.map('map', {
      zoomControl: false,
      dragging: true,
      touchZoom: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      boxZoom: true,
      keyboard: true,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    var mapboxToken = DATA.mapboxToken;
    var tileLayer;
    if (mapboxToken) {
      tileLayer = L.tileLayer('https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/512/{z}/{x}/{y}@2x?access_token=' + encodeURIComponent(mapboxToken), {
        maxZoom: 19,
        tileSize: 512,
        zoomOffset: -1,
        attribution: '&copy; Mapbox &copy; OpenStreetMap'
      }).addTo(map);
    } else {
      tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        referrerPolicy: 'origin',
        attribution: '&copy; OpenStreetMap'
      }).addTo(map);
    }

    var fallbackAdded = false;
    tileLayer.on('tileerror', function() {
      if (!fallbackAdded) {
        fallbackAdded = true;
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          referrerPolicy: 'origin',
          attribution: '&copy; OpenStreetMap'
        }).addTo(map);
      }
    });

    function popupHtml(m) {
      const parts = [
        '<div class="popup-title">' + esc(m.nome) + '</div>',
        '<div class="popup-price">' + esc(m.preco) + '</div>'
      ];
      if (m.loja) parts.push('<div class="popup-meta">' + esc(m.loja) + '</div>');
      if (m.endereco) parts.push('<div class="popup-meta">' + esc(m.endereco) + '</div>');
      parts.push(
        '<button type="button" class="popup-btn" data-id="' + esc(m.id) + '">Mais informações</button>'
      );
      return parts.join('');
    }

    function pinHtml(m) {
      var src = safeImgUrl(m.imagemUrl);
      if (src) {
        return '<div class="pin pin-img"><img src="' + esc(src) + '" alt="" width="38" height="38" /></div>';
      }
      return '<div class="pin">' + esc(m.inicial) + '</div>';
    }

    DATA.marcadores.forEach(function(m) {
      const icon = L.divIcon({
        html: pinHtml(m),
        className: '',
        iconSize: [42, 42],
        iconAnchor: [21, 42],
        popupAnchor: [0, -42]
      });
      const marker = L.marker([m.lat, m.lng], { icon: icon })
        .addTo(map)
        .bindPopup(popupHtml(m));

      marker.on('popupopen', function() {
        var btns = document.querySelectorAll('.popup-btn');
        btns.forEach(function(btn) {
          if (btn.getAttribute('data-id') === String(m.id)) {
            btn.onclick = function(e) {
              e.stopPropagation();
              postToApp({ type: 'product', productId: m.id });
            };
          }
        });
      });
    });

    if (DATA.cliente) {
      const clienteIcon = L.divIcon({
        html: '<div class="pin-cliente"></div>',
        className: '',
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      });
      L.marker([DATA.cliente.lat, DATA.cliente.lng], { icon: clienteIcon })
        .addTo(map)
        .bindPopup('Você está aqui');
    }

    if (DATA.view.bounds) {
      map.fitBounds(DATA.view.bounds, { padding: [48, 48], maxZoom: 16 });
    } else {
      map.setView(DATA.view.center, DATA.view.zoom);
    }
  </script>
</body>
</html>`;
}

/** Normaliza loja da API para o marcador plano usado no mapa do feed. */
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
  const numero = loja?.endereco?.numero ?? loja?.Endereco?.Numero ?? '';
  const cidade = loja?.endereco?.cidade ?? loja?.Endereco?.Cidade ?? '';

  return {
    id: loja?.id ?? loja?.Id,
    lat: lat != null && lat !== '' ? Number(lat) : null,
    lng: lng != null && lng !== '' ? Number(lng) : null,
    nome,
    endereco: [logradouro, cidade].filter(Boolean).join(' — '),
    enderecoGrupo: String(numero).trim()
      ? [logradouro, numero, cidade].filter(Boolean).join(' ')
      : '',
    media: loja?.mediaAvaliacoes ?? loja?.MediaAvaliacoes ?? null,
    inicial: inicialPlaceholder(nome),
  };
}

export function prepararDadosMapaLojas(localizacaoCliente, lojas) {
  const marcadores = (lojas || []).filter(
    (l) =>
      Number.isFinite(l.lat) &&
      Number.isFinite(l.lng) &&
      l.lat >= -90 &&
      l.lat <= 90 &&
      l.lng >= -180 &&
      l.lng <= 180 &&
      !(l.lat === 0 && l.lng === 0)
  );

  const clienteValido = temCoordenadasValidas(localizacaoCliente);
  const center = clienteValido
    ? [Number(localizacaoCliente.latitude), Number(localizacaoCliente.longitude)]
    : SAQUAREMA_CENTER;
  const zoom =
    clienteValido && Number.isFinite(Number(localizacaoCliente?.zoom))
      ? Number(localizacaoCliente.zoom)
      : SAQUAREMA_ZOOM;

  const view = { center, zoom, bounds: null };

  const cliente = clienteValido
    ? {
        lat: Number(localizacaoCliente.latitude),
        lng: Number(localizacaoCliente.longitude),
      }
    : null;

  return { marcadores, cliente, view };
}

/** Sanitiza strings das lojas exibidas no HTML do mapa do feed. */
export function sanitizarLojasParaHtml(marcadores) {
  return marcadores.map((m) => ({
    ...m,
    nome: escapeHtml(m.nome),
    endereco: escapeHtml(m.endereco),
    enderecoGrupo: escapeHtml(m.enderecoGrupo),
    inicial: escapeHtml(m.inicial),
  }));
}

/**
 * Mapa do feed com identidade visual Preço Certo (#0E7C66, #0F1D22, #B6F035)
 * e motor de rotas integrado (OSRM + Polyline em camadas + resumo de trajeto).
 */
export function buildLojasMapHtml(dadosMapa) {
  const base =
    dadosMapa?.view && Array.isArray(dadosMapa?.marcadores)
      ? dadosMapa
      : prepararDadosMapaLojas(
          dadosMapa?.localizacaoCliente ?? dadosMapa?.cliente ?? null,
          dadosMapa?.marcadores ?? dadosMapa?.lojas ?? []
        );
  const mapboxToken = dadosMapa?.mapboxToken || MAPBOX_PUBLIC_TOKEN;
  const marcadores = Array.isArray(base.marcadores) ? base.marcadores : [];
  const grupos = agruparLojasPorEndereco(marcadores).map((g) => ({
    lat: g.lat,
    lng: g.lng,
    ids: g.lojas.map((l) => l.id),
  }));
  const payload = safeJsonForScript({
    ...base,
    ...dadosMapa,
    view: base.view,
    cliente: base.cliente,
    mapboxToken,
    marcadores,
    grupos,
  });

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <!-- Google Fonts gera CSS dinamico por User-Agent; SRI estatico nao se aplica -->
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&family=Sora:wght@600;700&display=swap" />
  ${LEAFLET_ASSETS}
  <style>
    ${LEAFLET_BASE_CSS}

    /* Customização da camada de tiles para harmonizar com #EFF3E8 e #0E7C66 */
    .leaflet-container {
      background: #EFF3E8;
      font-family: 'Manrope', system-ui, -apple-system, sans-serif;
    }
    .leaflet-tile-pane {
      filter: saturate(0.95) contrast(1.02);
    }

    /* Botões de Zoom no estilo SurfaceCard do Preço Certo */
    .leaflet-bar {
      border: none !important;
      box-shadow: 0 6px 20px rgba(15, 29, 34, 0.12) !important;
      border-radius: 12px !important;
      overflow: hidden;
    }
    .leaflet-bar a {
      background-color: #FFFFFF !important;
      color: #0F1D22 !important;
      border-bottom: 1px solid #DDE5E1 !important;
      width: 36px !important;
      height: 36px !important;
      line-height: 36px !important;
      font-family: 'Sora', sans-serif !important;
      font-weight: 700 !important;
      transition: background-color 0.15s ease;
    }
    .leaflet-bar a:hover {
      background-color: #E2F5EE !important;
      color: #0E7C66 !important;
    }

    /* Pins das lojas na paleta oficial (#0F1D22 ink, #0E7C66 primary, #B6F035 highlight) */
    .pin-wrap {
      position: relative;
      display: flex;
       flex-direction: column;
      align-items: center;
    }
    .pin-price-tag {
      background: #0F1D22;
      color: #B6F035;
      font-family: 'Sora', sans-serif;
      font-size: 11px;
      font-weight: 700;
      padding: 2px 7px;
      border-radius: 999px;
      border: 1.5px solid #B6F035;
      white-space: nowrap;
      margin-bottom: 3px;
      box-shadow: 0 3px 10px rgba(15, 29, 34, 0.25);
      font-variant-numeric: tabular-nums;
    }
    .pin-loja-feed {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      border: 2.5px solid #FFFFFF;
      background: #0F1D22;
      color: #F2FAF6;
      font-family: 'Sora', system-ui, sans-serif;
      font-weight: 700;
      font-size: 16px;
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 4px 12px rgba(15, 29, 34, 0.26);
      transition: transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.2s ease;
    }
    .pin-loja-feed.destaque {
      width: 46px;
      height: 46px;
      font-size: 18px;
      background: #0E7C66;
      color: #F8FFFC;
      border: 2.5px solid #B6F035;
      box-shadow: 0 0 0 4px rgba(182, 240, 53, 0.32), 0 6px 16px rgba(15, 29, 34, 0.32);
    }
    .pin-loja-feed.selecionada {
      width: 52px;
      height: 52px;
      font-size: 20px;
      background: #B6F035;
      color: #132A1C;
      border: 3px solid #0F1D22;
      transform: scale(1.06);
      box-shadow: 0 0 0 6px rgba(14, 124, 102, 0.28), 0 8px 22px rgba(15, 29, 34, 0.38);
    }
    .pin-loja-feed.pin-loja-feed-img {
      background: #FFFFFF;
      padding: 0;
      overflow: hidden;
    }
    .pin-loja-feed.pin-loja-feed-img img {
      display: block;
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: 50%;
    }

    /* Pin do cliente com pulso radar em #0E7C66 */
    @keyframes pulseCliente {
      0% { box-shadow: 0 0 0 0 rgba(14, 124, 102, 0.55); }
      70% { box-shadow: 0 0 0 14px rgba(14, 124, 102, 0); }
      100% { box-shadow: 0 0 0 0 rgba(14, 124, 102, 0); }
    }
    .pin-cliente {
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: #0E7C66;
      border: 3px solid #FFFFFF;
      animation: pulseCliente 2s infinite;
    }

    /* Banner Flutuante da Rota Ativa (Identidade #0F1D22 + #B6F035) */
    .route-pill-banner {
      position: absolute;
      bottom: 18px;
      left: 14px;
      z-index: 900;
      display: none;
      align-items: center;
      gap: 10px;
      background: #0F1D22;
      color: #F2FAF6;
      border: 1px solid #243A42;
      border-radius: 14px;
      padding: 8px 12px;
      box-shadow: 0 8px 24px rgba(15, 29, 34, 0.25);
      max-width: calc(100% - 80px);
    }
    .route-pill-banner.ativo {
      display: inline-flex;
    }
    .route-pill-badge {
      background: #B6F035;
      color: #132A1C;
      font-family: 'Sora', sans-serif;
      font-size: 11px;
      font-weight: 800;
      padding: 3px 8px;
      border-radius: 8px;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .route-pill-text {
      font-size: 12px;
      font-weight: 600;
      color: #C9D8DB;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .route-pill-close {
      background: #1A2D33;
      color: #C9D8DB;
      border: none;
      width: 24px;
      height: 24px;
      border-radius: 7px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }
    .route-pill-close:hover {
      background: #DC3B32;
      color: #FFFFFF;
    }

    /* Popup Card com identidade Preço Certo */
    .leaflet-popup-content-wrapper {
      border-radius: 16px;
      border: 1px solid #DDE5E1;
      box-shadow: 0 10px 28px rgba(15, 29, 34, 0.18);
      padding: 0;
      background: #FFFFFF;
    }
    .leaflet-popup-tip {
      background: #FFFFFF;
    }
    .leaflet-popup-content {
      margin: 0;
      font-family: 'Manrope', system-ui, sans-serif;
      font-size: 14px;
      line-height: 1.4;
      min-width: 230px;
      max-width: 270px;
    }
    .map-card { padding: 13px 15px 15px; }
    .map-card-eyebrow {
      font-size: 10px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 1px;
      color: #0E7C66;
      margin-bottom: 2px;
    }
    .map-card-title {
      font-family: 'Sora', system-ui, sans-serif;
      font-weight: 700;
      font-size: 15px;
      color: #0F1D22;
    }
    .map-card-produto { margin-top: 6px; font-size: 13px; font-weight: 600; color: #132A31; }
    .map-card-preco {
      margin-top: 2px;
      color: #0E7C66;
      font-family: 'Sora', system-ui, sans-serif;
      font-weight: 700;
      font-size: 17px;
      font-variant-numeric: tabular-nums;
    }
    .map-card-meta { color: #5B6E74; font-size: 12px; margin-top: 4px; font-weight: 500; }
    .map-card-empty { margin-top: 8px; font-size: 13px; color: #5B6E74; line-height: 1.35; }
    .map-card-img {
      display: block;
      width: 100%;
      height: 88px;
      object-fit: cover;
      border-radius: 10px;
      margin-top: 8px;
      background: #EEF3F0;
    }
    .popup-actions {
      display: flex;
      gap: 6px;
      margin-top: 10px;
    }
    .popup-btn {
      flex: 1;
      padding: 8px 10px;
      background: #0E7C66;
      color: #F8FFFC;
      font-family: 'Manrope', sans-serif;
      font-weight: 700;
      font-size: 12px;
      border: none;
      border-radius: 10px;
      cursor: pointer;
      text-align: center;
    }
    .popup-btn-route {
      background: #0F1D22;
      color: #B6F035;
    }
    .popup-btn:focus-visible,
    .predio-item:focus-visible {
      outline: 2px solid #0E7C66;
      outline-offset: 2px;
    }

    .pin-predio-wrap {
      width: 56px;
      height: 52px;
      display: flex;
      align-items: flex-end;
      justify-content: center;
    }
    .pin-predio {
      position: relative;
      width: 44px;
      height: 44px;
      border-radius: 14px;
      background: #0F1D22;
      color: #F2FAF6;
      border: 2.5px solid #FFFFFF;
      box-shadow: 0 4px 12px rgba(15, 29, 34, 0.26);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .pin-predio-selo {
      position: absolute;
      top: -7px;
      right: -8px;
      min-width: 18px;
      height: 18px;
      padding: 0 4px;
      border-radius: 999px;
      background: #B6F035;
      color: #132A1C;
      border: 1.5px solid #0F1D22;
      font-family: 'Sora', sans-serif;
      font-size: 11px;
      font-weight: 800;
      line-height: 15px;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .predio-lista {
      list-style: none;
      margin: 10px 0 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
      max-height: min(240px, 46vh);
      overflow: auto;
      overscroll-behavior: contain;
    }
    .predio-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
      min-height: 44px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid #DDE5E1;
      background: #F7FBF8;
      color: #0F1D22;
      font-family: 'Manrope', sans-serif;
      font-weight: 700;
      font-size: 14px;
      line-height: 1.2;
      text-align: left;
      text-decoration: none;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }
    .predio-item:hover { background: #E2F5EE; }
    .predio-item-nome {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .predio-item-acao {
      flex-shrink: 0;
      color: #0E7C66;
      font-size: 12px;
      font-weight: 800;
    }
    html.tema-escuro { color-scheme: dark; }
    html.tema-escuro .leaflet-popup-content-wrapper,
    html.tema-escuro .leaflet-popup-tip {
      background: #16272D;
      border-color: #263C45;
    }
    html.tema-escuro .map-card-title { color: #F2FAF6; }
    html.tema-escuro .map-card-meta,
    html.tema-escuro .map-card-empty { color: #8FA4AA; }
    html.tema-escuro .predio-item {
      background: #1C3038;
      border-color: #263C45;
      color: #F2FAF6;
    }
    html.tema-escuro .predio-item:hover { background: #15342E; }
    html.tema-escuro .predio-item-acao { color: #5EEAD4; }
    html.tema-escuro .predio-item:focus-visible { outline-color: #5EEAD4; }
    @media (prefers-reduced-motion: reduce) {
      .pin-predio, .predio-item { transition: none; }
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <div id="routeBanner" class="route-pill-banner">
    <span id="routeBadge" class="route-pill-badge">Rota</span>
    <span id="routeText" class="route-pill-text">Calculando trajeto...</span>
    <button id="routeCloseBtn" type="button" class="route-pill-close" title="Limpar rota">✕</button>
  </div>
  <script>
    const DATA = ${payload};
    const SAQUAREMA_FALLBACK = [-22.92, -42.51];
    try {
      if (localStorage.getItem('@theme') === 'dark') {
        document.documentElement.classList.add('tema-escuro');
      }
    } catch (e) { /* storage indisponível */ }

    function esc(text) {
      return String(text == null ? '' : text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    // Barras invertidas dobradas para preservar a regex literal no HTML gerado e bloquear esquemas/atributos inseguros.
    function safeImgUrl(url) {
      if (typeof url !== 'string') return null;
      var trimmed = url.trim();
      if (!/^https?:\\/\\//i.test(trimmed) || /[\\s"'<>\\\\]/.test(trimmed)) return null;
      return trimmed;
    }

    function postToApp(data) {
      var json = JSON.stringify(data);
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(json);
      } else if (window.parent && window.parent !== window) {
        window.parent.postMessage(json, '*');
      }
    }

    const map = L.map('map', {
      zoomControl: false,
      dragging: true,
      touchZoom: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      boxZoom: true,
      keyboard: true,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    var mapboxToken = DATA.mapboxToken;
    var mainTiles;
    if (mapboxToken) {
      mainTiles = L.tileLayer('https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/512/{z}/{x}/{y}@2x?access_token=' + encodeURIComponent(mapboxToken), {
        maxZoom: 19,
        tileSize: 512,
        zoomOffset: -1,
        attribution: '&copy; Mapbox &copy; OpenStreetMap'
      }).addTo(map);
    } else {
      mainTiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        referrerPolicy: 'origin',
        attribution: '&copy; OpenStreetMap'
      }).addTo(map);
    }

    var fallbackAdded = false;
    mainTiles.on('tileerror', function() {
      if (!fallbackAdded) {
        fallbackAdded = true;
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          referrerPolicy: 'origin',
          attribution: '&copy; OpenStreetMap'
        }).addTo(map);
      }
    });

    var destaques = { lojaIds: null, produtosPorLoja: {}, imagemPinPorLoja: {}, buscaAtiva: false };
    var markers = {};
    var lojaSelecionadaId = null;
    var routeLayerGroup = L.layerGroup().addTo(map);
    var routeReqCounter = 0;

    function obterOrigemRota() {
      if (DATA.cliente && DATA.cliente.lat != null && DATA.cliente.lng != null) {
        return { lat: Number(DATA.cliente.lat), lng: Number(DATA.cliente.lng), real: true };
      }
      return { lat: SAQUAREMA_FALLBACK[0], lng: SAQUAREMA_FALLBACK[1], real: false };
    }

    function haversineKm(lat1, lng1, lat2, lng2) {
      var R = 6371;
      var dLat = (lat2 - lat1) * Math.PI / 180;
      var dLng = (lng2 - lng1) * Math.PI / 180;
      var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLng / 2) * Math.sin(dLng / 2);
      return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    }

    function formatarDistancia(m) {
      var c = DATA.cliente;
      if (!c || c.lat == null || c.lng == null) return '';
      var km = haversineKm(c.lat, c.lng, m.lat, m.lng);
      if (!isFinite(km)) return '';
      if (km < 1) return Math.round(km * 1000) + ' m';
      return km.toFixed(1).replace('.', ',') + ' km';
    }

    function primeiroPrecoLoja(lojaId) {
      var prods = (destaques.produtosPorLoja && destaques.produtosPorLoja[lojaId]) || [];
      return prods[0] ? prods[0].preco : null;
    }

    function pinHtml(m, comDestaque, imagemUrl, isSelecionada) {
      var classe = 'pin-loja-feed' +
        (comDestaque ? ' destaque' : '') +
        (isSelecionada ? ' selecionada' : '');
      var precoTag = '';
      var preco = primeiroPrecoLoja(m.id);
      if ((comDestaque || isSelecionada) && preco) {
        precoTag = '<div class="pin-price-tag">' + esc(preco) + '</div>';
      }
      var circleHtml = '';
      var src = safeImgUrl(imagemUrl);
      if (src) {
        circleHtml = '<div class="' + classe + ' pin-loja-feed-img"><img src="' + esc(src) + '" alt="" width="44" height="44" /></div>';
      } else {
        circleHtml = '<div class="' + classe + '">' + esc(m.inicial) + '</div>';
      }
      return '<div class="pin-wrap">' + precoTag + circleHtml + '</div>';
    }

    function criarIcon(m, comDestaque, imagemUrl, isSelecionada) {
      var size = isSelecionada ? 52 : comDestaque ? 46 : 40;
      var hasTag = Boolean((comDestaque || isSelecionada) && primeiroPrecoLoja(m.id));
      var totalH = hasTag ? size + 22 : size;
      return L.divIcon({
        html: pinHtml(m, comDestaque, imagemUrl, isSelecionada),
        className: '',
        iconSize: [Math.max(size, 76), totalH],
        iconAnchor: [Math.max(size, 76) / 2, totalH],
        popupAnchor: [0, -totalH]
      });
    }

    function imagemPinParaLoja(lojaId, comDestaque) {
      if (!comDestaque || !destaques.imagemPinPorLoja) return null;
      return destaques.imagemPinPorLoja[lojaId] || null;
    }

    function atualizarIconesMarcadores() {
      var ids = destaques.lojaIds === null ? null : {};
      if (ids !== null) {
        destaques.lojaIds.forEach(function(id) { ids[String(id)] = true; });
      }
      var prediosVistos = [];
      Object.keys(markers).forEach(function(id) {
        var entry = markers[id];
        if (entry.predio) {
          if (prediosVistos.indexOf(entry.marker) !== -1) return;
          prediosVistos.push(entry.marker);
          var sel = (entry.ids || []).some(function(lojaId) {
            return lojaSelecionadaId != null && String(lojaId) === String(lojaSelecionadaId);
          });
          entry.marker.setZIndexOffset(sel ? 1000 : 0);
          return;
        }
        var deveDestacar = ids !== null && ids[String(id)] === true;
        var isSel = lojaSelecionadaId != null && String(id) === String(lojaSelecionadaId);
        var imagemUrl = imagemPinParaLoja(id, deveDestacar);
        entry.marker.setIcon(criarIcon(entry.dados, deveDestacar, imagemUrl, isSel));
        entry.marker.setZIndexOffset(isSel ? 1000 : deveDestacar ? 500 : 0);
        entry.destaque = deveDestacar;
      });
    }

    function desenharPolilinhaIdentidade(coordsLatLng, isFallback) {
      routeLayerGroup.clearLayers();
      // Camada 1: Casing externo #0F1D22 (ink)
      L.polyline(coordsLatLng, {
        color: '#0F1D22',
        weight: 9,
        opacity: 0.26,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(routeLayerGroup);

      // Camada 2: Linha principal #0E7C66 (primary)
      L.polyline(coordsLatLng, {
        color: '#0E7C66',
        weight: 5,
        opacity: 0.96,
        dashArray: isFallback ? '10, 10' : null,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(routeLayerGroup);

      // Camada 3: Trilha interna #B6F035 (highlight)
      L.polyline(coordsLatLng, {
        color: '#B6F035',
        weight: 2,
        opacity: 0.9,
        dashArray: '6, 12',
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(routeLayerGroup);
    }

    function atualizarBannerRota(visivel, badgeTexto, descricaoTexto) {
      var banner = document.getElementById('routeBanner');
      var badge = document.getElementById('routeBadge');
      var text = document.getElementById('routeText');
      if (!banner) return;
      if (!visivel) {
        banner.classList.remove('ativo');
        return;
      }
      badge.textContent = badgeTexto || 'Rota';
      text.textContent = descricaoTexto || '';
      banner.classList.add('ativo');
    }

    function limparRota() {
      routeReqCounter++;
      lojaSelecionadaId = null;
      routeLayerGroup.clearLayers();
      atualizarBannerRota(false);
      atualizarIconesMarcadores();
    }

    document.getElementById('routeCloseBtn').onclick = function(e) {
      e.stopPropagation();
      limparRota();
    };

    function aplicarRotaParaLoja(lojaId, opcoes) {
      var opts = opcoes || {};
      if (!lojaId || !markers[lojaId]) {
        if (opts.limparSeVazio) limparRota();
        return;
      }

      lojaSelecionadaId = String(lojaId);
      atualizarIconesMarcadores();

      var destino = markers[lojaId].dados;
      var origem = obterOrigemRota();
      var reqId = ++routeReqCounter;

      var linhaReta = [
        [origem.lat, origem.lng],
        [destino.lat, destino.lng]
      ];
      desenharPolilinhaIdentidade(linhaReta, true);

      var distRetaKm = haversineKm(origem.lat, origem.lng, destino.lat, destino.lng);
      var modoWalking = distRetaKm <= 1.8;
      var minEstimado = Math.max(1, Math.round(modoWalking ? (distRetaKm / 4.8) * 60 : (distRetaKm / 30) * 60));
      var distLabel = distRetaKm < 1
        ? Math.round(distRetaKm * 1000) + ' m'
        : distRetaKm.toFixed(1).replace('.', ',') + ' km';

      atualizarBannerRota(
        true,
        (modoWalking ? '🚶 ' : '🚗 ') + minEstimado + ' min · ' + distLabel,
        'Rota até ' + destino.nome
      );

      if (opts.ajustarBounds !== false) {
        map.fitBounds(L.latLngBounds(linhaReta), {
          paddingTopLeft: [48, 68],
          paddingBottomRight: [48, 120],
          maxZoom: 16
        });
      }

      var osrmProfile = modoWalking ? 'foot' : 'driving';
      var mapboxProfile = modoWalking ? 'walking' : 'driving';
      var routePromise;

      if (DATA.mapboxToken) {
        var mapboxUrl =
          'https://api.mapbox.com/directions/v5/mapbox/' +
          mapboxProfile +
          '/' +
          origem.lng + ',' + origem.lat + ';' +
          destino.lng + ',' + destino.lat +
          '?geometries=geojson&overview=full&access_token=' +
          encodeURIComponent(DATA.mapboxToken);

        routePromise = fetch(mapboxUrl)
          .then(function(res) {
            if (!res.ok) throw new Error('Mapbox HTTP ' + res.status);
            return res.json();
          })
          .then(function(json) {
            if (!json || !json.routes || !json.routes.length) throw new Error('Sem rotas Mapbox');
            return { json: json, provider: 'mapbox' };
          })
          .catch(function() {
            var osrmUrl =
              'https://router.project-osrm.org/route/v1/' +
              osrmProfile +
              '/' +
              origem.lng + ',' + origem.lat + ';' +
              destino.lng + ',' + destino.lat +
              '?overview=full&geometries=geojson';
            return fetch(osrmUrl)
              .then(function(res) { return res.json(); })
              .then(function(json) { return { json: json, provider: 'osrm' }; });
          });
      } else {
        var osrmUrl =
          'https://router.project-osrm.org/route/v1/' +
          osrmProfile +
          '/' +
          origem.lng + ',' + origem.lat + ';' +
          destino.lng + ',' + destino.lat +
          '?overview=full&geometries=geojson';
        routePromise = fetch(osrmUrl)
          .then(function(res) { return res.json(); })
          .then(function(json) { return { json: json, provider: 'osrm' }; });
      }

      routePromise
        .then(function(result) {
          if (reqId !== routeReqCounter) return;
          var json = result && result.json;
          if (!json || !json.routes || !json.routes[0] || !json.routes[0].geometry) return;
          var route = json.routes[0];
          var coords = route.geometry.coordinates.map(function(c) {
            return [c[1], c[0]];
          });
          if (coords.length > 1) {
            desenharPolilinhaIdentidade(coords, false);
            var kmReal = route.distance / 1000;
            var dTexto = kmReal < 1
              ? Math.round(route.distance) + ' m'
              : kmReal.toFixed(1).replace('.', ',') + ' km';
            var minReal = Math.max(1, Math.round(modoWalking ? (kmReal / 4.8) * 60 : route.duration / 60));
            atualizarBannerRota(
              true,
              (modoWalking ? '🚶 ' : '🚗 ') + minReal + ' min · ' + dTexto,
              'Rota até ' + destino.nome
            );
            postToApp({
              type: 'routeCalculated',
              lojaId: String(destino.id),
              distanceKm: kmReal,
              durationMin: minReal,
              provider: result.provider || 'mapbox'
            });
          }
        })
        .catch(function() {
          /* Mantém polilinha tracejada de fallback já desenhada */
        });
    }

    function popupHtml(m) {
      var produtos = (destaques.produtosPorLoja && destaques.produtosPorLoja[m.id]) || [];
      var produto = produtos[0];
      var dist = formatarDistancia(m);
      var parts = [
        '<div class="map-card">',
        '<div class="map-card-eyebrow">Saquarema · RJ</div>',
        '<div class="map-card-title">' + esc(m.nome) + '</div>'
      ];

      if (produto) {
        var prodImg = safeImgUrl(produto.imagemUrl);
        if (prodImg) {
          parts.push('<img class="map-card-img" src="' + esc(prodImg) + '" alt="" width="230" height="88" />');
        }
        parts.push('<div class="map-card-produto">' + esc(produto.nome) + '</div>');
        parts.push('<div class="map-card-preco">' + esc(produto.preco) + '</div>');
        if (dist) parts.push('<div class="map-card-meta">📍 ' + esc(dist) + ' de você</div>');
        parts.push(
          '<div class="popup-actions">' +
            '<button type="button" class="popup-btn popup-btn-route" data-action="route" data-loja-id="' + esc(String(m.id)) + '">Traçar rota</button>' +
            '<button type="button" class="popup-btn" data-action="product" data-id="' + esc(produto.id) + '">Ver oferta</button>' +
          '</div>'
        );
      } else if (destaques.buscaAtiva) {
        parts.push('<div class="map-card-empty">Esta loja não possui resultado para sua busca atual.</div>');
        if (dist) parts.push('<div class="map-card-meta">📍 ' + esc(dist) + '</div>');
        parts.push(
          '<div class="popup-actions">' +
            '<button type="button" class="popup-btn popup-btn-route" data-action="route" data-loja-id="' + esc(String(m.id)) + '">Traçar rota</button>' +
            '<button type="button" class="popup-btn" data-action="store" data-id="' + esc(String(m.id)) + '">Catálogo</button>' +
          '</div>'
        );
      } else {
        if (m.endereco) parts.push('<div class="map-card-meta">' + esc(m.endereco) + '</div>');
        if (dist) parts.push('<div class="map-card-meta">📍 ' + esc(dist) + '</div>');
        parts.push(
          '<div class="popup-actions">' +
            '<button type="button" class="popup-btn popup-btn-route" data-action="route" data-loja-id="' + esc(String(m.id)) + '">Traçar rota</button>' +
            '<button type="button" class="popup-btn" data-action="store" data-id="' + esc(String(m.id)) + '">Ver loja</button>' +
          '</div>'
        );
      }

      parts.push('</div>');
      return parts.join('');
    }

    function ligarBotoesPopup() {
      var botoes = document.querySelectorAll('.popup-btn, .predio-item');
      botoes.forEach(function(btn) {
        btn.onclick = function(e) {
          e.preventDefault();
          e.stopPropagation();
          var action = btn.getAttribute('data-action');
          var id = btn.getAttribute('data-id');
          var lojaId = btn.getAttribute('data-loja-id');
          if (action === 'route' && lojaId) {
            aplicarRotaParaLoja(lojaId, { ajustarBounds: true });
            postToApp({ type: 'storeSelected', lojaId: lojaId });
          } else if (action === 'store') {
            postToApp({ type: 'store', lojaId: id });
          } else if (id) {
            postToApp({ type: 'product', productId: id });
          }
        };
      });
    }

    function popupPredioHtml(lojas) {
      var titulo = lojas.length + ' lojas neste endereço';
      var itens = lojas.map(function(m) {
        return '<li><a class="predio-item" href="#catalogo" data-action="store" data-id="' +
          esc(String(m.id)) + '"><span class="predio-item-nome">' + m.nome +
          '</span><span class="predio-item-acao">Ver catálogo</span></a></li>';
      }).join('');
      return '<div class="map-card" role="dialog" aria-label="' + esc(titulo) + '">' +
        '<div class="map-card-title">' + esc(titulo) + '</div>' +
        '<ul class="predio-lista">' + itens + '</ul></div>';
    }

    function criarIconPredio(contagem) {
      var html = '<div class="pin-predio-wrap"><div class="pin-predio">' +
        '<svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
        '<path fill="currentColor" d="M4 21V9.2L12 4l8 5.2V21h-6.2v-5.2H10.2V21H4zm2.2-2h1.6v-3.2h8.4V19H18V10.1L12 6.2 6.2 10.1V19zM9 10.4h2.3V13H9v-2.6zm3.7 0H15V13h-2.3v-2.6z"/>' +
        '</svg><span class="pin-predio-selo" aria-hidden="true">' + contagem + '</span></div></div>';
      return L.divIcon({
        html: html,
        className: '',
        iconSize: [56, 52],
        iconAnchor: [28, 52],
        popupAnchor: [0, -48]
      });
    }

    function deslocarPopupDoClima() {
      var popupEl = document.querySelector('.leaflet-popup');
      var card;
      var frame;
      try {
        card = window.parent.document.querySelector('[data-testid="weather-card"]');
        frame = window.frameElement;
      } catch (e) {
        return;
      }
      if (!popupEl || !card || !frame) return;
      var caixa = popupEl.querySelector('.leaflet-popup-content-wrapper') || popupEl;
      var rect = caixa.getBoundingClientRect();
      var clima = card.getBoundingClientRect();
      var mapa = frame.getBoundingClientRect();
      var topo = mapa.top + rect.top;
      var cruza = mapa.left + rect.left < clima.right &&
        mapa.left + rect.right > clima.left &&
        topo < clima.bottom;
      if (!cruza) return;
      var dy = Math.ceil(clima.bottom - topo) + 8;
      if (map._mapPane) {
        map._mapPane.classList.remove('leaflet-pan-anim');
        map._mapPane.style.transition = 'none';
      }
      if (map.stop) map.stop();
      map.panBy([0, -dy], { animate: false });
    }

    function rotularPin(marker, rotulo) {
      function aplicar() {
        var el = marker.getElement();
        if (!el) return;
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', rotulo);
        el.tabIndex = 0;
        if (el.dataset.rotuloPronto === '1') return;
        el.dataset.rotuloPronto = '1';
        el.addEventListener('keydown', function(e) {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          marker.openPopup();
        });
      }
      marker.on('add', aplicar);
      aplicar();
    }

    function colocarMarcador(marker) {
      if (usarCluster) clusterGroup.addLayer(marker);
      else marker.addTo(map);
    }

    var porId = {};
    DATA.marcadores.forEach(function(m) { porId[String(m.id)] = m; });
    var grupos = (DATA.grupos && DATA.grupos.length)
      ? DATA.grupos
      : DATA.marcadores.map(function(m) {
          return { lat: m.lat, lng: m.lng, ids: [m.id] };
        });
    var usarCluster = grupos.length > 100;
    var clusterGroup = usarCluster ? L.markerClusterGroup({ maxClusterRadius: 50 }) : null;

    grupos.forEach(function(g) {
      var lojas = (g.ids || []).map(function(id) { return porId[String(id)]; }).filter(Boolean);
      if (lojas.length >= 2) {
        var rotulo = lojas.length + ' lojas neste endereço';
        var marker = L.marker([g.lat, g.lng], { icon: criarIconPredio(lojas.length) });
        marker.bindPopup(function() { return popupPredioHtml(lojas); }, {
          maxWidth: 280,
          autoPan: false
        });
        marker.on('popupopen', function() {
          ligarBotoesPopup();
          deslocarPopupDoClima();
        });
        rotularPin(marker, rotulo);
        colocarMarcador(marker);
        lojas.forEach(function(m) {
          markers[m.id] = {
            marker: marker,
            dados: m,
            visivel: true,
            destaque: false,
            predio: true,
            ids: lojas.map(function(l) { return l.id; })
          };
        });
        return;
      }
      if (!lojas.length) return;
      var m = lojas[0];
      var markerLoja = L.marker([m.lat, m.lng], { icon: criarIcon(m, false, null, false) })
        .bindPopup(function() { return popupHtml(m); });
      markerLoja.on('click', function() {
        aplicarRotaParaLoja(m.id, { ajustarBounds: false });
        postToApp({ type: 'storeSelected', lojaId: String(m.id) });
      });
      markerLoja.on('popupopen', ligarBotoesPopup);
      colocarMarcador(markerLoja);
      markers[m.id] = { marker: markerLoja, dados: m, visivel: true, destaque: false };
    });

    if (usarCluster) {
      map.addLayer(clusterGroup);
    }

    function aplicarDestaques(payload) {
      destaques = {
        lojaIds: payload && payload.lojaIds ? payload.lojaIds : null,
        produtosPorLoja: (payload && payload.produtosPorLoja) || {},
        imagemPinPorLoja: (payload && payload.imagemPinPorLoja) || {},
        buscaAtiva: Boolean(payload && payload.buscaAtiva)
      };

      atualizarIconesMarcadores();

      var popupsVistos = [];
      Object.keys(markers).forEach(function(id) {
        var entry = markers[id];
        if (entry.predio || popupsVistos.indexOf(entry.marker) !== -1) return;
        popupsVistos.push(entry.marker);
        if (entry.marker.isPopupOpen()) {
          entry.marker.setPopupContent(popupHtml(entry.dados));
          ligarBotoesPopup();
        }
      });
    }

    var clienteMarker = null;
    function aplicarCliente(c) {
      if (!c || c.lat == null || c.lng == null) return;
      DATA.cliente = c;
      if (clienteMarker) {
        clienteMarker.setLatLng([c.lat, c.lng]);
      } else {
        var clienteIcon = L.divIcon({
          html: '<div class="pin-cliente"></div>',
          className: '',
          iconSize: [18, 18],
          iconAnchor: [9, 9]
        });
        clienteMarker = L.marker([c.lat, c.lng], { icon: clienteIcon })
          .addTo(map)
          .bindPopup('Sua localização atual');
      }
      if (lojaSelecionadaId) {
        aplicarRotaParaLoja(lojaSelecionadaId, { ajustarBounds: false });
      }
    }

    function tratarSelecionarLoja(payload) {
      if (!payload || !payload.lojaId) {
        limparRota();
        return;
      }
      if (payload.trazarRota !== false) {
        aplicarRotaParaLoja(String(payload.lojaId), {
          ajustarBounds: payload.ajustarBounds !== false
        });
      } else {
        lojaSelecionadaId = String(payload.lojaId);
        atualizarIconesMarcadores();
      }
    }

    window.__onAppMessage = function(json) {
      try {
        var data = typeof json === 'string' ? JSON.parse(json) : json;
        if (!data) return;
        if (data.type === 'destaques') aplicarDestaques(data.payload);
        if (data.type === 'cliente') aplicarCliente(data.payload);
        if (data.type === 'selecionarLoja') tratarSelecionarLoja(data.payload);
        if (data.type === 'limparRota') limparRota();
      } catch (e) { /* ignore */ }
    };

    window.addEventListener('message', function(event) {
      if (window.parent && window.parent !== window && event.source !== window.parent) return;
      window.__onAppMessage(event.data);
    });

    if (DATA.cliente) {
      aplicarCliente(DATA.cliente);
    }

    if (DATA.view.bounds) {
      map.fitBounds(DATA.view.bounds, { padding: [48, 48], maxZoom: 16 });
    } else {
      map.setView(DATA.view.center, DATA.view.zoom);
    }

    postToApp({ type: 'ready' });
  </script>
</body>
</html>`;
}

/** Sanitiza strings exibidas no HTML do mapa (camada RN antes do JSON). */
export function sanitizarMarcadoresParaHtml(marcadores) {
  return marcadores.map((m) => ({
    ...m,
    nome: escapeHtml(m.nome),
    preco: escapeHtml(m.preco),
    loja: escapeHtml(m.loja),
    endereco: escapeHtml(m.endereco),
    imagemUrl: sanitizeHttpImageUrl(m.imagemUrl),
    inicial: escapeHtml(m.inicial),
  }));
}

const LEAFLET_ASSETS = `
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H" crossorigin="" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.css" integrity="sha384-pmjIAcz2bAn0xukfxADbZIb3t8oRT9Sv0rvO+BR5Csr6Dhqq+nZs59P0pPKQJkEV" crossorigin="" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet.markercluster@1.5.3/dist/MarkerCluster.Default.css" integrity="sha384-wgw+aLYNQ7dlhK47ZPK7FRACiq7ROZwgFNg0m04avm4CaXS+Z9Y7nMu8yNjBKYC+" crossorigin="" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH" crossorigin=""></script>
  <script src="https://unpkg.com/leaflet.markercluster@1.5.3/dist/leaflet.markercluster.js" integrity="sha384-eXVCORTRlv4FUUgS/xmOyr66XBVraen8ATNLMESp92FKXLAMiKkerixTiBvXriZr" crossorigin=""></script>
`;

const LEAFLET_BASE_CSS = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  html, body, #map {
    width: 100%;
    height: 100%;
    overflow: hidden;
    touch-action: pan-x pan-y pinch-zoom;
  }
`;

/**
 * Mapa Leaflet para escolher a localização da loja (pin arrastável + toque).
 */
export function buildLeafletPickerMapHtml({ latitude, longitude, titulo, mapboxToken }) {
  const hasPin = latitude != null && longitude != null;
  const data = {
    marker: hasPin
      ? { lat: Number(latitude), lng: Number(longitude) }
      : null,
    view: {
      center: hasPin
        ? [Number(latitude), Number(longitude)]
        : SAQUAREMA_CENTER,
      zoom: hasPin ? 16 : SAQUAREMA_ZOOM,
    },
    titulo: escapeHtml(titulo || 'Local da loja'),
    mapboxToken: mapboxToken || MAPBOX_PUBLIC_TOKEN,
  };
  const payload = safeJsonForScript(data);

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  ${LEAFLET_ASSETS}
  <style>
    ${LEAFLET_BASE_CSS}
    .leaflet-container { background: #EFF3E8; }
    .pin-loja {
      width: 38px;
      height: 38px;
      border-radius: 50% 50% 50% 0;
      transform: rotate(-45deg);
      background: #0E7C66;
      border: 2.5px solid #B6F035;
      box-shadow: 0 4px 12px rgba(15, 29, 34, 0.32);
    }
    .leaflet-popup-content { margin: 8px 10px; font-family: system-ui, sans-serif; font-size: 13px; font-weight: 600; color: #0F1D22; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    const DATA = ${payload};

    function postToApp(data) {
      var json = JSON.stringify(data);
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(json);
      } else if (window.parent && window.parent !== window) {
        window.parent.postMessage(json, '*');
      }
    }

    const map = L.map('map', {
      zoomControl: false,
      dragging: true,
      touchZoom: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      boxZoom: true,
      keyboard: true,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map);

    var mapboxToken = DATA.mapboxToken;
    var pickerTiles;
    if (mapboxToken) {
      pickerTiles = L.tileLayer('https://api.mapbox.com/styles/v1/mapbox/streets-v12/tiles/512/{z}/{x}/{y}@2x?access_token=' + encodeURIComponent(mapboxToken), {
        maxZoom: 19,
        tileSize: 512,
        zoomOffset: -1,
        attribution: '&copy; Mapbox &copy; OpenStreetMap'
      }).addTo(map);
    } else {
      pickerTiles = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        referrerPolicy: 'origin',
        attribution: '&copy; OpenStreetMap'
      }).addTo(map);
    }

    var fallbackAdded = false;
    pickerTiles.on('tileerror', function() {
      if (!fallbackAdded) {
        fallbackAdded = true;
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          referrerPolicy: 'origin',
          attribution: '&copy; OpenStreetMap'
        }).addTo(map);
      }
    });

    map.setView(DATA.view.center, DATA.view.zoom);

    let marker = null;

    function enviarCoords(lat, lng) {
      postToApp({ type: 'coords', latitude: lat, longitude: lng });
    }

    function colocarMarcador(lat, lng, centralizar) {
      if (marker) {
        marker.setLatLng([lat, lng]);
      } else {
        const icon = L.divIcon({
          html: '<div class="pin-loja"></div>',
          className: '',
          iconSize: [38, 38],
          iconAnchor: [19, 38],
          popupAnchor: [0, -38]
        });
        marker = L.marker([lat, lng], { icon: icon, draggable: true }).addTo(map);
        marker.bindPopup(DATA.titulo);
        marker.on('dragend', function() {
          var p = marker.getLatLng();
          enviarCoords(p.lat, p.lng);
        });
      }
      if (centralizar) {
        map.setView([lat, lng], Math.max(map.getZoom(), 16));
      }
      enviarCoords(lat, lng);
    }

    map.on('click', function(e) {
      colocarMarcador(e.latlng.lat, e.latlng.lng, false);
    });

    if (DATA.marker) {
      colocarMarcador(DATA.marker.lat, DATA.marker.lng, false);
    }
  </script>
</body>
</html>`;
}

import { useEffect, useMemo, useState } from 'react';
import { View, Text, Image, Pressable, StyleSheet } from 'react-native';
import MapView, { Marker, Polyline, UrlTile, PROVIDER_DEFAULT } from 'react-native-maps';
import { obterLocalizacaoAtual } from '../services/locationService';
import { normalizarLojaParaMapa } from '../utils/leafletMapHtml';
import { COORDENADAS_SAQUAREMA, SAQUAREMA_CENTER, SAQUAREMA_ZOOM } from '../utils/mapaUtils';
import { coordenadaValida } from '../utils/geo';
import { colors, radii, shadows, styles as appStyles } from '../theme';

/**
 * Mapa do feed com lojas (Android/iOS) usando react-native-maps.
 * A versão web continua em LojasMapView.web.js (Leaflet).
 * Enquanto o usuário busca, pins com resultado ganham destaque.
 */
export const REGIAO_INICIAL = {
  latitude: COORDENADAS_SAQUAREMA.latitude,
  longitude: COORDENADAS_SAQUAREMA.longitude,
  zoom: SAQUAREMA_ZOOM,
  latitudeDelta: 0.08,
  longitudeDelta: 0.08,
};

function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const toRad = (v) => (v * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function formatarDistancia(cliente, loja) {
  if (!cliente) return '';
  const km = haversineKm(
    Number(cliente.latitude),
    Number(cliente.longitude),
    loja.lat,
    loja.lng
  );
  if (!Number.isFinite(km)) return '';
  if (km < 1) return `${Math.round(km * 1000)} m`;
  return `${km.toFixed(1).replace('.', ',')} km`;
}

function PinLoja({ loja, destaque, imagemUrl }) {
  const size = destaque ? 52 : 40;
  return (
    <View
      style={[
        styles.pin,
        { width: size, height: size, borderRadius: size / 2 },
        destaque && styles.pinDestaque,
        imagemUrl && styles.pinImg,
      ]}
    >
      {imagemUrl ? (
        <Image source={{ uri: imagemUrl }} style={styles.pinImagem} />
      ) : (
        <Text style={[styles.pinTexto, destaque && styles.pinTextoDestaque]}>
          {loja.inicial}
        </Text>
      )}
    </View>
  );
}

export default function LojasMapView({
  lojas,
  localizacaoCliente: localizacaoExterna,
  lojaIdsDestaque = null,
  lojaSelecionadaId: lojaSelecionadaExterna = null,
  rotaAtiva = true,
  produtosPorLoja = {},
  imagemPinPorLoja = {},
  buscaAtiva = false,
  onProductPress,
  onStorePress,
  onStoreSelect,
  edgeToEdge = false,
  hideInternalCard = false,
}) {
  const [localizacaoInterna, setLocalizacaoInterna] = useState(null);
  const [erroGps, setErroGps] = useState(null);
  const [lojaSelecionadaInterna, setLojaSelecionadaId] = useState(null);
  const lojaSelecionadaId = lojaSelecionadaExterna ?? lojaSelecionadaInterna;
  const gpsProprio = localizacaoExterna === undefined;

  useEffect(() => {
    if (!gpsProprio) return undefined;
    let ativo = true;
    (async () => {
      try {
        const coords = await obterLocalizacaoAtual();
        if (ativo) {
          setLocalizacaoInterna(coords);
          setErroGps(null);
        }
      } catch (e) {
        if (ativo) setErroGps(e.message || 'GPS indisponível');
      }
    })();
    return () => {
      ativo = false;
    };
  }, [gpsProprio]);

  const localizacaoBruta = gpsProprio ? localizacaoInterna : localizacaoExterna;
  const localizacaoCliente =
    localizacaoBruta &&
    coordenadaValida(localizacaoBruta.latitude, localizacaoBruta.longitude)
      ? localizacaoBruta
      : null;

  const lojasNoMapa = useMemo(
    () =>
      (lojas || [])
        .map(normalizarLojaParaMapa)
        .filter(
          (l) =>
            Number.isFinite(l.lat) &&
            Number.isFinite(l.lng) &&
            !(l.lat === 0 && l.lng === 0)
        ),
    [lojas]
  );

  const idsDestaque = useMemo(
    () => (lojaIdsDestaque ? new Set(lojaIdsDestaque.map(String)) : null),
    [lojaIdsDestaque]
  );

  const semCoordenadas = (lojas || []).length - lojasNoMapa.length;
  const avisoTexto =
    [
      semCoordenadas > 0 ? `${semCoordenadas} loja(s) sem localização no mapa.` : null,
      erroGps || null,
    ]
      .filter(Boolean)
      .join(' ') || null;

  const lojaSelecionada = lojasNoMapa.find(
    (l) => String(l.id) === String(lojaSelecionadaId)
  );

  function renderCard() {
    if (!lojaSelecionada) return null;
    const produto = (produtosPorLoja?.[lojaSelecionada.id] || [])[0];
    const dist = formatarDistancia(localizacaoCliente, lojaSelecionada);

    return (
      <View style={styles.card}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fechar card da loja"
          style={styles.cardFechar}
          onPress={() => setLojaSelecionadaId(null)}
          hitSlop={10}
        >
          <Text style={styles.cardFecharTexto}>✕</Text>
        </Pressable>
        <Text style={styles.cardTitulo}>{lojaSelecionada.nome}</Text>
        {produto ? (
          <>
            {produto.imagemUrl ? (
              <Image source={{ uri: produto.imagemUrl }} style={styles.cardImg} />
            ) : null}
            <Text style={styles.cardProduto}>{produto.nome}</Text>
            <Text style={styles.cardPreco}>{produto.preco}</Text>
          </>
        ) : buscaAtiva ? (
          <Text style={styles.cardVazio}>Esta loja não possui resultado para sua busca.</Text>
        ) : lojaSelecionada.endereco ? (
          <Text style={styles.cardMeta}>{lojaSelecionada.endereco}</Text>
        ) : null}
        {dist ? <Text style={styles.cardMeta}>{dist}</Text> : null}
        <Pressable
          style={styles.cardBotao}
          onPress={() =>
            produto
              ? onProductPress?.(String(produto.id))
              : onStorePress?.(String(lojaSelecionada.id))
          }
        >
          <Text style={styles.cardBotaoTexto}>{produto ? 'Ver produto' : 'Ver produtos'}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.container, edgeToEdge && styles.containerEdgeToEdge]}>
      {!edgeToEdge && semCoordenadas > 0 ? (
        <Text style={appStyles.hint}>{semCoordenadas} loja(s) sem localização no mapa.</Text>
      ) : null}
      {!edgeToEdge && erroGps ? <Text style={appStyles.hint}>{erroGps}</Text> : null}
      <View style={[styles.map, edgeToEdge && styles.mapEdgeToEdge]}>
        <MapView
          style={StyleSheet.absoluteFill}
          provider={PROVIDER_DEFAULT}
          mapType="none"
          initialRegion={REGIAO_INICIAL}
          scrollEnabled
          zoomEnabled
          pitchEnabled
          rotateEnabled
          showsUserLocation={Boolean(localizacaoCliente)}
          showsMyLocationButton={false}
          toolbarEnabled={false}
          onPress={() => setLojaSelecionadaId(null)}
        >
          <UrlTile
            urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            maximumZ={19}
            flipY={false}
            tileSize={256}
          />
          {lojasNoMapa.map((loja) => {
            const destaque = idsDestaque !== null && idsDestaque.has(String(loja.id));
            const imagemUrl = destaque ? imagemPinPorLoja?.[loja.id] || null : null;
            return (
              <Marker
                key={`${loja.id}-${destaque ? 'd' : 'n'}-${imagemUrl ? 'i' : ''}`}
                coordinate={{ latitude: loja.lat, longitude: loja.lng }}
                anchor={{ x: 0.5, y: 1 }}
                tracksViewChanges={Boolean(imagemUrl)}
                zIndex={destaque ? 2 : 1}
                onPress={(e) => {
                  e.stopPropagation?.();
                  setLojaSelecionadaId(loja.id);
                  onStoreSelect?.(loja.id);
                }}
              >
                <PinLoja loja={loja} destaque={destaque} imagemUrl={imagemUrl} />
              </Marker>
            );
          })}
          {rotaAtiva && lojaSelecionada ? (
            <Polyline
              coordinates={[
                {
                  latitude: Number(localizacaoCliente?.latitude ?? SAQUAREMA_CENTER[0]),
                  longitude: Number(localizacaoCliente?.longitude ?? SAQUAREMA_CENTER[1]),
                },
                {
                  latitude: lojaSelecionada.lat,
                  longitude: lojaSelecionada.lng,
                },
              ]}
              strokeColor="#0E7C66"
              strokeWidth={4}
            />
          ) : null}
        </MapView>
        <Text style={styles.atribuicao} pointerEvents="none">© OpenStreetMap</Text>
        {!hideInternalCard ? renderCard() : null}
      </View>
      {edgeToEdge && avisoTexto && !lojaSelecionada ? (
        <View style={styles.bannerOverlay} pointerEvents="none">
          <Text style={styles.bannerText}>{avisoTexto}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, minHeight: 320 },
  containerEdgeToEdge: { minHeight: 0 },
  map: {
    flex: 1,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.map,
  },
  mapEdgeToEdge: { borderRadius: 0 },
  pin: {
    borderWidth: 2.5,
    borderColor: colors.card,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pinDestaque: { backgroundColor: colors.primary, borderWidth: 2.5, borderColor: colors.highlight },
  pinImg: { backgroundColor: colors.card },
  pinImagem: { width: '100%', height: '100%' },
  pinTexto: { color: colors.inkForeground, fontWeight: 'bold', fontSize: 17 },
  pinTextoDestaque: { fontSize: 22 },
  atribuicao: {
    position: 'absolute',
    right: 4,
    bottom: 2,
    fontSize: 10,
    color: colors.textMuted,
    backgroundColor: 'rgba(255,255,255,0.75)',
    paddingHorizontal: 4,
  },
  card: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 16,
    backgroundColor: colors.card,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    ...shadows.float,
  },
  cardFechar: { position: 'absolute', top: 8, right: 10, zIndex: 1 },
  cardFecharTexto: { fontSize: 16, color: colors.textMuted },
  cardTitulo: { fontWeight: '700', fontSize: 15, color: colors.text, paddingRight: 20 },
  cardImg: {
    width: '100%',
    height: 88,
    borderRadius: radii.sm,
    marginTop: 8,
    backgroundColor: colors.surfaceSubtle,
  },
  cardProduto: { marginTop: 6, fontSize: 13, color: colors.textSecondary },
  cardPreco: { marginTop: 2, color: colors.primary, fontWeight: '700', fontSize: 16 },
  cardMeta: { color: colors.textMuted, fontSize: 12, marginTop: 4 },
  cardVazio: { marginTop: 8, fontSize: 13, color: colors.textMuted },
  cardBotao: {
    marginTop: 10,
    paddingVertical: 9,
    backgroundColor: colors.primary,
    borderRadius: radii.md,
    alignItems: 'center',
  },
  cardBotaoTexto: { color: colors.primaryForeground, fontWeight: '600', fontSize: 13 },
  bannerOverlay: {
    position: 'absolute',
    bottom: 12,
    left: 12,
    right: 12,
    zIndex: 5,
    backgroundColor: 'rgba(15, 29, 34, 0.8)',
    borderRadius: radii.sm,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  bannerText: { color: colors.inkForeground, fontSize: 12, textAlign: 'center' },
});


import { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import LeafletMapFrame from './LeafletMapFrame';
import { obterLocalizacaoAtual } from '../services/locationService';
import {
  buildLojasMapHtml,
  normalizarLojaParaMapa,
  prepararDadosMapaLojas,
} from '../utils/leafletMapHtml';
import { COORDENADAS_SAQUAREMA, SAQUAREMA_ZOOM } from '../utils/mapaUtils';
import { coordenadaValida } from '../utils/geo';
import { parseLojasMapMessage } from '../utils/securityUtils';
import { colors, radii, styles as appStyles } from '../theme';

export const REGIAO_INICIAL_WEB = {
  latitude: COORDENADAS_SAQUAREMA.latitude,
  longitude: COORDENADAS_SAQUAREMA.longitude,
  zoom: SAQUAREMA_ZOOM,
};

/**
 * Mapa do feed com lojas.
 * Enquanto o usuário busca, pins com resultado ganham destaque.
 * Lojas sem match continuam visíveis; o Card do marker explica o estado.
 */
export default function LojasMapView({
  lojas,
  localizacaoCliente: localizacaoExterna,
  lojaIdsDestaque = null,
  lojaSelecionadaId = null,
  rotaAtiva = true,
  focoRotaKey = 0,
  produtosPorLoja = {},
  imagemPinPorLoja = {},
  buscaAtiva = false,
  onProductPress,
  onStorePress,
  onStoreSelect,
  edgeToEdge = false,
}) {
  const [localizacaoInterna, setLocalizacaoInterna] = useState(null);
  const [erroGps, setErroGps] = useState(null);
  const frameRef = useRef(null);
  const mapaProntoRef = useRef(false);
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
        if (ativo) {
          setErroGps(e.message || 'GPS indisponível');
        }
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

  const semCoordenadas = (lojas || []).length - lojasNoMapa.length;
  const avisoTexto =
    [
      semCoordenadas > 0 ? `${semCoordenadas} loja(s) sem localização no mapa.` : null,
      erroGps || null,
    ]
      .filter(Boolean)
      .join(' ') || null;

  const mapHtml = useMemo(() => {
    const dados = prepararDadosMapaLojas(null, lojasNoMapa);
    return buildLojasMapHtml(dados);
  }, [lojasNoMapa]);

  const mapKey = useMemo(() => {
    const count = lojasNoMapa.length;
    const hash = lojasNoMapa.slice(0, 5).map((l) => l.id).join('-');
    return `n${count}-${hash}`;
  }, [lojasNoMapa]);

  const enviarDestaques = useCallback(() => {
    if (!mapaProntoRef.current) return;
    frameRef.current?.enviarMensagem({
      type: 'destaques',
      payload: {
        lojaIds: lojaIdsDestaque,
        produtosPorLoja,
        imagemPinPorLoja,
        buscaAtiva: Boolean(buscaAtiva),
      },
    });
  }, [lojaIdsDestaque, produtosPorLoja, imagemPinPorLoja, buscaAtiva]);

  const enviarCliente = useCallback(() => {
    if (!mapaProntoRef.current || !localizacaoCliente) return;
    frameRef.current?.enviarMensagem({
      type: 'cliente',
      payload: {
        lat: Number(localizacaoCliente.latitude),
        lng: Number(localizacaoCliente.longitude),
      },
    });
  }, [localizacaoCliente]);

  const enviarSelecaoRota = useCallback(() => {
    if (!mapaProntoRef.current) return;
    frameRef.current?.enviarMensagem({
      type: 'selecionarLoja',
      payload: {
        lojaId: lojaSelecionadaId ? String(lojaSelecionadaId) : null,
        trazarRota: Boolean(rotaAtiva && lojaSelecionadaId),
        ajustarBounds: true,
      },
    });
  }, [lojaSelecionadaId, rotaAtiva, focoRotaKey]);

  useEffect(() => {
    enviarDestaques();
  }, [enviarDestaques]);

  useEffect(() => {
    enviarCliente();
  }, [enviarCliente]);

  useEffect(() => {
    enviarSelecaoRota();
  }, [enviarSelecaoRota]);

  useEffect(() => {
    mapaProntoRef.current = false;
  }, [mapKey]);

  function handleMessage(event) {
    const data = parseLojasMapMessage(event?.nativeEvent?.data);
    if (!data) return;
    if (data.type === 'ready') {
      mapaProntoRef.current = true;
      enviarDestaques();
      enviarCliente();
      enviarSelecaoRota();
    } else if (data.type === 'storeSelected' && onStoreSelect) {
      onStoreSelect(data.lojaId);
    } else if (data.type === 'product' && onProductPress) {
      onProductPress(data.productId);
    } else if (data.type === 'store' && onStorePress) {
      onStorePress(data.lojaId);
    }
  }

  return (
    <View style={[styles.container, edgeToEdge && styles.containerEdgeToEdge]}>
      {edgeToEdge && avisoTexto ? (
        <View style={styles.bannerOverlay} pointerEvents="none">
          <Text style={styles.bannerText}>{avisoTexto}</Text>
        </View>
      ) : null}
      {!edgeToEdge && semCoordenadas > 0 ? (
        <Text style={appStyles.hint}>
          {semCoordenadas} loja(s) sem localização no mapa.
        </Text>
      ) : null}
      {!edgeToEdge && erroGps ? <Text style={appStyles.hint}>{erroGps}</Text> : null}
      <LeafletMapFrame
        ref={frameRef}
        key={mapKey}
        mapKey={mapKey}
        style={[styles.map, edgeToEdge && styles.mapEdgeToEdge]}
        html={mapHtml}
        onMessage={handleMessage}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 320,
  },
  containerEdgeToEdge: {
    minHeight: 0,
  },
  map: {
    flex: 1,
    borderRadius: radii.md,
    overflow: 'hidden',
    backgroundColor: colors.map,
  },
  mapEdgeToEdge: {
    borderRadius: 0,
  },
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
  bannerText: {
    color: colors.inkForeground,
    fontSize: 12,
    textAlign: 'center',
  },
});

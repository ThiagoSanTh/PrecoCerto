import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  solicitarLocalizacaoGps,
  STATUS_LOCALIZACAO,
} from '../services/locationService';
import {
  obterBairroReferencia,
  resolverLocalizacaoReferencia,
  temCoordenadasValidas,
} from '../utils/mapaUtils';
import { onAuthFailure } from '../navigation/authIntent';
import { clearToken, getToken } from '../services/tokenStorage';
import { tokenInutilizavel } from '../utils/jwtSessao';
import { invalidarCache } from '../services/feedCache';
import { isValidSessionObject, parseValidSession } from '../utils/securityUtils';
import {
  MODO_CLIENTE,
  MODO_LOJA,
  podeUsarModoLoja,
  modoPadraoParaSessao,
  resolverModoSalvo,
  emModoLoja as resolverEmModoLoja,
  emModoCliente as resolverEmModoCliente,
  sincronizarContextoOperacional,
  aplicarGpsNaSessao,
} from '../utils/modoUsuario';

const AuthContext = createContext(null);

const SESSION_KEY = '@session';
const MODE_KEY = '@userMode';
const GPS_THROTTLE_MS = 5 * 60 * 1000;

export { podeUsarModoLoja };

/**
 * Remove coordenadas pessoais de GPS antes de persistir a sessão em disco (privacidade RF02/RF10).
 */
export function sanitizarSessaoParaDisco(sessao) {
  if (!sessao || typeof sessao !== 'object') return sessao;
  if (!sessao.perfil || typeof sessao.perfil !== 'object') return sessao;
  const {
    latitudeAtual: _lat,
    longitudeAtual: _lng,
    latitude: _lat2,
    longitude: _lng2,
    ...perfilSemGps
  } = sessao.perfil;
  return {
    ...sessao,
    perfil: perfilSemGps,
  };
}

function aplicarModo(modo, session) {
  const modoFinal = modo === MODO_LOJA && podeUsarModoLoja(session) ? MODO_LOJA : MODO_CLIENTE;
  sincronizarContextoOperacional(modoFinal, session);
  invalidarCache('conversas');
  return modoFinal;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [appMode, setAppModeState] = useState(MODO_CLIENTE);
  const [loading, setLoading] = useState(true);
  const [userLocation, setUserLocation] = useState(null);
  const [locationStatus, setLocationStatus] = useState(null);
  const [locationMessage, setLocationMessage] = useState(null);
  const sessionRef = useRef(null);
  const ultimoGpsSyncEmRef = useRef(0);

  function gravarSessaoEmMemoria(novaSessao) {
    sessionRef.current = novaSessao;
    setSession(novaSessao);
  }

  useEffect(() => {
    carregarSessao();
  }, []);

  async function carregarSessao() {
    try {
      const token = await getToken();
      if (token && tokenInutilizavel(token)) {
        await clearToken();
        await AsyncStorage.multiRemove([SESSION_KEY, MODE_KEY]);
        gravarSessaoEmMemoria(null);
        setAppModeState(aplicarModo(MODO_CLIENTE, null));
        return;
      }

      const raw = await AsyncStorage.getItem(SESSION_KEY);
      const savedMode = await AsyncStorage.getItem(MODE_KEY);
      const parsed = token && raw ? parseValidSession(raw) : null;

      if (token && parsed) {
        const sessaoLimpa = sanitizarSessaoParaDisco(parsed);
        gravarSessaoEmMemoria(sessaoLimpa);
        if (
          parsed?.perfil?.latitudeAtual !== undefined ||
          parsed?.perfil?.longitudeAtual !== undefined
        ) {
          await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(sessaoLimpa));
        }

        const modoValido = resolverModoSalvo(savedMode, sessaoLimpa);
        setAppModeState(aplicarModo(modoValido, sessaoLimpa));
        if (modoValido !== savedMode) {
          await AsyncStorage.setItem(MODE_KEY, modoValido);
        }
      } else {
        if (token && !parsed) {
          await clearToken();
        }
        await AsyncStorage.multiRemove([SESSION_KEY, MODE_KEY]);
        gravarSessaoEmMemoria(null);
        setAppModeState(aplicarModo(MODO_CLIENTE, null));
      }
    } catch {
      await clearToken().catch(() => {});
      await AsyncStorage.multiRemove([SESSION_KEY, MODE_KEY]).catch(() => {});
      gravarSessaoEmMemoria(null);
      setAppModeState(aplicarModo(MODO_CLIENTE, null));
    } finally {
      setLoading(false);
    }
  }

  async function setAppMode(modo) {
    const modoFinal = aplicarModo(modo, sessionRef.current);
    await AsyncStorage.setItem(MODE_KEY, modoFinal);
    setAppModeState(modoFinal);
  }

  async function salvarSessao(novaSessao, modo) {
    if (!isValidSessionObject(novaSessao)) {
      throw new Error('Sessão inválida.');
    }
    const sessaoParaDisco = sanitizarSessaoParaDisco(novaSessao);
    await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(sessaoParaDisco));
    gravarSessaoEmMemoria(sessaoParaDisco);

    if (modo !== undefined) {
      const modoFinal =
        modo === MODO_LOJA && podeUsarModoLoja(sessaoParaDisco)
          ? MODO_LOJA
          : modo === MODO_CLIENTE
            ? MODO_CLIENTE
            : modoPadraoParaSessao(sessaoParaDisco);
      setAppModeState(aplicarModo(modoFinal, sessaoParaDisco));
      await AsyncStorage.setItem(MODE_KEY, modoFinal);
    } else {
      sincronizarContextoOperacional(appMode, sessaoParaDisco);
    }
  }

  async function atualizarPerfilSessao(perfilAtualizado, modo = null) {
    const atual = sessionRef.current;
    if (!atual) return;

    const novaSessao = {
      ...atual,
      perfil: {
        ...atual.perfil,
        ...perfilAtualizado,
      },
    };

    await salvarSessao(novaSessao, modo === null ? undefined : modo);
  }

  async function logout() {
    await clearToken();
    await AsyncStorage.multiRemove([SESSION_KEY, MODE_KEY]);
    gravarSessaoEmMemoria(null);
    setUserLocation(null);
    setLocationStatus(null);
    setLocationMessage(null);
    setAppModeState(aplicarModo(MODO_CLIENTE, null));
    ultimoGpsSyncEmRef.current = 0;
  }

  const logoutRef = useRef(logout);
  logoutRef.current = logout;

  useEffect(() => onAuthFailure(() => {
    logoutRef.current();
  }), []);

  const selecionarLocalizacaoManual = useCallback((bairroOuCoords) => {
    if (!bairroOuCoords) {
      setUserLocation(null);
      return null;
    }

    const resolvida = resolverLocalizacaoReferencia({
      manualLocation: bairroOuCoords,
      fallbackPadrao: false,
    });

    if (!resolvida || !temCoordenadasValidas(resolvida)) {
      return null;
    }

    setUserLocation(resolvida);
    setLocationStatus('manual');
    setLocationMessage(null);

    const id = sessionRef.current?.perfil?.id;
    if (id) {
      const sessAtual = sessionRef.current;
      const novaSessao = aplicarGpsNaSessao(
        sessAtual,
        id,
        resolvida.latitude,
        resolvida.longitude
      );
      if (novaSessao && novaSessao !== sessAtual) {
        gravarSessaoEmMemoria(novaSessao);
      }
    }

    return resolvida;
  }, []);

  const sincronizarGpsCliente = useCallback(async (clienteIdOverride = null, { force = false, locationProvider } = {}) => {
    const id = clienteIdOverride ?? sessionRef.current?.perfil?.id;

    const agora = Date.now();
    if (!force && ultimoGpsSyncEmRef.current && agora - ultimoGpsSyncEmRef.current < GPS_THROTTLE_MS) {
      return userLocation;
    }

    const resultado = await solicitarLocalizacaoGps({
      allowCached: true,
      ...(locationProvider ? { locationProvider } : {}),
    });

    if (!resultado.ok) {
      setLocationStatus(resultado.status);
      setLocationMessage(resultado.mensagem);
      return null;
    }

    const { latitude, longitude } = resultado;
    ultimoGpsSyncEmRef.current = Date.now();

    const locGps = {
      latitude,
      longitude,
      origem: 'gps',
      bairroId: null,
      bairroNome: null,
      label: 'GPS atual',
    };
    setUserLocation(locGps);
    setLocationStatus(STATUS_LOCALIZACAO.GRANTED);
    setLocationMessage(null);

    // Mantém coordenadas exclusivamente em memória (sem AsyncStorage.setItem nem persistência remota permanente).
    if (id) {
      const sessAtual = sessionRef.current;
      const novaSessao = aplicarGpsNaSessao(sessAtual, id, latitude, longitude);
      if (novaSessao && novaSessao !== sessAtual) {
        gravarSessaoEmMemoria(novaSessao);
      }
    }

    return locGps;
  }, [userLocation]);

  const temModoLoja = podeUsarModoLoja(session);
  const emModoLoja = resolverEmModoLoja(appMode, session);
  const emModoCliente = resolverEmModoCliente(appMode, session);

  return (
    <AuthContext.Provider
      value={{
        session,
        loading,
        appMode,
        emModoLoja,
        emModoCliente,
        temModoLoja,
        userLocation,
        locationStatus,
        locationMessage,
        selecionarLocalizacaoManual,
        obterBairroReferencia,
        setAppMode,
        salvarSessao,
        atualizarPerfilSessao,
        logout,
        sincronizarGpsCliente,
        isCliente: emModoCliente,
        isLojista: session?.tipo === 'lojista',
        isVendedor: session?.tipo === 'vendedor',
        isAdmin: String(session?.tipo ?? '').toLowerCase() === 'admin',
      }}
    >
      {loading ? null : children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}

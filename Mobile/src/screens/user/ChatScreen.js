import {
  View,
  Text,
  FlatList,
  TextInput,
  Pressable,
  Alert,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
} from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import {
  listarMensagens,
  enviarMensagem,
  entrarConversaHub,
  sairConversaHub,
  hubEstaConectado,
  CHAT_POLL_INTERVAL_MS,
} from '../../services/chatService';
import { useAuth } from '../../context/AuthContext';
import { useChatBadge } from '../../context/ChatBadgeContext';
import { useTheme } from '../../context/ThemeContext';
import { useLayoutProfile } from '../../hooks/useLayoutProfile';
import { usePresencaChat } from '../../hooks/usePresencaChat';
import { FormScreen } from '../../components/form';
import { PillBadge } from '../../components/ui/DesignPrimitives';
import {
  agruparMensagensComDatas,
  obterIniciaisContato,
} from '../../utils/chatHelpers';
import { fonts, inputFontSize, radii, shadows, tabularNums } from '../../theme';

const PAPEL_POR_TIPO = { cliente: 1, lojista: 2, vendedor: 3 };

function isErroSilencioso(error) {
  const status = error?.response?.status;
  return !status || status === 429 || status >= 500;
}

function isMinhaMensagem(item, session, emModoLoja) {
  const meuCodigo = session?.perfil?.codigoPublico;
  if (meuCodigo && item.codigoRemetente === meuCodigo) return true;

  const meuId = session?.perfil?.id;
  if (meuId && String(item.remetenteId) === String(meuId)) return true;

  const meuPapel = emModoLoja
    ? PAPEL_POR_TIPO[session?.tipo]
    : PAPEL_POR_TIPO.cliente;
  return meuPapel != null && item.remetentePapel === meuPapel;
}

function formatarHoraMsg(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
}

export function ChatThreadPanel({
  conversaCodigo,
  titulo,
  onBack,
  onNovaMensagemLocal,
}) {
  const { session, emModoLoja } = useAuth();
  const { setChatAtivo, syncBadge, hubConectado } = useChatBadge();
  const { colors } = useTheme();
  const { minTouchTarget } = useLayoutProfile();
  const [mensagens, setMensagens] = useState([]);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const ultimaDataRef = useRef(null);
  const pollRef = useRef(null);
  const listRef = useRef(null);

  const aplicarMensagem = useCallback(
    (msg) => {
      if (!msg?.codigoPublico) return;
      setMensagens((prev) => {
        if (prev.some((m) => m.codigoPublico === msg.codigoPublico)) return prev;
        return [...prev, msg].sort(
          (a, b) => new Date(a.enviadaEm) - new Date(b.enviadaEm)
        );
      });
      if (msg.enviadaEm) ultimaDataRef.current = msg.enviadaEm;
      onNovaMensagemLocal?.(conversaCodigo, msg);
    },
    [conversaCodigo, onNovaMensagemLocal]
  );

  function pararPoll() {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }

  function iniciarPoll() {
    if (pollRef.current) return;
    pollRef.current = setInterval(() => {
      carregarMensagens().catch(() => {});
    }, CHAT_POLL_INTERVAL_MS);
  }

  async function carregarMensagens(reset = false) {
    if (!conversaCodigo) return;
    const apos = reset ? null : ultimaDataRef.current;
    const novas = await listarMensagens(conversaCodigo, apos ? { apos } : {});
    if (!novas?.length) {
      if (reset) setMensagens([]);
      return;
    }
    setMensagens((prev) => {
      const base = reset ? [] : prev;
      const ids = new Set(base.map((m) => m.codigoPublico));
      const merged = [...base];
      novas.forEach((m) => {
        if (!ids.has(m.codigoPublico)) merged.push(m);
      });
      return merged.sort(
        (a, b) => new Date(a.enviadaEm) - new Date(b.enviadaEm)
      );
    });
    ultimaDataRef.current = novas[novas.length - 1].enviadaEm;
  }

  useEffect(() => {
    if (!conversaCodigo) return undefined;
    setChatAtivo(true, conversaCodigo);
    return () => {
      setChatAtivo(false);
      syncBadge();
    };
  }, [conversaCodigo, setChatAtivo, syncBadge]);

  useEffect(() => {
    let ativo = true;
    ultimaDataRef.current = null;
    setMensagens([]);

    async function carregarInicial() {
      if (!conversaCodigo) return;
      try {
        await carregarMensagens(true);
      } catch (error) {
        if (ativo && !isErroSilencioso(error)) {
          Alert.alert('Erro', 'Não foi possível carregar as mensagens.');
        }
      }
    }

    carregarInicial();
    return () => {
      ativo = false;
    };
  }, [conversaCodigo]);

  useEffect(() => {
    if (!conversaCodigo) return undefined;
    let ativo = true;

    async function syncHub() {
      const hubOk = await entrarConversaHub(conversaCodigo, aplicarMensagem);
      if (!ativo) return;

      if (hubOk && hubEstaConectado()) {
        pararPoll();
      } else {
        iniciarPoll();
      }
    }

    syncHub();
    return () => {
      ativo = false;
      pararPoll();
      sairConversaHub();
    };
  }, [conversaCodigo, hubConectado, aplicarMensagem]);

  const itensAgrupados = useMemo(
    () => agruparMensagensComDatas(mensagens),
    [mensagens]
  );

  const iniciais = useMemo(() => obterIniciaisContato(titulo), [titulo]);

  async function handleEnviar() {
    if (!texto.trim() || !conversaCodigo) return;
    setEnviando(true);
    try {
      const msg = await enviarMensagem(conversaCodigo, texto.trim());
      setTexto('');
      aplicarMensagem(msg);
      requestAnimationFrame(() =>
        listRef.current?.scrollToEnd?.({ animated: true })
      );
    } catch (error) {
      if (!isErroSilencioso(error)) {
        Alert.alert('Erro', 'Não foi possível enviar a mensagem.');
      }
    } finally {
      setEnviando(false);
    }
  }

  const handleKeyPress = (e) => {
    if (
      Platform.OS === 'web' &&
      e.nativeEvent?.key === 'Enter' &&
      !e.nativeEvent?.shiftKey
    ) {
      e.preventDefault?.();
      handleEnviar();
    }
  };

  const touchSize = Math.max(38, minTouchTarget);

  return (
    <View style={[styles.threadWrap, { backgroundColor: colors.background }]}>
      {/* Thread Header */}
      <View
        style={[
          styles.threadHeader,
          { backgroundColor: colors.card, borderBottomColor: colors.border },
        ]}
      >
        {onBack ? (
          <Pressable
            onPress={onBack}
            style={[
              styles.backBtn,
              {
                width: touchSize,
                height: touchSize,
                borderColor: colors.border,
                backgroundColor: colors.surfaceSubtle,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Voltar para conversas"
          >
            <Ionicons name="arrow-back" size={18} color={colors.text} />
          </Pressable>
        ) : null}

        <View style={[styles.contactAvatar, { backgroundColor: colors.ink }]}>
          <Text
            style={[
              styles.contactInitials,
              { color: colors.inkForeground },
            ]}
          >
            {iniciais}
          </Text>
          <View
            style={[
              styles.statusDot,
              {
                backgroundColor: colors.success,
                borderColor: colors.card,
              },
            ]}
          />
        </View>

        <View style={{ flex: 1, minWidth: 0 }}>
          <Text
            style={[styles.contactTitle, { color: colors.text }]}
            numberOfLines={1}
          >
            {titulo || 'Conversa'}
          </Text>
          <Text style={[styles.contactStatus, { color: colors.textMuted }]}>
            {hubConectado
              ? 'Conectado em tempo real · Preço Certo'
              : 'Atendimento direto · Preço Certo'}
          </Text>
        </View>

        {hubConectado ? <PillBadge label="Ao vivo" variant="soft" /> : null}
      </View>

      {/* Messages List */}
      <FlatList
        ref={listRef}
        data={itensAgrupados}
        keyExtractor={(item) => item.id}
        style={styles.messagesList}
        contentContainerStyle={[
          styles.messagesContent,
          itensAgrupados.length === 0 && styles.messagesContentEmpty,
        ]}
        showsVerticalScrollIndicator={false}
        onContentSizeChange={() =>
          listRef.current?.scrollToEnd?.({ animated: true })
        }
        ListEmptyComponent={
          <View style={styles.emptyThreadWrap}>
            <View
              style={[
                styles.emptyThreadBadge,
                { backgroundColor: colors.primarySoft },
              ]}
            >
              <Ionicons
                name="chatbubble-ellipses-outline"
                size={24}
                color={colors.primary}
              />
            </View>
            <Text style={[styles.emptyThreadTitle, { color: colors.text }]}>
              Inicie a conversa
            </Text>
            <Text
              style={[styles.emptyThreadText, { color: colors.textMuted }]}
            >
              Envie uma mensagem abaixo para falar diretamente com{' '}
              {titulo || 'este contato'}.
            </Text>
          </View>
        }
        renderItem={({ item }) => {
          if (item.type === 'date') {
            return (
              <View style={styles.dateSeparatorWrap}>
                <View
                  style={[
                    styles.dateSeparatorPill,
                    {
                      backgroundColor: colors.surfaceSubtle,
                      borderColor: colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.dateSeparatorText,
                      tabularNums,
                      { color: colors.textMuted },
                    ]}
                  >
                    {item.label}
                  </Text>
                </View>
              </View>
            );
          }

          const msg = item.message;
          const minha = isMinhaMensagem(msg, session, emModoLoja);
          const hora = formatarHoraMsg(msg.enviadaEm);
          return (
            <View
              style={[
                styles.msgRow,
                minha ? styles.msgRowSent : styles.msgRowReceived,
              ]}
            >
              <View
                style={[
                  styles.msgBubble,
                  minha
                    ? [
                        styles.msgBubbleSent,
                        { backgroundColor: colors.primary },
                      ]
                    : [
                        styles.msgBubbleReceived,
                        {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        },
                      ],
                ]}
              >
                <Text
                  style={[
                    styles.msgText,
                    {
                      color: minha ? colors.primaryForeground : colors.text,
                    },
                  ]}
                >
                  {msg.texto}
                </Text>
                {hora ? (
                  <Text
                    style={[
                      styles.msgTime,
                      tabularNums,
                      {
                        color: minha
                          ? colors.primaryForeground
                          : colors.textMuted,
                        opacity: minha ? 0.8 : 1,
                      },
                    ]}
                  >
                    {hora}
                  </Text>
                ) : null}
              </View>
            </View>
          );
        }}
      />

      {/* Input Footer */}
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[
          styles.inputFooterWrap,
          { backgroundColor: colors.card, borderTopColor: colors.border },
        ]}
      >
        <View
          style={[
            styles.inputBox,
            {
              borderColor: inputFocused ? colors.primary : colors.border,
              backgroundColor: colors.surfaceSubtle,
            },
          ]}
        >
          <TextInput
            value={texto}
            onChangeText={setTexto}
            placeholder="Escreva uma mensagem…"
            placeholderTextColor={colors.placeholder}
            returnKeyType="send"
            onFocus={() => setInputFocused(true)}
            onBlur={() => setInputFocused(false)}
            onSubmitEditing={handleEnviar}
            onKeyPress={handleKeyPress}
            blurOnSubmit={false}
            accessibilityLabel="Digite sua mensagem"
            style={[
              styles.inputField,
              { color: colors.text },
              Platform.OS === 'web' ? { outlineStyle: 'none' } : null,
            ]}
          />
          <Pressable
            onPress={handleEnviar}
            disabled={enviando || !texto.trim()}
            accessibilityRole="button"
            accessibilityLabel="Enviar mensagem"
            accessibilityState={{ disabled: enviando || !texto.trim() }}
            style={[
              styles.sendBtn,
              {
                width: touchSize,
                height: touchSize,
                backgroundColor: colors.primary,
                opacity: enviando || !texto.trim() ? 0.45 : 1,
              },
            ]}
          >
            <Ionicons
              name="send"
              size={16}
              color={colors.primaryForeground}
            />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}

export default function ChatScreen({ route, navigation }) {
  const { conversaCodigo, titulo } = route.params || {};
  usePresencaChat();

  return (
    <FormScreen
      title={titulo || 'Chat'}
      hideHeader
      fullBleed
      noBodyPadding
      scrollable={false}
    >
      <ChatThreadPanel
        conversaCodigo={conversaCodigo}
        titulo={titulo}
        onBack={() => navigation.goBack()}
      />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  threadWrap: {
    flex: 1,
  },
  threadHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  backBtn: {
    borderRadius: radii.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  contactInitials: {
    fontFamily: fonts.display,
    fontSize: 14,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  statusDot: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
  },
  contactTitle: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  contactStatus: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
    marginTop: 1,
  },
  messagesList: {
    flex: 1,
  },
  messagesContent: {
    padding: 20,
    gap: 10,
  },
  messagesContentEmpty: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyThreadWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 8,
  },
  emptyThreadBadge: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  emptyThreadTitle: {
    fontFamily: fonts.display,
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  emptyThreadText: {
    fontFamily: fonts.sans,
    fontSize: 13.5,
    lineHeight: 20,
    textAlign: 'center',
    maxWidth: 300,
  },
  dateSeparatorWrap: {
    alignItems: 'center',
    marginVertical: 6,
  },
  dateSeparatorPill: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radii.full,
    borderWidth: 1,
  },
  dateSeparatorText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 11,
    fontWeight: '600',
  },
  msgRow: {
    flexDirection: 'row',
    marginBottom: 2,
  },
  msgRowSent: {
    justifyContent: 'flex-end',
  },
  msgRowReceived: {
    justifyContent: 'flex-start',
  },
  msgBubble: {
    maxWidth: '78%',
    paddingHorizontal: 15,
    paddingVertical: 10,
  },
  msgBubbleSent: {
    borderRadius: radii.xl,
    borderBottomRightRadius: 6,
  },
  msgBubbleReceived: {
    borderRadius: radii.xl,
    borderBottomLeftRadius: 6,
    borderWidth: 1,
    ...shadows.soft,
  },
  msgText: {
    fontFamily: fonts.sans,
    fontSize: 14,
    lineHeight: 20,
  },
  msgTime: {
    fontFamily: fonts.sans,
    fontSize: 10.5,
    marginTop: 4,
    alignSelf: 'flex-end',
  },
  inputFooterWrap: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  inputBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: radii.xl,
    borderWidth: 1,
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 6,
  },
  inputField: {
    flex: 1,
    fontFamily: fonts.sans,
    fontSize: inputFontSize(14),
    paddingVertical: 6,
    minWidth: 0,
  },
  sendBtn: {
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

import {
  View,
  Text,
  Pressable,
  Alert,
  Modal,
  TextInput,
  ActivityIndicator,
  StyleSheet,
} from 'react-native';
import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useLayoutProfile } from '../../hooks/useLayoutProfile';
import { podeCriarLoja } from '../../utils/modoUsuario';
import { listarFavoritosCliente } from '../../services/favoritoService';
import { listarHistoricoCliente } from '../../services/historicoService';
import { obterLoja, excluirLoja } from '../../services/lojaService';
import { excluirConta } from '../../services/clienteService';
import { navigationRef } from '../../navigation/navigationRef';
import { clearPendingAuthAction } from '../../navigation/authIntent';
import { FormScreen } from '../../components/form';
import { SurfaceCard } from '../../components/ui/DesignPrimitives';
import { fonts, gradients, radii, tabularNums } from '../../theme';

function obterIniciais(nome) {
  const limpo = String(nome || '').trim();
  if (!limpo) return 'PC';
  const partes = limpo.split(/\s+/);
  if (partes.length === 1) return partes[0].slice(0, 2).toUpperCase();
  return `${partes[0][0]}${partes[partes.length - 1][0]}`.toUpperCase();
}

export default function ProfileScreen({ navigation }) {
  const {
    session,
    logout,
    temModoLoja,
    emModoLoja,
    setAppMode,
    isCliente,
    sincronizarGpsCliente,
  } = useAuth();
  const { colors, isDark, alternarTema } = useTheme();
  const { useSidebarNav } = useLayoutProfile();
  const perfil = session?.perfil;
  const clienteId = isCliente ? perfil?.id : null;
  const lojaId = perfil?.lojaId || perfil?.lojaVinculadaId || null;

  const [totalFavoritos, setTotalFavoritos] = useState(0);
  const [totalBuscas, setTotalBuscas] = useState(0);
  const [nomeLoja, setNomeLoja] = useState(perfil?.nomeFantasia || '');
  const [acaoExclusao, setAcaoExclusao] = useState(null); // 'loja' | 'conta' | null
  const [senhaConfirmacao, setSenhaConfirmacao] = useState('');
  const [erroExclusao, setErroExclusao] = useState('');
  const [excluindo, setExcluindo] = useState(false);

  const isAdmin = String(session?.tipo ?? '').toLowerCase() === 'admin';
  const isDonoLoja = !isAdmin && Boolean(perfil?.lojaId) && Number(perfil?.papel) === 2;

  function abrirModalExclusao(tipo) {
    setAcaoExclusao(tipo);
    setSenhaConfirmacao('');
    setErroExclusao('');
  }

  function fecharModalExclusao() {
    if (excluindo) return;
    setAcaoExclusao(null);
    setSenhaConfirmacao('');
    setErroExclusao('');
  }

  async function confirmarExclusao() {
    if (!senhaConfirmacao.trim()) {
      setErroExclusao('Informe sua senha atual para confirmar.');
      return;
    }

    setExcluindo(true);
    setErroExclusao('');
    try {
      if (acaoExclusao === 'loja') {
        await excluirLoja(perfil.lojaId, senhaConfirmacao);
      } else if (acaoExclusao === 'conta') {
        await excluirConta(senhaConfirmacao);
      }
      setAcaoExclusao(null);
      setSenhaConfirmacao('');
      await handleLogout();
    } catch (err) {
      const msg =
        err?.response?.data?.message ||
        'Não foi possível concluir a exclusão. Verifique sua senha e tente novamente.';
      setErroExclusao(msg);
    } finally {
      setExcluindo(false);
    }
  }

  useFocusEffect(
    useCallback(() => {
      let ativo = true;
      if (clienteId) {
        listarFavoritosCliente(clienteId, 1, 1)
          .then((res) => {
            if (ativo) setTotalFavoritos(Number(res?.total ?? res?.items?.length ?? 0));
          })
          .catch(() => {});
        listarHistoricoCliente(clienteId)
          .then((lista) => {
            if (ativo) setTotalBuscas(Array.isArray(lista) ? lista.length : 0);
          })
          .catch(() => {});
      }
      if (lojaId) {
        obterLoja(lojaId)
          .then((loja) => {
            if (ativo && loja?.nomeFantasia) setNomeLoja(loja.nomeFantasia);
          })
          .catch(() => {});
      }
      return () => {
        ativo = false;
      };
    }, [clienteId, lojaId])
  );

  async function handleLogout() {
    clearPendingAuthAction();
    await logout();
    if (navigationRef.isReady()) {
      navigationRef.reset({ index: 0, routes: [{ name: 'Home' }] });
    }
  }

  async function handleAtualizarLocalizacao() {
    try {
      await sincronizarGpsCliente?.();
      Alert.alert(
        'Localização atualizada',
        'Suas coordenadas de GPS foram sincronizadas para mostrar as lojas mais próximas.'
      );
    } catch {
      Alert.alert(
        'Localização',
        'Verifique as permissões de localização do navegador ou aparelho.'
      );
    }
  }

  const rows = [
    {
      key: 'edit-profile',
      icon: 'person-outline',
      label: 'Editar dados pessoais',
      value: perfil?.telefone || 'Atualizar cadastro',
      onPress: () => navigation.navigate('EditProfile'),
    },
    {
      key: 'edit-email',
      icon: 'mail-outline',
      label: 'Alterar e-mail',
      value: perfil?.email || '',
      onPress: () => navigation.navigate('EditEmail'),
    },
    {
      key: 'change-password',
      icon: 'lock-closed-outline',
      label: 'Alterar senha',
      value: 'Segurança',
      onPress: () => navigation.navigate('ChangePassword'),
    },
    ...(!emModoLoja
      ? [
          ...(!useSidebarNav
            ? [
                {
                  key: 'historico',
                  icon: 'time-outline',
                  label: 'Histórico de buscas',
                  value: totalBuscas ? `${totalBuscas} buscas` : 'Ver buscas',
                  onPress: () => navigation.navigate('Histórico'),
                },
              ]
            : []),
          {
            key: 'ai-assistant',
            icon: 'sparkles-outline',
            label: 'Assistente Preço Certo',
            value: 'Pesquisa com IA',
            onPress: () => navigation.navigate('AiChat'),
          },
          {
            key: 'gps-privacy',
            icon: 'location-outline',
            label: 'Privacidade e localização',
            value: 'GPS ao usar o app',
            onPress: handleAtualizarLocalizacao,
          },
        ]
      : []),
    {
      key: 'theme',
      icon: isDark ? 'moon-outline' : 'sunny-outline',
      label: 'Aparência do aplicativo',
      value: isDark ? 'Tema escuro' : 'Tema claro',
      onPress: alternarTema,
    },
  ];

  const iniciais = obterIniciais(perfil?.nomeUsuario);

  return (
    <FormScreen
      title={emModoLoja ? 'Conta lojista' : 'Meu perfil'}
      hideHeader
      scrollable
      maxContentWidth={780}
    >
      <View style={[styles.container, useSidebarNav && styles.containerDesktop]}>
        {/* Hero Ink Card */}
        <View style={[styles.heroCard, { backgroundColor: colors.ink }, gradients.aiWeb]}>
          <View style={styles.heroTopRow}>
            <View
              style={[
                styles.avatarBox,
                { backgroundColor: colors.highlight },
              ]}
            >
              <Text
                style={[
                  styles.avatarInitials,
                  { color: colors.highlightForeground },
                ]}
              >
                {iniciais}
              </Text>
            </View>

            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                style={[styles.userName, { color: colors.inkForeground }]}
                numberOfLines={1}
              >
                {perfil?.nomeUsuario || 'Usuário'}
              </Text>
              <Text
                style={[styles.userEmail, { color: colors.inkMuted }]}
                numberOfLines={1}
              >
                {perfil?.email || ''}
              </Text>
            </View>

            <Pressable
              onPress={() => navigation.navigate('EditProfile')}
              style={[
                styles.heroEditBtn,
                { backgroundColor: colors.sidebarAccent },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Editar perfil"
            >
              <Ionicons
                name="pencil-outline"
                size={17}
                color={colors.inkForeground}
              />
            </Pressable>
          </View>

          <View style={styles.statsRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Abrir ofertas e lojas favoritas"
              onPress={() => navigation.navigate('Favoritos')}
              style={[
                styles.statBox,
                { backgroundColor: colors.sidebarAccent },
              ]}
            >
              <Text
                style={[styles.statValue, tabularNums, { color: colors.inkForeground }]}
              >
                {totalFavoritos}
              </Text>
              <Text style={[styles.statLabel, { color: colors.inkMuted }]}>
                favoritos
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Abrir histórico de buscas salvas"
              onPress={() => navigation.navigate('Histórico')}
              style={[
                styles.statBox,
                { backgroundColor: colors.sidebarAccent },
              ]}
            >
              <Text
                style={[styles.statValue, tabularNums, { color: colors.inkForeground }]}
              >
                {totalBuscas}
              </Text>
              <Text style={[styles.statLabel, { color: colors.inkMuted }]}>
                buscas salvas
              </Text>
            </Pressable>

            <View
              style={[
                styles.statBox,
                { backgroundColor: colors.sidebarAccent },
              ]}
            >
              <Text
                style={[styles.statValue, { color: colors.inkForeground }]}
                numberOfLines={1}
              >
                {emModoLoja ? 'Lojista' : 'Cliente'}
              </Text>
              <Text style={[styles.statLabel, { color: colors.inkMuted }]}>
                modo ativo
              </Text>
            </View>
          </View>
        </View>

        {/* Action List Card */}
        <SurfaceCard noPadding style={styles.listCard}>
          {rows.map((row, idx) => (
            <Pressable
              key={row.key}
              onPress={row.onPress}
              style={[
                styles.settingRow,
                idx < rows.length - 1 && {
                  borderBottomWidth: 1,
                  borderBottomColor: colors.border,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={row.label}
            >
              <View
                style={[
                  styles.settingIconBox,
                  { backgroundColor: colors.primarySoft },
                ]}
              >
                <Ionicons name={row.icon} size={17} color={colors.primary} />
              </View>
              <Text
                style={[styles.settingLabel, { color: colors.text }]}
                numberOfLines={1}
              >
                {row.label}
              </Text>
              <Text
                style={[styles.settingValue, { color: colors.textMuted }]}
                numberOfLines={1}
              >
                {row.value}
              </Text>
              <Ionicons
                name="chevron-forward"
                size={16}
                color={colors.textMuted}
              />
            </Pressable>
          ))}
        </SurfaceCard>

        {/* Store Mode / Create Store Highlight Card */}
        {temModoLoja && !emModoLoja ? (
          <Pressable
            onPress={() => setAppMode('store')}
            style={[
              styles.storeBanner,
              {
                backgroundColor: colors.primarySoft,
                borderColor: colors.primary,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Acessar painel do lojista"
          >
            <Ionicons
              name="storefront-outline"
              size={22}
              color={colors.primary}
            />
            <View style={{ flex: 1 }}>
              <Text style={[styles.storeBannerTitle, { color: colors.text }]}>
                {nomeLoja || 'Painel da Minha Loja'}
              </Text>
              <Text
                style={[
                  styles.storeBannerSub,
                  { color: colors.textSecondary },
                ]}
              >
                Acessar painel BI e gerenciar catálogo do lojista
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.primary}
            />
          </Pressable>
        ) : null}

        {temModoLoja && emModoLoja ? (
          <Pressable
            onPress={() => setAppMode('user')}
            style={[
              styles.storeBanner,
              {
                backgroundColor: colors.primarySoft,
                borderColor: colors.primary,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Alternar para modo cliente"
          >
            <Ionicons name="compass-outline" size={22} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.storeBannerTitle, { color: colors.text }]}>
                Modo Cliente
              </Text>
              <Text
                style={[
                  styles.storeBannerSub,
                  { color: colors.textSecondary },
                ]}
              >
                Voltar para busca de produtos e mapa de ofertas
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.primary}
            />
          </Pressable>
        ) : null}

        {podeCriarLoja(session) ? (
          <Pressable
            onPress={() => navigation.navigate('CreateStore')}
            style={[
              styles.storeBanner,
              {
                backgroundColor: colors.primarySoft,
                borderColor: colors.primary,
              },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Criar loja"
          >
            <Ionicons
              name="storefront-outline"
              size={22}
              color={colors.primary}
            />
            <View style={{ flex: 1 }}>
              <Text style={[styles.storeBannerTitle, { color: colors.text }]}>
                Tem um comércio local?
              </Text>
              <Text
                style={[
                  styles.storeBannerSub,
                  { color: colors.textSecondary },
                ]}
              >
                Cadastre sua loja e divulgue suas ofertas no Preço Certo
              </Text>
            </View>
            <Ionicons
              name="chevron-forward"
              size={18}
              color={colors.primary}
            />
          </Pressable>
        ) : null}

        {String(session?.tipo ?? '').toLowerCase() === 'admin' ? (
          <Text style={[styles.adminHint, { color: colors.textMuted }]}>
            Conta Administrador: o Assistente IA exibe diagnósticos avançados do
            MotorIA.
          </Text>
        ) : null}

        {/* Logout Button */}
        <Pressable
          onPress={handleLogout}
          style={[
            styles.logoutBtn,
            { backgroundColor: colors.card, borderColor: colors.border },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Sair da conta"
        >
          <Ionicons name="log-out-outline" size={18} color={colors.danger} />
          <Text style={[styles.logoutText, { color: colors.danger }]}>
            Sair da conta
          </Text>
        </Pressable>

        {/* Danger Zone */}
        {!isAdmin ? (
          <View
            style={[
              styles.dangerCard,
              { backgroundColor: colors.card, borderColor: colors.danger },
            ]}
          >
            <Text style={[styles.dangerTitle, { color: colors.danger }]}>
              Zona de perigo
            </Text>
            <Text style={[styles.dangerDesc, { color: colors.textSecondary }]}>
              Ações irreversíveis. Sua sessão será encerrada imediatamente após a confirmação.
            </Text>

            {isDonoLoja ? (
              <Pressable
                onPress={() => abrirModalExclusao('loja')}
                style={[styles.dangerBtn, { borderColor: colors.danger }]}
                accessibilityRole="button"
                accessibilityLabel="Excluir minha loja"
              >
                <Ionicons name="storefront-outline" size={17} color={colors.danger} />
                <Text style={[styles.dangerBtnText, { color: colors.danger }]}>
                  Excluir minha loja
                </Text>
              </Pressable>
            ) : null}

            <Pressable
              onPress={() => abrirModalExclusao('conta')}
              style={[styles.dangerBtnSolid, { backgroundColor: colors.danger }]}
              accessibilityRole="button"
              accessibilityLabel="Excluir minha conta"
            >
              <Ionicons name="trash-outline" size={17} color="#FFFFFF" />
              <Text style={styles.dangerBtnSolidText}>Excluir minha conta</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      <Modal
        visible={acaoExclusao !== null}
        transparent
        animationType="fade"
        onRequestClose={fecharModalExclusao}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalBox,
              { backgroundColor: colors.card, borderColor: colors.border },
            ]}
          >
            <Text style={[styles.modalTitle, { color: colors.danger }]}>
              {acaoExclusao === 'loja' ? 'Excluir loja' : 'Excluir conta'}
            </Text>
            <Text style={[styles.modalDesc, { color: colors.textSecondary }]}>
              {acaoExclusao === 'loja'
                ? 'Esta ação vai inutilizar sua loja, desativar todas as ofertas, desvincular você e os vendedores e encerrar sua sessão. Não pode ser desfeita.'
                : 'Esta ação vai excluir permanentemente sua conta, anonimizar seus dados pessoais e, se você tiver uma loja, inutilizá-la também. Não pode ser desfeita.'}
            </Text>

            <TextInput
              value={senhaConfirmacao}
              onChangeText={(txt) => {
                setSenhaConfirmacao(txt);
                if (erroExclusao) setErroExclusao('');
              }}
              placeholder="Digite sua senha atual"
              placeholderTextColor={colors.textMuted}
              secureTextEntry
              editable={!excluindo}
              style={[
                styles.modalInput,
                {
                  backgroundColor: colors.background,
                  borderColor: erroExclusao ? colors.danger : colors.border,
                  color: colors.text,
                },
              ]}
              accessibilityLabel="Senha atual para confirmação"
            />

            {erroExclusao ? (
              <Text style={[styles.modalError, { color: colors.danger }]}>
                {erroExclusao}
              </Text>
            ) : null}

            <View style={styles.modalActions}>
              <Pressable
                onPress={fecharModalExclusao}
                disabled={excluindo}
                style={[styles.modalCancelBtn, { borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel="Cancelar exclusão"
              >
                <Text style={[styles.modalCancelText, { color: colors.text }]}>
                  Cancelar
                </Text>
              </Pressable>

              <Pressable
                onPress={confirmarExclusao}
                disabled={excluindo}
                style={[
                  styles.modalConfirmBtn,
                  { backgroundColor: colors.danger, opacity: excluindo ? 0.7 : 1 },
                ]}
                accessibilityRole="button"
                accessibilityLabel="Confirmar exclusão"
              >
                {excluindo ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmText}>Confirmar</Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 18,
    paddingBottom: 108,
  },
  containerDesktop: {
    paddingBottom: 32,
  },
  heroCard: {
    borderRadius: radii['2xl'],
    padding: 20,
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatarBox: {
    width: 56,
    height: 56,
    borderRadius: radii.xl,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: '700',
  },
  userName: {
    fontFamily: fonts.display,
    fontSize: 20,
    fontWeight: '700',
  },
  userEmail: {
    fontFamily: fonts.sans,
    fontSize: 13,
    marginTop: 2,
  },
  heroEditBtn: {
    width: 38,
    height: 38,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 18,
  },
  statBox: {
    flex: 1,
    minWidth: 0,
    borderRadius: radii.md,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  statValue: {
    fontFamily: fonts.display,
    fontSize: 15,
    fontWeight: '700',
  },
  statLabel: {
    fontFamily: fonts.sans,
    fontSize: 11,
    marginTop: 2,
  },
  listCard: {
    overflow: 'hidden',
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  settingIconBox: {
    width: 36,
    height: 36,
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingLabel: {
    flex: 1,
    minWidth: 90,
    fontFamily: fonts.sansSemiBold,
    fontSize: 13.5,
    fontWeight: '600',
  },
  settingValue: {
    flexShrink: 1,
    maxWidth: '42%',
    textAlign: 'right',
    fontFamily: fonts.sans,
    fontSize: 12,
  },
  storeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: 18,
  },
  storeBannerTitle: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 15,
    fontWeight: '600',
  },
  storeBannerSub: {
    fontFamily: fonts.sans,
    fontSize: 12.5,
    marginTop: 2,
  },
  adminHint: {
    fontFamily: fonts.sans,
    fontSize: 12,
    textAlign: 'center',
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingVertical: 13,
  },
  logoutText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 14,
    fontWeight: '600',
  },
  dangerCard: {
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  dangerTitle: {
    fontFamily: fonts.display,
    fontSize: 15,
    fontWeight: '700',
  },
  dangerDesc: {
    fontFamily: fonts.sans,
    fontSize: 12.5,
    lineHeight: 18,
  },
  dangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: radii.md,
    borderWidth: 1,
    paddingVertical: 11,
  },
  dangerBtnText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13.5,
    fontWeight: '600',
  },
  dangerBtnSolid: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: radii.md,
    paddingVertical: 12,
  },
  dangerBtnSolidText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalBox: {
    width: '100%',
    maxWidth: 420,
    borderRadius: radii.xl,
    borderWidth: 1,
    padding: 20,
    gap: 12,
  },
  modalTitle: {
    fontFamily: fonts.display,
    fontSize: 18,
    fontWeight: '700',
  },
  modalDesc: {
    fontFamily: fonts.sans,
    fontSize: 13,
    lineHeight: 19,
  },
  modalInput: {
    borderWidth: 1,
    borderRadius: radii.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontFamily: fonts.sans,
    fontSize: 14,
  },
  modalError: {
    fontFamily: fonts.sans,
    fontSize: 12.5,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  modalCancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    borderWidth: 1,
    paddingVertical: 11,
  },
  modalCancelText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 14,
    fontWeight: '600',
  },
  modalConfirmBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.md,
    paddingVertical: 11,
  },
  modalConfirmText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 14,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});

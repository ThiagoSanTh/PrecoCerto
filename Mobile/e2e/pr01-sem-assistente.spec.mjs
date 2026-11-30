import { test, expect } from '@playwright/test';

function tokenDeTeste() {
  const parte = (valor) => Buffer.from(JSON.stringify(valor)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 60 * 60;
  return `${parte({ alg: 'none', typ: 'JWT' })}.${parte({ sub: 'user-1', exp })}.assinatura`;
}

async function prepararSessaoEApi(page, { tipo = 'cliente', userMode = 'user', comLoja = false } = {}) {
  const lojaId = '11111111-1111-1111-1111-111111111111';
  await page.addInitScript(
    ({ token, session, mode }) => {
      sessionStorage.setItem('@auth_token', token);
      localStorage.setItem('@session', JSON.stringify(session));
      localStorage.setItem('@userMode', mode);
      localStorage.setItem('@sw-migration-v3', 'done');
    },
    {
      token: tokenDeTeste(),
      mode: userMode,
      session: {
        tipo,
        perfil: {
          id: 'user-1',
          codigoPublico: 'cli-1',
          nomeUsuario: 'Thiago',
          email: 'cliente@empresa.com',
          ...(comLoja ? { lojaId, lojas: [{ id: lojaId, nomeFantasia: 'Mercado Central' }] } : {}),
        },
        ...(comLoja ? { lojaId, loja: { id: lojaId, nomeFantasia: 'Mercado Central' } } : {}),
      },
    }
  );

  await page.route('**/api/**', async (route) => {
    const url = route.request().url();
    if (/\/Auth\/me$/i.test(url)) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tipo,
          perfil: {
            id: 'user-1',
            codigoPublico: 'cli-1',
            nomeUsuario: 'Thiago',
            email: 'cliente@empresa.com',
            ...(comLoja ? { lojaId } : {}),
          },
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [], totalCount: 0 }),
    });
  });
}

test('navegação principal de Cliente e Login não exibem Assistente IA nem texto promocional de IA', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByText(/Assistente com IA que monta sua lista/i)).toHaveCount(0);

  await prepararSessaoEApi(page, { tipo: 'cliente', userMode: 'user' });
  await page.goto('/');
  await expect(page.getByText('Buscar').first()).toBeVisible();
  await expect(page.getByText(/^Assistente IA$/i)).toHaveCount(0);

  await page.goto('/ia');
  await expect(page.getByText(/não encontrada|404|Voltar/i).first()).toBeVisible();
});

test('navegação principal de Lojista não exibe tab Assistente IA nem botão Analisar com IA', async ({ page }) => {
  await prepararSessaoEApi(page, { tipo: 'vendedor', userMode: 'store', comLoja: true });
  await page.goto('/painel');
  await expect(page.getByText(/^Assistente IA$/i)).toHaveCount(0);
  await expect(page.getByText(/Analisar com IA/i)).toHaveCount(0);
  await expect(page.getByText(/INSIGHTS DA IA/i)).toHaveCount(0);
});

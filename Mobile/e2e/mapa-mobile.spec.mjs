import { test, expect } from '@playwright/test';

const PRODUTOS_MOCK = [
  {
    id: 'prod-1',
    nome: 'Blusa de malha',
    preco: 69.9,
    disponivel: true,
    lojaId: 'loja-1',
    lojaNome: 'Ohana Moda Feminina',
    lojaCodigoPublico: 'ohana-1',
    latitudeLoja: -22.8935,
    longitudeLoja: -42.4675,
  },
  {
    id: 'prod-2',
    nome: 'Café Torrado 500g',
    preco: 18.5,
    disponivel: true,
    lojaId: 'loja-2',
    lojaNome: 'Mercado Bacaxá',
    lojaCodigoPublico: 'merc-2',
    latitudeLoja: -22.8952,
    longitudeLoja: -42.4691,
  },
];

const LOJAS_MOCK = [
  {
    id: 'loja-1',
    nomeFantasia: 'Ohana Moda Feminina',
    codigoPublico: 'ohana-1',
    latitude: -22.8935,
    longitude: -42.4675,
    endereco: {
      logradouro: 'Rua Professor Souza',
      numero: '100',
      bairro: 'Bacaxá',
      cidade: 'Saquarema',
      uf: 'RJ',
    },
  },
  {
    id: 'loja-2',
    nomeFantasia: 'Mercado Bacaxá',
    codigoPublico: 'merc-2',
    latitude: -22.8952,
    longitude: -42.4691,
    endereco: {
      logradouro: 'Rua Alfredo Menezes',
      numero: '45',
      bairro: 'Bacaxá',
      cidade: 'Saquarema',
      uf: 'RJ',
    },
  },
];

async function prepararMockMapa(page) {
  await page.addInitScript(() => {
    localStorage.setItem('@theme', 'dark');
    localStorage.setItem('@sw-migration-v3', 'done');
  });

  await page.route('**/*', async (route) => {
    const url = route.request().url();

    if (url.includes('open-meteo.com')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          current: {
            temperature_2m: 27,
            apparent_temperature: 29,
            weather_code: 61,
          },
          daily: {
            temperature_2m_min: [22],
            temperature_2m_max: [29],
          },
        }),
      });
      return;
    }

    if (url.includes('nominatim.openstreetmap.org')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          address: { town: 'Saquarema', state_code: 'RJ' },
        }),
      });
      return;
    }

    if (!url.includes('/api/')) {
      await route.continue();
      return;
    }

    const path = new URL(url).pathname;

    if (path.includes('/Lojas/mapa') || path.endsWith('/Lojas')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(LOJAS_MOCK),
      });
      return;
    }

    if (path.includes('/Produtos') || path.includes('/Ofertas') || path.includes('/Feed')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          items: PRODUTOS_MOCK,
          page: 1,
          pageSize: 20,
          total: PRODUTOS_MOCK.length,
          hasNext: false,
        }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: [], page: 1, pageSize: 20, total: 0, hasNext: false }),
    });
  });
}

test('modo mapa mobile ocupa o background inteiro, oculta categorias e usa overlays compactos', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await prepararMockMapa(page);
  await page.goto('/');

  // Na lista, categorias continuam visíveis
  await expect(page.getByRole('button', { name: 'Café', exact: true })).toBeVisible();

  // Alterna para Mapa
  await page.getByRole('button', { name: 'Mapa', exact: true }).click();

  // 1. Categorias retiradas no modo Mapa
  await expect(page.getByRole('button', { name: 'Café', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Arroz', exact: true })).toHaveCount(0);

  // 2. O iframe do mapa ocupa o background da tela (> 90% da altura da viewport)
  const iframeMapa = page.locator('iframe[title="Mapa"]').first();
  await expect(iframeMapa).toBeVisible();
  const mapBox = await iframeMapa.boundingBox();
  expect(mapBox).not.toBeNull();
  expect(mapBox.y).toBeLessThanOrEqual(20);
  expect(mapBox.height).toBeGreaterThanOrEqual(844 * 0.9);

  // 3. Card flutuante da loja fica compacto (altura <= 155px) e acima da barra inferior
  const storeTitle = page.getByText('Mercado Bacaxá').first();
  await expect(storeTitle).toBeVisible();
  const rotaBtn = page.getByRole('button', { name: 'Como chegar' });
  await expect(rotaBtn).toBeVisible();

  const cardBox = await page.evaluate(() => {
    const el = Array.from(document.querySelectorAll('*')).find(
      (node) => node.textContent?.trim() === 'Mercado Bacaxá'
    );
    let curr = el;
    while (curr && curr.parentElement) {
      const style = window.getComputedStyle(curr);
      if (style.position === 'absolute' && curr.getBoundingClientRect().width > 250) {
        const r = curr.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, height: r.height };
      }
      curr = curr.parentElement;
    }
    return null;
  });

  expect(cardBox).not.toBeNull();
  expect(cardBox.height).toBeLessThanOrEqual(155);
  expect(cardBox.bottom).toBeLessThanOrEqual(770);
});

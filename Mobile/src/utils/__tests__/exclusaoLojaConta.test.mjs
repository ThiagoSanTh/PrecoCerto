import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(__dirname, '../..');

test('lojaService e clienteService expõem endpoints de exclusão com senhaAtual', () => {
  const lojaService = fs.readFileSync(path.join(srcRoot, 'services/lojaService.js'), 'utf8');
  const clienteService = fs.readFileSync(path.join(srcRoot, 'services/clienteService.js'), 'utf8');

  assert.match(lojaService, /export async function excluirLoja\(id,\s*senhaAtual\)/);
  assert.match(lojaService, /api\.post\(`\/Lojas\/\$\{encodeURIComponent\(String\(id\)\)\}\/excluir`,\s*\{\s*senhaAtual\s*\}\)/);
  assert.match(lojaService, /invalidarLojasCache\(\)/);

  assert.match(clienteService, /export async function excluirConta\(senhaAtual\)/);
  assert.match(clienteService, /api\.post\('\/Clientes\/me\/excluir',\s*\{\s*senhaAtual\s*\}\)/);
});

test('ProfileScreen exibe Zona de perigo com exclusão de loja (dono) e conta, modal de senha e logout imediato', () => {
  const profile = fs.readFileSync(path.join(srcRoot, 'screens/user/ProfileScreen.js'), 'utf8');

  assert.match(profile, /Zona de perigo/);
  assert.match(profile, /Excluir minha loja/);
  assert.match(profile, /Excluir minha conta/);
  assert.match(profile, /Number\(perfil\?\.papel\)\s*===\s*2/);
  assert.match(profile, /secureTextEntry/);
  assert.match(profile, /await excluirLoja\(perfil\.lojaId,\s*senhaConfirmacao\)/);
  assert.match(profile, /await excluirConta\(senhaConfirmacao\)/);
  assert.match(profile, /await handleLogout\(\)/);
});

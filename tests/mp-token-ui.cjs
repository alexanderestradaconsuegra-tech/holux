// Prueba de Ajustes → Delivery: el token de MercadoPago se guarda por save_restaurant_mp_token, nunca en el PATCH.
// Uso: VITE_FORCE_VIEW=admin npx vite --port 5198 --host 127.0.0.1 &  node tests/mp-token-ui.cjs
const { chromium } = require('playwright');
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
const JWT = `${b64({ alg: 'HS256' })}.${b64({ iss: 'supabase', role: 'authenticated', app_metadata: { restaurant_id: 'demo', role: 'admin' }, exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
const json = (r, b, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
let ok = 0, bad = 0; const check = (n, c) => { c ? ok++ : bad++; console.log((c ? '  ok  ' : '  FALLA ') + n); };
(async () => {
  const br = await chromium.launch(); const page = await br.newPage({ viewport: { width: 1280, height: 1100 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  const calls = []; let hasToken = false;
  await page.route('**/*.supabase.co/**', async (route) => {
    const req = route.request(), url = req.url(), m = req.method(); const body = req.postData();
    if (url.includes('/auth/v1/token')) return json(route, { access_token: JWT, refresh_token: 'r', expires_in: 3600, user: { email: 'dueno@resto.cl', app_metadata: { restaurant_id: 'demo', role: 'admin' } } });
    if (url.includes('/functions/v1/')) return json(route, {}, 404);
    if (url.includes('/rpc/access_state')) return json(route, [{ state: 'active', subscription_status: null, plan: null, days_left: 0 }]);
    if (url.includes('/rpc/restaurant_has_mp_token')) return json(route, hasToken);
    if (url.includes('/rpc/save_restaurant_mp_token')) { calls.push(['rpc', JSON.parse(body)]); hasToken = true; return route.fulfill({ status: 204, body: '' }); }
    if (url.includes('/rpc/restaurant_public')) return json(route, [{ name: 'Demo' }]);
    if (url.includes('/rpc/')) return json(route, []);
    if (url.includes('/rest/v1/restaurants') && m === 'PATCH') { calls.push(['patch', JSON.parse(body)]); return route.fulfill({ status: 204, body: '' }); }
    if (url.includes('/rest/v1/restaurants')) return json(route, [{ name: 'Demo', settings: { delivery: { enabled: true, fee: 3000, min_order: 8000 } }, email_verified_at: '2026-01-01T00:00:00Z', activated_at: '2026-01-01T00:00:00Z' }]);
    return json(route, []);
  });
  await page.route(/fonts\.g|unsplash|n8n-n8n/, (r) => r.abort());
  await page.goto('http://127.0.0.1:5198/'); await page.getByText('Administrador').first().click();
  await page.fill('#login-email', 'dueno@resto.cl'); await page.fill('#login-pass', 'x'.repeat(12)); await page.getByRole('button', { name: 'Ingresar' }).click();
  await page.waitForTimeout(1500);
  await page.locator('button:visible', { hasText: /Configuraci|Ajustes/ }).first().click();
  const campo = page.locator('input[placeholder^="Déjalo vacío"]'); await campo.waitFor(); await campo.scrollIntoViewIfNeeded();
  check('sin token guardado muestra "Falta el token"', await page.getByText('Falta el token').count() === 1);
  await campo.fill('TEST-1234567890-abcdefghij-token-de-prueba');
  await page.getByRole('button', { name: /Guardar y publicar/ }).click(); await page.waitForTimeout(1200);
  const patch = calls.find((c) => c[0] === 'patch'), rpc = calls.find((c) => c[0] === 'rpc');
  check('el PATCH de ajustes NO lleva el token', patch && !JSON.stringify(patch[1]).includes('mp_access_token') && !JSON.stringify(patch[1]).includes('TEST-1234'));
  check('el token viaja por save_restaurant_mp_token', rpc && rpc[1].p_token === 'TEST-1234567890-abcdefghij-token-de-prueba');
  check('después muestra "✓ Token guardado"', await page.getByText('✓ Token guardado').count() === 1);
  check('el campo queda vacío (no muestra el token)', (await campo.inputValue()) === '');
  check('se ve "Ajustes guardados"', (await page.locator('.badge.green:has-text("Guardado"), .badge.green:has-text("guardad")').count()) >= 1);
  console.log(`\n${ok}/${ok + bad}`); await br.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message.slice(0, 400)); process.exit(1); });

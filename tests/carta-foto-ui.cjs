// Carta con foto, con la IA y la base simuladas.
// Uso: VITE_FORCE_VIEW=admin npx vite --port 5198 --host 127.0.0.1 &   OUT=/tmp/carta node tests/carta-foto-ui.cjs
const { chromium } = require('playwright');
const OUT = process.env.OUT; require('fs').mkdirSync(OUT, { recursive: true });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT = `${b64({ alg: 'HS256' })}.${b64({ role: 'authenticated', app_metadata: { restaurant_id: 'r1', role: 'admin' }, exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
const json = (r, b, s = 200) => r.fulfill({ status: s, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: JSON.stringify(b) });
const D = (categoria, nombre, precio, descripcion = '', revisar = false) => ({ categoria, nombre, descripcion, precio, revisar });
const P1 = [D('Entradas', 'Empanada de pino', 4500, 'Horneada, con pebre'), D('Entradas', 'Machas a la parmesana', 11900, '', true), D('Fondos', 'Lomo a lo pobre', 15900, 'Con papas, huevo y cebolla'), D('Fondos', 'Pesca del día', null, '', true)];
const P2 = [D('Fondos', 'Lomo a lo pobre', 15900), D('Fondos', 'Pastel de choclo', 13900), D('Bebidas', 'Pisco sour (simple)', 5500), D('Bebidas', 'Pisco sour (doble)', 8500)];
let ok = 0, bad = 0; const check = (n, c) => { c ? ok++ : bad++; console.log((c ? '  ok  ' : '  FALLA ') + n); };
const br = {};
async function run(name, { menu = [], ia = [], failSave = false, completo = true, viewport = { width: 1280, height: 1000 } }, fn) {
  console.log('\n# ' + name); const page = await br.b.newPage({ viewport, deviceScaleFactor: 2 }); const calls = { ia: [], save: [] }; let i = 0;
  page.on('pageerror', (e) => check('sin errores de página: ' + e.message, false)); page.on('dialog', (d) => { calls.dialog = d.message(); d.accept(); });
  await page.route('**/*.supabase.co/**', (route) => {
    const q = route.request(), u = q.url(), m = q.method();
    if (u.includes('/auth/v1/token')) return json(route, { access_token: JWT, refresh_token: 'r', expires_in: 3600, user: { email: 'a@b.cl', app_metadata: { restaurant_id: 'r1', role: 'admin' } } });
    if (u.includes('/rpc/access_state')) return json(route, [{ state: 'active' }]);
    if (u.includes('/menu_items') && m === 'POST') { const b = JSON.parse(q.postData()); calls.save.push(b); if (failSave) return json(route, { message: 'Sin conexión con la base' }, 500); menu.push(...b); return json(route, b, 201); }
    if (u.includes('/menu_items')) return json(route, menu);
    if (u.includes('/rest/v1/restaurants')) return json(route, [{ name: 'Mi local', settings: { delivery: { enabled: completo } }, email_verified_at: '2026-01-01', activated_at: '2026-01-01' }]);
    return json(route, []);
  });
  await page.route(/fonts\.g|unsplash/, (r) => r.abort());
  await page.route('**/webhook/**', async (r) => {
    if (r.request().method() === 'OPTIONS') return json(r, {});
    if (!r.request().url().endsWith('/menu-from-photo')) return json(r, {});
    calls.ia.push(JSON.parse(r.request().postData())); const a = ia[Math.min(i++, ia.length - 1)]; await new Promise((s) => setTimeout(s, 500));
    return Array.isArray(a) ? json(r, { ok: true, platos: a }) : json(r, { ok: false, error: a.error }, a.http);
  });
  await page.goto('http://127.0.0.1:5198/'); await page.getByText('Administrador').first().click();
  await page.fill('#login-email', 'a@b.cl'); await page.fill('#login-pass', 'x'.repeat(12)); await page.getByRole('button', { name: 'Ingresar' }).click(); await page.waitForTimeout(1500);
  await fn(page, calls); await page.close();
}
const names = (p) => p.locator('.ci-row input[aria-label="Plato"]').evaluateAll((l) => l.map((x) => x.value));
(async () => {
  br.b = await chromium.launch();
  const pg = await br.b.newPage({ viewport: { width: 900, height: 1200 }, deviceScaleFactor: 4 });
  await pg.setContent('<body style="font:28px serif;padding:60px;background:#f4ead6"><h1>La Picá</h1><h2>ENTRADAS</h2><p>Empanada de pino ... $4.500</p><h2>FONDOS</h2><p>LOMO A LO POBRE ... 15.900.-</p></body>');
  const foto = await pg.screenshot({ type: 'png' }); await pg.close();
  const F = (n) => ({ name: n, mimeType: 'image/png', buffer: foto });

  await run('restaurante nuevo, dos páginas', { ia: [P1, P2] }, async (p, c) => {
    check('Resumen invita a cargar la carta', await p.getByRole('button', { name: 'Cargar mi carta' }).isVisible()); await p.screenshot({ path: `${OUT}/0-resumen.png` });
    await p.getByRole('button', { name: 'Cargar mi carta' }).click(); await p.waitForSelector('.ci-drop'); await p.screenshot({ path: `${OUT}/1-inicio.png` });
    await p.locator('.ci-drop input').setInputFiles([F('a.png'), F('b.png')]);
    await p.getByRole('button', { name: 'Leer 2 páginas' }).click(); await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/2-leyendo.png` });
    await p.waitForSelector('text=Revisa tu carta'); await p.screenshot({ path: `${OUT}/3-revisar.png` });
    check('manda JPEG achicado, una página por pedido, con la sesión', c.ia.length === 2 && c.ia.every((x) => x.image.media_type === 'image/jpeg' && x.image.data.startsWith('/9j/') && x.access_token));
    const dim = await p.evaluate(async (d) => { const b = await createImageBitmap(await (await fetch('data:image/jpeg;base64,' + d)).blob()); return Math.max(b.width, b.height); }, c.ia[0].image.data);
    check('lado mayor 2400', dim === 2400);
    check('la segunda página sabe en qué categoría iba', c.ia[1].categorias.at(-1) === 'Fondos');
    check('el repetido entre páginas queda desmarcado', await p.locator('.ci-row.off').count() === 1);
    check('cuenta 6 y avisa 1 sin precio', await p.getByRole('button', { name: 'Agregar 6 platos' }).isVisible() && await p.getByText('1 sin precio no se agregará.').isVisible());
    await p.getByText('Ver solo los 2 por revisar').click(); check('filtra los dudosos', JSON.stringify(await names(p)) === JSON.stringify(['Machas a la parmesana', 'Pesca del día']));
    await p.getByLabel('Precio de Pesca del día').fill('14900'); await p.getByRole('button', { name: 'Está bien' }).first().click();
    if (await p.getByText(/Ver solo/).isVisible()) await p.getByText(/Ver solo/).click();
    await p.getByLabel('Nombre de la categoría').nth(1).fill('Platos de fondo'); await p.getByLabel('Categoría de Pisco sour (doble)').selectOption({ label: 'Entradas' });
    await p.getByRole('button', { name: 'Volver' }).click(); await p.getByRole('button', { name: /Revisar 8/ }).click(); check('volver no pierde las correcciones', await p.getByLabel('Nombre de la categoría').nth(1).inputValue() === 'Platos de fondo');
    await p.getByRole('button', { name: 'Agregar 7 platos' }).click(); await p.waitForSelector('text=Agregamos 7 platos');
    const s = c.save[0]; const g = (n) => s.find((x) => x.name === n);
    check('guarda precio, detalle, categoría y orden', s.length === 7 && g('Pesca del día').price === 14900 && g('Lomo a lo pobre').subtitle.startsWith('Con papas') && g('Pastel de choclo').category === 'Platos de fondo' && g('Pisco sour (doble)').category === 'Entradas' && s.every((x, k) => x.sort_order === k && x.restaurant_id === 'r1'));
    await p.screenshot({ path: `${OUT}/4-listo.png` });
  });
  const ya = [{ id: 'd1', name: 'Lomo a lo Pobre', category: 'FONDOS', price: 12000, sort_order: 4, available: true, visible_client: true }];
  await run('carta existente y una foto que falla', { menu: ya, ia: [{ http: 422, error: 'No pudimos leer esta foto. Prueba con otra, de frente y con buena luz.' }, P2, P1] }, async (p, c) => {
    check('con carta no molesta en Resumen', !(await p.getByRole('button', { name: 'Cargar mi carta' }).isVisible()));
    await p.locator('button:visible', { hasText: /^\s*(Carta|Menú|Carta \/ menú)\s*$/i }).first().click(); await p.getByRole('button', { name: 'Cargar con foto' }).click();
    await p.locator('.ci-drop input').setInputFiles([F('a.png'), F('b.png')]); await p.getByRole('button', { name: 'Leer 2 páginas' }).click();
    await p.waitForSelector('button:has-text("Reintentar")'); check('la otra página se salva', await p.getByRole('button', { name: 'Revisar 4 platos' }).isVisible() && await p.getByText('No pudimos leer esta foto').isVisible()); await p.screenshot({ path: `${OUT}/5-falla.png` });
    await p.getByRole('button', { name: 'Reintentar' }).click(); await p.waitForSelector('text=Revisa tu carta');
    check('reintenta solo la que falló', c.ia.length === 3); check('no duplica lo que ya está en la carta', await p.getByText('Ya está en tu carta').count() === 2);
    check('usa el nombre de categoría que ya tenía', (await p.getByLabel('Nombre de la categoría').evaluateAll((l) => l.map((x) => x.value))).includes('FONDOS'));
    await p.getByRole('button', { name: /^Agregar \d/ }).click(); await p.waitForSelector('text=Agregamos'); check('lo nuevo queda después de lo que había', c.save[0][0].sort_order === 5);
  });
  await run('sin clave de IA: se puede pegar texto', { ia: [{ http: 503, error: 'La lectura con foto no está disponible en este momento. Puedes pegar tu carta como texto.' }], failSave: true }, async (p, c) => {
    await p.getByRole('button', { name: 'Cargar mi carta' }).click(); await p.locator('.ci-drop input').setInputFiles([F('a.png'), F('b.png')]); await p.getByRole('button', { name: 'Leer 2 páginas' }).click();
    await p.waitForSelector('text=no está disponible'); await p.waitForTimeout(700); check('no insiste con las demás', c.ia.length === 1);
    await p.getByRole('button', { name: 'Prefiero pegar el texto' }).click(); await p.getByLabel('Texto de tu carta').fill('ENTRADAS\nBurrata $14.500\nPRINCIPALES\nPasta  $14.900'); await p.getByRole('button', { name: 'Analizar' }).click();
    await p.getByRole('button', { name: 'Agregar 2 platos' }).click(); await p.waitForSelector('text=No se pudo guardar'); check('si falla al guardar no pierde la lista', (await names(p)).length === 2);
    await p.getByRole('button', { name: 'Cerrar', exact: true }).click(); check('avisa antes de perder lo leído', /Salir sin guardar/.test(c.dialog || ''));
  });
  await run('plan Básico: solo texto', { completo: false }, async (p, c) => {
    check('no ofrece foto en Resumen', !(await p.getByText('con una foto').count())); await p.getByRole('button', { name: 'Cargar mi carta' }).click(); await p.waitForSelector('textarea');
    check('no hay cómo elegir fotos', await p.locator('.ci-file').count() === 0 && await p.getByText('Con el plan Completo puedes cargarla con una foto.').isVisible()); await p.screenshot({ path: `${OUT}/9-basico.png` });
    await p.getByLabel('Texto de tu carta').fill('ENTRADAS\nBurrata $14.500'); await p.getByRole('button', { name: 'Analizar' }).click(); await p.getByRole('button', { name: 'Agregar 1 plato' }).click(); await p.waitForSelector('text=Agregamos 1 plato'); check('pegar texto sigue funcionando y no usa IA', c.save.length === 1 && c.ia.length === 0);
  });
  await run('celular', { ia: [P1] , viewport: { width: 390, height: 844 } }, async (p) => {
    await p.getByRole('button', { name: 'Cargar mi carta' }).click(); await p.waitForSelector('.ci-drop'); await p.screenshot({ path: `${OUT}/6-movil-inicio.png` });
    await p.locator('.ci-drop input').setInputFiles([F('a.png')]); await p.getByRole('button', { name: 'Leer mi carta' }).click(); await p.waitForSelector('text=Revisa tu carta');
    check('sin scroll horizontal', !(await p.evaluate(() => { const m = document.querySelector('.modal'); return m.scrollWidth > m.clientWidth || document.documentElement.scrollWidth > innerWidth; })));
    await p.screenshot({ path: `${OUT}/7-movil-revisar.png` }); await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); await p.screenshot({ path: `${OUT}/8-movil-claro.png` });
  });
  await br.b.close(); console.log(`\n${ok}/${ok + bad}`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message.slice(0, 900)); process.exit(1); });

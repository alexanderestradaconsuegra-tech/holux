// Pantalla Ganancias con la base simulada.
// Uso: VITE_FORCE_VIEW=admin npx vite --port 5198 --host 127.0.0.1 &   OUT=/tmp/ganancias node tests/ganancias-ui.cjs
const { chromium } = require('playwright');
const OUT = process.env.OUT; require('fs').mkdirSync(OUT, { recursive: true });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const JWT = `${b64({ alg: 'HS256' })}.${b64({ role: 'authenticated', app_metadata: { restaurant_id: 'demo', role: 'admin' }, exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`;
const json = (r, b, s = 200) => r.fulfill({ status: s, contentType: 'application/json', body: JSON.stringify(b) });
const D = [['d4','Lomo a lo pobre','Principales',15900,137,7900],['d6','Pastel de choclo','Principales',13900,82,3900],['d1','Ceviche de reineta','Entradas',9900,92,3200],['b1','Pisco sour','Bebidas',6900,105,1500],['b2','Cerveza artesanal','Bebidas',5900,117,2900],['d7','Risotto de camarones','Principales',16900,33,5200],['d5','Congrio frito','Principales',17900,31,9800],['d2','Empanada de pino','Entradas',4500,123,1900],['d3','Machas a la parmesana','Entradas',11900,22,4300],['b3','Limonada de menta','Bebidas',5500,38,800],['d8','Mote con huesillo','Postres',4900,31,900],['d9','Leche asada','Postres',5500,62,null]];
const mk = (costs = true) => D.map(([id, name, category, price, sold, cost]) => ({ id, name, category, price, sold, revenue: price * sold, cost: costs ? cost : null, tags: [] }));
let ok = 0, bad = 0; const check = (n, c) => { c ? ok++ : bad++; console.log((c ? '  ok  ' : '  FALLA ') + n); };
async function run(name, db, fn, viewport = { width: 1280, height: 1000 }) {
  console.log('\n# ' + name);
  const br = await chromium.launch(); const page = await br.newPage({ viewport, deviceScaleFactor: 2 }); const calls = [];
  page.on('pageerror', (e) => check('sin errores de página: ' + e.message, false));
  await page.route('**/*.supabase.co/**', (route) => {
    const q = route.request(), u = q.url(), m = q.method(), b = q.postData() ? JSON.parse(q.postData()) : null;
    if (u.includes('/auth/v1/token')) return json(route, { access_token: JWT, refresh_token: 'r', expires_in: 3600, user: { email: 'a@b.cl', app_metadata: { restaurant_id: 'demo', role: 'admin' } } });
    if (u.includes('/rpc/access_state')) return json(route, [{ state: 'active' }]);
    if (u.includes('/rpc/dish_profit')) { calls.push(['profit', b]); return json(route, db.map((d) => ({ menu_item_id: d.id, dish_name: d.name, category: d.category, price: d.price, tags: d.tags, available: true, sold: d.sold, revenue: d.revenue, cost: d.cost, cost_source: d.cost ? 'manual' : null }))); }
    if (u.includes('/rpc/save_dish_cost')) { calls.push(['cost', b]); db.find((d) => d.id === b.p_menu_item_id).cost = b.p_cost; return route.fulfill({ status: 204, body: '' }); }
    if (u.includes('/rpc/')) return json(route, []);
    if (u.includes('/menu_items') && m === 'PATCH') { calls.push(['patch', u, b]); const d = db.find((x) => u.includes('eq.' + x.id)); if (db.fail) return json(route, { message: 'Sin conexión con la base' }, 500); d.price = b.price; d.tags = b.tags; return json(route, [b]); }
    if (u.includes('/menu_items')) return json(route, db.map((d) => ({ id: d.id, name: d.name, category: d.category, price: d.price, tags: d.tags, available: true, visible_client: true, allergens: ['Huevo'], description: 'detalle' })));
    if (u.includes('/rest/v1/restaurants')) return json(route, [{ name: 'Demo', settings: {}, email_verified_at: '2026-01-01', activated_at: '2026-01-01' }]);
    return json(route, []);
  });
  await page.route(/fonts\.g|unsplash|n8n-n8n/, (r) => r.abort());
  await page.goto('http://127.0.0.1:5198/'); await page.getByText('Administrador').first().click();
  await page.fill('#login-email', 'a@b.cl'); await page.fill('#login-pass', 'x'.repeat(12)); await page.getByRole('button', { name: 'Ingresar' }).click(); await page.waitForTimeout(1500);
  await fn(page, calls, db); await br.close();
}
const open = async (p) => { await p.locator('button:visible', { hasText: /^\s*Ganancias\s*$/ }).first().click(); await p.waitForSelector('text=Lo que de verdad ganas'); await p.waitForTimeout(400); };
const text = (p) => p.locator('.main, main').first().innerText();
(async () => {
  await run('dueño con costos cargados', mk(), async (p, calls, db) => {
    check('Resumen avisa cuánto podría ganar', /puede dejarte unos \$208\.000 más al mes/.test(await text(p)));
    await p.screenshot({ path: `${OUT}/0-resumen.png` });
    await p.getByRole('button', { name: 'Ver cuáles' }).click(); await p.waitForSelector('text=Lo que de verdad ganas'); await p.waitForTimeout(500);
    let t = await text(p);
    check('ganancia y oportunidad', t.includes('$3.610.666') && t.includes('+$208.000'));
    check('pide el costo del único plato que falta', (await p.locator('.gn-cost').count()) === 1 && t.includes('Leche asada'));
    await p.screenshot({ path: `${OUT}/1-ganancias.png`, fullPage: true });
    await p.getByRole('button', { name: 'Cambiar a $17.100' }).click();
    check('pide confirmar antes de tocar el precio', !calls.some((c) => c[0] === 'patch'));
    await p.getByRole('button', { name: 'Sí, $17.100' }).click(); await p.waitForTimeout(700);
    const c = calls.find((x) => x[0] === 'patch');
    check('cambia solo el precio y conserva alérgenos y detalle', c && c[1].includes('eq.d4') && c[2].price === 17100 && c[2].allergens[0] === 'Huevo' && c[2].description === 'detalle');
    check('confirma el cambio', (await text(p)).includes('Lomo a lo pobre ahora cuesta $17.100'));
    await p.getByRole('button', { name: 'Destacar en la carta' }).first().click(); await p.waitForTimeout(700);
    check('destacar agrega la etiqueta Recomendado', calls.filter((x) => x[0] === 'patch').at(-1)[2].tags.includes('Recomendado'));
    await p.getByLabel('Editar costo de Pisco sour').click(); await p.locator('#c-b1').fill('1800'); await p.locator('form:has(#c-b1) button').click(); await p.waitForTimeout(500);
    check('editar un costo lo guarda', calls.some((x) => x[0] === 'cost' && x[1].p_menu_item_id === 'b1' && x[1].p_cost === 1800));
    await p.getByRole('button', { name: '7 días' }).click(); await p.waitForTimeout(400);
    check('cambiar período consulta 7 días', calls.filter((x) => x[0] === 'profit').at(-1)[1].p_days === 7);
  });
  await run('restaurante nuevo, sin ningún costo', mk(false), async (p, calls) => {
    check('sin costos no promete plata en Resumen', !(await text(p)).includes('puede dejarte'));
    await open(p); const t = await text(p);
    check('pide los costos partiendo por lo más vendido', t.includes('dos minutos') && (await p.locator('.gn-cost').count()) === 5 && (await p.locator('.gn-cost b').first().innerText()) === 'Lomo a lo pobre');
    await p.screenshot({ path: `${OUT}/2-nuevo.png` });
    await p.locator('#c-d4').fill('0'); await p.locator('form:has(#c-d4) button').click();
    check('rechaza un costo en cero', !calls.some((x) => x[0] === 'cost'));
    await p.locator('#c-d4').fill('7900'); await p.locator('form:has(#c-d4) button').click(); await p.waitForTimeout(500);
    check('con el primer costo ya calcula', /después de IVA/.test(await text(p)));
  });
  const f = mk(); f.fail = true;
  await run('si falla el cambio de precio', f, async (p) => {
    await open(p); await p.getByRole('button', { name: 'Cambiar a $17.100' }).click(); await p.getByRole('button', { name: 'Sí, $17.100' }).click(); await p.waitForTimeout(600);
    const t = await text(p); check('muestra el error y no dice que cambió', t.includes('Sin conexión con la base') && !t.includes('ahora cuesta'));
  });
  await run('celular', mk(), async (p) => {
    await open(p); check('sin scroll horizontal', !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
    await p.screenshot({ path: `${OUT}/3-movil.png` });
    await p.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); await p.screenshot({ path: `${OUT}/4-movil-claro.png` });
  }, { width: 390, height: 844 });
  console.log(`\n${ok}/${ok + bad}`); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('ERR', e.message.slice(0, 500)); process.exit(1); });

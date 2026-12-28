// node n8n/tests/holu-carta-foto.test.cjs — permisos, tope, y qué pasa con cada respuesta de la IA.
const fs = require('fs'); const path = require('path'); const assert = require('assert');
const AF = Object.getPrototypeOf(async function () {}).constructor;
const code = fs.readFileSync(path.join(__dirname, '..', 'holu-carta-foto.code.js'), 'utf8').replace('setTimeout(s, 3000)', 'setTimeout(s, 1)');
const dueno = { id: 'u1', app_metadata: { role: 'admin', restaurant_id: 'r1' } };
const ok = (platos, extra = {}) => ({ statusCode: 200, body: { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: JSON.stringify({ es_carta: true, platos, ...extra }) }] } });
const P = (o) => ({ categoria: 'Fondos', nombre: 'Lomo', descripcion: '', precio: 12900, revisar: false, ...o });
const run = async ({ user = dueno, ai = [ok([P()])], claim = 7, key = 'k', body = {} } = {}) => {
  const calls = []; let i = 0;
  const httpRequest = async (o) => {
    calls.push(o);
    if (o.url.includes('/auth/')) return { statusCode: user ? 200 : 401, body: user || {} };
    if (o.url.includes('claim_menu')) return { statusCode: 200, body: claim };
    if (o.url.includes('release_menu')) return { statusCode: 204, body: '' };
    const a = ai[Math.min(i++, ai.length - 1)]; if (a instanceof Error) throw a; return a;
  };
  const r = await new AF('$input', '$env', code).call({ helpers: { httpRequest } },
    { first: () => ({ json: { body: { access_token: 'x'.repeat(30), image: { media_type: 'image/jpeg', data: 'A'.repeat(2000) }, ...body } } }) },
    { SUPABASE_SERVICE_ROLE_KEY: 's', ANTHROPIC_API_KEY: key });
  return { ...r[0].json, calls, ia: calls.filter((c) => c.url.includes('anthropic')), libera: calls.some((c) => c.url.includes('release_menu')) };
};
let n = 0, f = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log('  ok  ' + name); } catch (e) { f++; console.log('  FALLA ' + name + ': ' + e.message); } };
(async () => {
  await t('lee una página y devuelve los platos', async () => { const r = await run(); assert.equal(r.http, 200); assert.deepEqual(r.out.platos, [P()]); assert.equal(r.alerta, ''); assert(!r.libera); });
  await t('sin sesión, sesión falsa, camarero o sin restaurante: no llama a la IA', async () => {
    for (const [o, c] of [[{ body: { access_token: '' } }, 401], [{ user: null }, 401], [{ user: { id: 'u', app_metadata: { role: 'waiter', restaurant_id: 'r1' } } }, 403], [{ user: { id: 'u', user_metadata: { role: 'admin', restaurant_id: 'r1' } } }, 403], [{ user: { id: 'u', app_metadata: { role: 'admin' } } }, 403]]) {
      const r = await run(o); assert.equal(r.http, c); assert.equal(r.ia.length, 0);
    }
  });
  await t('el tope se cuenta contra el restaurante de la sesión, no el del cuerpo', async () => { const r = await run({ body: { restaurant_id: 'otro' } }); assert.equal(r.calls.find((c) => c.url.includes('claim')).body.p_restaurant_id, 'r1'); });
  await t('tope alcanzado: no gasta y no avisa como fallo', async () => { const r = await run({ claim: null }); assert.equal(r.http, 429); assert.equal(r.ia.length, 0); assert.equal(r.alerta, ''); });
  await t('plan Básico: no gasta, no avisa y explica por qué, haya o no clave', async () => { for (const key of ['k', '']) { const r = await run({ claim: -1, key }); assert.equal(r.http, 403); assert.equal(r.ia.length, 0); assert.equal(r.alerta, ''); assert(!r.libera); assert.match(r.out.error, /plan Completo/); } });
  await t('archivo que no es foto, vacío o enorme se rechaza', async () => {
    for (const [image, c] of [[{ media_type: 'image/svg+xml', data: 'A'.repeat(2000) }, 400], [{ media_type: 'image/jpeg', data: 'A' }, 400], [{ media_type: 'image/jpeg', data: '<'.repeat(2000) }, 400], [{ media_type: 'image/jpeg', data: 'A'.repeat(6000001) }, 413], [undefined, 400]]) { const r = await run({ body: { image } }); assert.equal(r.http, c); assert.equal(r.calls.length, 0); }
  });
  await t('sin clave de IA: mensaje claro al dueño y aviso por correo', async () => { const r = await run({ key: '' }); assert.equal(r.http, 503); assert.match(r.alerta, /ANTHROPIC_API_KEY/); assert.doesNotMatch(r.out.error, /ANTHROPIC/); });
  await t('clave mala o sin saldo: avisa y no descuenta la lectura', async () => { const r = await run({ ai: [{ statusCode: 401, body: { error: { message: 'invalid x-api-key' } } }] }); assert.equal(r.http, 503); assert.match(r.alerta, /401/); assert(r.libera); assert.equal(r.ia.length, 1); assert.doesNotMatch(r.out.error, /api-key/); });
  await t('saturada: reintenta una vez y sigue', async () => { const r = await run({ ai: [{ statusCode: 529, body: {} }, ok([P()])] }); assert.equal(r.http, 200); assert.equal(r.ia.length, 2); });
  await t('formato que no calza: reintenta; si insiste, pide otra foto', async () => { const m = { statusCode: 200, body: { stop_reason: 'schema_enforcement_failed', content: [] } }; assert.equal((await run({ ai: [m, ok([P()])] })).http, 200); const r = await run({ ai: [m] }); assert.equal(r.http, 422); assert.equal(r.ia.length, 2); assert(r.libera); });
  await t('sin respuesta (se corta): no revienta', async () => { const r = await run({ ai: [new Error('timeout')] }); assert.equal(r.http, 503); assert(r.libera); });
  await t('rechazo o respuesta cortada no se importan', async () => { assert.equal((await run({ ai: [{ statusCode: 200, body: { stop_reason: 'refusal', content: [] } }] })).http, 422); assert.match((await run({ ai: [{ statusCode: 200, body: { stop_reason: 'max_tokens', content: [] } }] })).out.error, /demasiados/); });
  await t('foto que no es una carta', async () => { assert.equal((await run({ ai: [ok([], { es_carta: false })] })).http, 422); });
  await t('precio ausente, negativo, absurdo o sospechoso queda para revisar', async () => {
    const r = await run({ ai: [ok([P({ precio: null }), P({ precio: -5 }), P({ precio: 99999999 }), P({ precio: 12 }), P({ nombre: '  ' })])] });
    assert.deepEqual(r.out.platos.map((p) => [p.precio, p.revisar]), [[null, true], [null, true], [null, true], [12, true]]);
  });
  await t('limpia etiquetas y largos', async () => { const p = (await run({ ai: [ok([P({ nombre: '<b>Lomo</b>', descripcion: 'x'.repeat(900) })])] })).out.platos[0]; assert(!/[<>]/.test(p.nombre)); assert.equal(p.descripcion.length, 400); });
  console.log(`\n${n - f}/${n} pruebas pasaron`); process.exit(f ? 1 : 0);
})();

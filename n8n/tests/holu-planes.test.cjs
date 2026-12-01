// node n8n/tests/holu-planes.test.cjs — precios por plan (los fija el servidor) y permisos del cambio de plan.
const fs = require('fs'); const path = require('path'); const assert = require('assert');
const AF = Object.getPrototypeOf(async function () {}).constructor;
const resub = fs.readFileSync(path.join(__dirname, '..', 'holu-resubscribe-prepare.code.js'), 'utf8');
const change = fs.readFileSync(path.join(__dirname, '..', 'holu-plan-change.code.js'), 'utf8').split('// ───────────── Decide Change')[0];

const mundo = (user) => ({ httpRequest: async () => ({ statusCode: user ? 200 : 401, body: user || {} }) });
const run = (code, body, user) => new AF('$input', '$env', code).call(
  { helpers: mundo(user) }, { first: () => ({ json: { body } }) }, { SUPABASE_SERVICE_ROLE_KEY: 'k' });
const dueno = { id: 'u1', email: 'dueno@x.cl', app_metadata: { role: 'admin', restaurant_id: 'r1' } };
const tok = 'x'.repeat(30);

let n = 0, f = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log('  ok  ' + name); } catch (e) { f++; console.log('  FALLA ' + name + ': ' + e.message); } };
(async () => {
  await t('reactivar: Básico cuesta 14.900', async () => { const r = (await run(resub, { access_token: tok, plan: 'basico' }, dueno))[0].json; assert.deepEqual([r.plan, r.amount], ['basico', 14900]); });
  await t('reactivar: Completo cuesta 19.900', async () => { const r = (await run(resub, { access_token: tok, plan: 'completo' }, dueno))[0].json; assert.deepEqual([r.plan, r.amount], ['completo', 19900]); });
  await t('reactivar: sin plan, "pro" o inventado = Básico (nunca más barato ni gratis)', async () => {
    for (const plan of [undefined, 'pro', 'ia', 'gratis', 'completo ', null]) { const r = (await run(resub, { access_token: tok, plan }, dueno))[0].json; assert.deepEqual([r.plan, r.amount], ['basico', 14900]); }
  });
  await t('reactivar: el navegador no puede mandar su propio monto', async () => { const r = (await run(resub, { access_token: tok, plan: 'completo', amount: 1, price: 1 }, dueno))[0].json; assert.equal(r.amount, 19900); });
  await t('reactivar: el restaurante sale de la sesión, no del cuerpo', async () => { await assert.rejects(() => run(resub, { access_token: tok, plan: 'completo', restaurant_id: 'otro' }, dueno), /No autorizado/); });
  await t('cambiar plan: Completo = 19.900 y Básico = 14.900 para el restaurante de la sesión', async () => {
    let r = (await run(change, { access_token: tok, plan: 'completo' }, dueno))[0].json; assert.deepEqual([r.restaurant_id, r.plan, r.amount], ['r1', 'completo', 19900]);
    r = (await run(change, { access_token: tok, plan: 'basico' }, dueno))[0].json; assert.deepEqual([r.plan, r.amount], ['basico', 14900]);
  });
  await t('cambiar plan: plan inválido se rechaza', async () => { for (const plan of [undefined, 'pro', 'gratis']) await assert.rejects(() => run(change, { access_token: tok, plan }, dueno), /Acción no válida/); });
  await t('cambiar plan: sin sesión, sesión falsa o que no es administrador se rechaza', async () => {
    await assert.rejects(() => run(change, { plan: 'completo' }, dueno), /No autorizado/);
    await assert.rejects(() => run(change, { access_token: tok, plan: 'completo' }, null), /No autorizado/);
    await assert.rejects(() => run(change, { access_token: tok, plan: 'completo' }, { id: 'u2', app_metadata: { role: 'camarero', restaurant_id: 'r1' } }), /No autorizado/);
    await assert.rejects(() => run(change, { access_token: tok, plan: 'completo' }, { id: 'u3', app_metadata: { role: 'admin' } }), /No autorizado/);
  });
  console.log(`\n${n - f}/${n} pruebas pasaron`); process.exit(f ? 1 : 0);
})();

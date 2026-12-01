// HOLU - Cambiar de plan (Básico / Completo) — workflow `puJDWZy6yy1z0Gg6`, webhook POST subscription-change-plan.
// Este archivo guarda la lógica de los dos nodos Code; el resto del workflow son nodos HTTP:
//
//   Webhook -> Prepare Plan Change (Code, abajo) -> Get Live Subscription (GET subscriptions?status=eq.authorized)
//           -> Decide Change (Code, abajo) -> IF cambia?
//                 sí -> MP Update Amount (PUT /preapproval/{id}) -> Save Plan Change (rpc change_subscription_plan) -> respuesta
//                 no -> respuesta "ya estabas en ese plan"
//
// Primero se cambia el monto en MercadoPago y recién después el plan en la base: si MercadoPago falla,
// la base no cambia. La base enciende o apaga delivery sola (trigger sync_delivery_with_plan).

// ───────────── Prepare Plan Change ─────────────
// Solo el administrador de ESE restaurante: la sesión se verifica contra Supabase y el
// restaurante sale de app_metadata (solo lo escribe el servidor). El precio lo fija el servidor.
const b = $input.first().json.body ?? $input.first().json;
const token = typeof b.access_token === 'string' ? b.access_token.trim() : '';
if (token.length < 20) throw new Error('No autorizado');

const who = await this.helpers.httpRequest({
  method: 'GET',
  url: 'https://nlwrkumlrudfgsdnhfhw.supabase.co/auth/v1/user',
  headers: { apikey: $env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + token },
  json: true, ignoreHttpStatusErrors: true, returnFullResponse: true,
});
const u = who.body || {};
if (who.statusCode !== 200 || !u.id) throw new Error('No autorizado');
const am = u.app_metadata || {};
if (am.role !== 'admin' || !am.restaurant_id) throw new Error('No autorizado');

// Debe coincidir con holu-resubscribe-prepare.code.js, PLAN_PRICES de admin.jsx y PLANS de landing/.../data.ts.
const PRICES = { basico: 14900, completo: 19900 };
if (!PRICES[b.plan]) throw new Error('Acción no válida');

return [{ json: { restaurant_id: String(am.restaurant_id), plan: b.plan, amount: PRICES[b.plan] } }];

// ───────────── Decide Change ─────────────
// (nodo Code aparte; Get Live Subscription tiene alwaysOutputData para no dejar la petición colgada
// cuando no hay suscripción autorizada)
// const want = $('Prepare Plan Change').first().json;
// const rows = $input.all().map((i) => i.json).flat().filter((r) => r && r.mp_preapproval_id);
// const cur = rows[0];
// if (!cur) throw new Error('No hay una suscripción activa para cambiar');
// return [{ json: { ...want, preapproval_id: cur.mp_preapproval_id, current_plan: cur.plan, change: cur.plan !== want.plan } }];

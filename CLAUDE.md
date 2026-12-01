# HOLU — cómo trabajar en este repo

SaaS multi-tenant para restaurantes sobre Supabase + n8n
(`https://n8n-n8n.fa2cjf.easypanel.host`) + MercadoPago, desplegado en EasyPanel/Docker.
Multi-tenant: cada restaurante es una fila con su propio `mp_access_token` propio (nunca un
token global compartido) y aislamiento por `restaurant_id` vía RLS.

## Alcance del producto (nov. 2026)

- **Plan básico** ($14.900/mes, o $11.900/mes pagando el año: $142.800; el que se vende en `landing/` a cualquier restaurante):
  **Carta QR, Cocina y Administración** (que incluye caja, equipo con PIN, toma de pedidos del
  camarero, venta de mostrador y boleta electrónica). Nada de delivery, agente de WhatsApp ni
  **kiosco** en este plan — fue así a propósito, no es un olvido. El kiosco (`kiosco.jsx`,
  `Dockerfile.kiosco`) sigue en el repo pero ya no se vende ni se menciona en la landing.
- **Delivery y el agente de WhatsApp son exclusivos del plan "A Medida"** (servidor
  dedicado, se cotiza por WhatsApp — ver `ENTERPRISE` en `Landing.tsx`). El código de
  `delivery.jsx`, `Dockerfile.delivery` y los workflows de n8n de delivery siguen en el
  repo y activos en producción — no se borraron, no se venden ni se muestran en la
  landing/admin del plan básico. Si un cliente pide delivery, se le activa manualmente
  desde su panel (`restaurants.settings.delivery.enabled`), eso ya hace aparecer el tab
  "Delivery" en su admin solo.
- Antes de agregar algo al plan básico, preguntate si de verdad es para **todos** los
  restaurantes o si es algo que solo un cliente a medida pediría — si es lo segundo, va
  en `ENTERPRISE`/Settings, no en `PLAN`/`modules`.

## Antes de construir algo nuevo

- Si toca dinero, credenciales o datos de un restaurante ajeno, pregúntate en voz alta:
  "¿esto asume que hay un solo restaurante, o funciona igual con 500?" — el error del
  `MP_ACCESS_TOKEN` compartido salió de no hacerse esa pregunta a tiempo.
- Si vas a tocar el workflow de n8n combinado, **no le pegues nodos nuevos adentro**: hacé un
  workflow separado. Ya hubo un incidente real de nodos de webhook duplicados (mismo path,
  tres veces) que rompió el ruteo silenciosamente.
- Antes de escribir copy nuevo para `landing/`, revisar: español latino neutro (nada de
  voseo argentino — "tú", no "vos"), no nombrar marcas de la competencia, y que el precio
  mostrado coincida con lo que realmente cobra el n8n de suscripciones (son dos cosas
  separadas a propósito, ver el comentario arriba de `PLAN` en `landing/src/components/holu/data.ts`).

## Caja y cobro (nov. 2026)

- `orders.status` es **solo de cocina** (recibido → preparando → servido). Que un
  pedido esté pagado lo dice `orders.paid_at`, nunca `status = 'served'`. Ventas
  (`sales_summary`, `dish_sales`) y la cuenta de la mesa (`recalc_table_bill`)
  leen `paid_at`.
- Todo cobro pasa por el RPC `pay_table_part` (cobrar todo junto también: es
  pagar el saldo completo). Nunca sumes totales de caja en el navegador ni hagas
  PATCH a `cash_sessions` con montos: los totales solo los mueve un cobro dentro
  de la base. Gastos → `add_cash_expense`, cierre → `close_cash_session`.
- Dividir por plato (dic. 2026): `pay_table_items` (qué platos y cuántas unidades; el monto lo calcula la
  base) registra en `table_item_payments` y delega en `pay_table_part`, así que caja, propina, cierre y
  boleta no cambian. No se mezcla con la división por monto en la misma mesa. Una boleta por mesa.
- `p_amount` es consumo; la propina va aparte en `p_tip` y se cobra una sola vez
  por mesa. El efectivo esperado (`cash_session_expected`) es solo efectivo.

## Boleta electrónica (nov. 2026)

- Cada restaurante usa **su propia** clave de Tuu/Haulmer, guardada en Supabase
  Vault (`fiscal_save_config` / `fiscal_get_api_key`, solo `service_role`).
  Nunca la leas ni la escribas desde el navegador ni la pongas en una tabla.
- Al cerrar una mesa `pay_table_part` crea un `table_tickets`; la boleta sale de
  ese ticket vía el webhook `holu-dte` (ver `n8n/README-boleta-electronica.md`).
- En los nodos Code de n8n **`fetch` no existe**: usa `this.helpers.httpRequest`.
- Nunca decidas permisos con `user_metadata` (el usuario lo puede editar). El
  restaurante y el rol de un usuario viven en `app_metadata` (solo lo escribe el
  servidor) y `get_user_restaurant_id()` lee únicamente eso. Todo lugar que cree
  un usuario de Auth (`restaurant-onboard`, `staff-create`, `staff-login`) debe
  fijarlo ahí. Para permisos finos comprueba además la tabla `staff`, como hace
  `holu-dte`.

## Después de terminar un cambio

- Si tocaste una migración SQL con un `check constraint`, revisá los valores permitidos
  ANTES de asumir que un nuevo caso (ej. `source = 'whatsapp'`) va a pasar. Un constraint
  demasiado angosto falla en silencio dentro de un try/catch y el usuario nunca se entera.
- Si tocaste `landing/`, corré `npm run build` y sacá screenshots reales (Playwright) del
  antes/después antes de decir que está listo — no alcanza con que compile.
- Si tocaste un workflow de n8n, avisá qué variables de entorno nuevas necesita EasyPanel
  (nada se hereda solo ahí) y qué nodo webhook expone qué path, para evitar duplicados.
- Ya no hay número de `cachebust` que subir: `COPY . .` invalida el caché cuando cambia
  cualquier archivo y EasyPanel pasa `GIT_SHA` en cada deploy. Si después de un deploy "no se
  ve nada", abre `<dominio del servicio>/version.txt` (hora, vista y commit del build) o mira
  la etiqueta "Versión" (panel: abajo a la izquierda; mesa: al final de la portada) y compara con
  el último commit de la rama. Si el commit es viejo, el servicio apunta a otra rama (debe ser
  `claude/elegant-darwin-zcAa4`) o el deploy se lanzó antes del push; si es el nuevo y igual no se
  ve, es caché del navegador. No agregues `serve.json` con `headers`: con `serve` rompe el servidor.

## Seguridad

- Hay una auditoría completa (nov. 2026) de n8n/Supabase/frontend en
  `n8n/README-seguridad.md` — qué se corrigió ya en producción y qué queda
  pendiente (hoy: el webhook de pagos de delivery y el esquema base sin
  versionar). Leela antes de asumir que algo relacionado a multi-tenant o auth
  ya está resuelto.
- Después de editar un nodo de n8n a mano en el editor, **prueba con una
  ejecución real**: un `=` de más (`=={{ ... }}`) dejó la mesa respondiendo 500
  y no se notó porque solo se había mirado que el texto estuviera guardado.
- `restaurant-onboard`, `staff-create` y `activate-restaurant` ahora exigen el
  header `x-holu-internal-key` contra la variable de entorno
  `HOLU_INTERNAL_SECRET` en el servicio de n8n — sin configurarla, esos tres
  webhooks (incluida la creación de cuentas nuevas) rechazan todo.

- Los fallos de producción de los flujos de n8n llegan por correo vía el workflow
  `HOLU - Aviso de fallos` (`yDjW10KL9aUJTtEL`). **Todo workflow nuevo de HOLU debe
  llevar `errorWorkflow = yDjW10KL9aUJTtEL`** (`setWorkflowSettings`) y publicarse
  después; si un rechazo esperado empieza a avisar, agrégalo a `ESPERADOS` en
  `n8n/holu-aviso-fallos.code.js`. Ver `n8n/README-seguridad.md`.

## Git

- Todo el trabajo va a la rama `claude/elegant-darwin-zcAa4`, nunca directo a `main`.
- No hacer force-push ni destructivos sin permiso explícito.

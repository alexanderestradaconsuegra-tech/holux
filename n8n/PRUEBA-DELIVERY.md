# Prueba completa del delivery — manual paso a paso

Objetivo: un pedido de delivery real de punta a punta, con dinero **de prueba** de MercadoPago:
cliente pide → paga → el pedido entra a cocina → se reparte → el cliente lo sigue.
Antes de venderle delivery (plan Completo) a un cliente, esta prueba tiene que salir completa.

## 0. Lo que ya está probado (no hace falta repetirlo)

| Parte | Cómo se probó | Resultado |
|---|---|---|
| Base: pago aprobado → pedido en cocina, reparto, seguimiento, permisos, reintentos | `supabase/tests/delivery_pago_aprobado.sql` (transacción que se deshace sola) | ✅ pasa |
| Base: el restaurante guarda su token con `save_restaurant_mp_token`; el `PATCH` directo sigue bloqueado | mismo archivo | ✅ pasa |
| n8n: valida el pedido, lee precios y config **reales** de la base y rechaza si falta el token | ejecución real contra `prueba-delivery` (1 dic.) | ✅ se detiene en «no configuró su MercadoPago», como debe |
| n8n: `Save Basket` con comillas e intentos de inyección | ejecución real (1 dic.) | ✅ |
| Página de pedidos: carta, mínimo, datos, ir a pagar (solo ids y cantidades), delivery apagado, seguimiento | `tests/delivery-ui.cjs` (base y n8n simulados) | ✅ 12 de 12 |
| Panel: guardar el token por la función (no por `PATCH`) y mostrar «Token guardado» | `tests/mp-token-ui.cjs` | ✅ 6 de 6 |
| Variables de n8n | revisadas con un workflow temporal | ✅ `DELIVERY_PUBLIC_URL=https://delivery.holu.pro`, `N8N_PUBLIC_URL`, `MP_ACCESS_TOKEN`, `SUPABASE_SERVICE_ROLE_KEY` |

**Lo que NO se puede probar sin MercadoPago de verdad** (es lo de esta prueba): crear la preferencia de pago,
pagar, y que MercadoPago avise a n8n. También que la página esté desplegada en `delivery.holu.pro`.

## 1. Lo que necesitas

1. **Cuentas de prueba de MercadoPago.** En <https://www.mercadopago.cl/developers> → tu aplicación →
   *Cuentas de prueba*: crea un usuario **Vendedor** y uno **Comprador** (te da correo y clave de cada uno).
2. **El Access Token del vendedor de prueba** (credenciales de prueba de ese usuario, empieza con `APP_USR-`).
   Es de prueba: no mueve dinero real. **Nunca lo pegues en el chat.**
3. **Una tarjeta de prueba.** Las de Chile están en la documentación de MercadoPago (*Tarjetas de prueba*):
   <https://www.mercadopago.cl/developers/es/docs/checkout-api/additional-content/your-integrations/test/cards>.
   Para que se **apruebe**, el titular debe ser `APRO`; para probar un **rechazo**, `OTHE`.
4. **La página de pedidos desplegada.** En EasyPanel, un servicio con *Archivo* = `Dockerfile.delivery` y rama
   `claude/elegant-darwin-zcAa4`. Comprueba `https://delivery.holu.pro/version.txt` (muestra el commit).

## 2. Paso a paso

### A. Preparar el restaurante de prueba
Ya existe `prueba-delivery` (4 platos de $1.500 a $3.500, envío $1.500, pedido mínimo $3.000). Si hace falta
recrearlo, usa la sección 1 de `n8n/prueba-delivery.sql`. Está **separado de la demo** a propósito: la demo se
reinicia cada 30 minutos y borraría un pedido a medio pago.

### B. Cargar el token de pruebas
En el editor SQL de Supabase (tú, no por chat):

```sql
update restaurants set mp_access_token = 'APP_USR-...tu-token-de-prueba...' where id = 'prueba-delivery';
```

(Para un cliente real el token lo carga el dueño en el panel: Ajustes → Delivery → *Access Token de MercadoPago*.
Ahí aparece «✓ Token guardado» cuando ya está.)

### C. Hacer el pedido
Abre `https://delivery.holu.pro/?r=prueba-delivery` en el celular.
- Con $1.500 (solo la limonada) debe decir **«Faltan $1.500 para el mínimo»**.
- Agrega, por ejemplo, 1 lomo ($3.500) + 1 limonada ($1.500): subtotal $5.000 + envío $1.500 = **$6.500**.
- Si la página tiene clave de Google Maps, **elige la dirección de la lista de sugerencias** (sin eso no deja
  continuar). La clave de Google debe permitir el dominio `delivery.holu.pro`.
- «Ir a pagar» te lleva a MercadoPago. **En ese momento todavía no hay pedido en cocina.**

### D. Pagar
Paga con el **usuario comprador de prueba** y la tarjeta de prueba con titular `APRO`. Al volver, la página te
lleva a `?seguimiento=...` (puede tardar unos segundos en aparecer el pedido).

### E. Verificar (esto lo puedo hacer yo: avísame «ya pagué»)
En el editor SQL, la sección 3 de `n8n/prueba-delivery.sql`. Debe verse:

| Dónde | Qué debe pasar |
|---|---|
| `delivery_requests` | `status = paid`, con `mp_payment_id` y `order_id` |
| `orders` | un pedido `channel = delivery`, `status = received`, `total = 6500`, `paid_at` con fecha |
| `deliveries` | `status = pending` |
| consulta de duplicados | **0 filas** (un pago no creó dos pedidos) |
| n8n → ejecuciones del workflow «Delivery» | `mp-delivery-webhook` en **verde** |

Luego abre `https://delivery.holu.pro/?seguimiento=<track_token>`: debe mostrar el pedido, el total y los pasos.

### F. Repartir (opcional, necesita un panel del restaurante)
`prueba-delivery` no tiene usuario. Para ver el pedido en la pestaña **Delivery** y en **Cocina** del panel hay
que entrar con un restaurante que tenga usuario (por ejemplo, uno creado desde la landing con el registro gratis
y con `settings.delivery.enabled = true`, o un plan Completo). Pasa el pedido a **En camino** y **Entregado**:
el seguimiento del cliente debe avanzar y, al entregar, el pedido se cierra en cocina.

### G. Casos de falla (haz los dos)
1. **Pago rechazado:** repite el pedido pagando con titular `OTHE`. **No debe** aparecer ningún pedido en
   cocina, y `delivery_requests` queda en `pending`.
2. **Reintento:** en MercadoPago → tu aplicación → *Notificaciones/Webhooks*, reenvía la notificación del pago
   aprobado. **No debe** crearse un segundo pedido (la consulta de duplicados sigue en 0 filas).

## 3. Cómo se protege el dinero (para que sepas qué mirar si algo falla)

- La página manda **solo ids y cantidades**; el precio sale de la base. El total lo calcula n8n.
- n8n confirma el pago **consultándolo a MercadoPago** con el token de ese restaurante; nunca confía en lo que
  trae la notificación.
- `claim_delivery_payment_checked` exige que el pago sea **del mismo restaurante** que el pedido y que **cubra el
  total**. Si no, falla con `delivery_payment_mismatch` (te llega el aviso de fallos por correo) y **no crea pedido**.
- Un pago repetido devuelve el mismo pedido; nada se duplica.
- Cada preferencia lleva su propio `notification_url` con `?restaurant_id=...`. **No configures un webhook
  global** en la aplicación de MercadoPago para delivery: esas notificaciones no traen el restaurante y n8n las
  ignora (responde 200 sin hacer nada).

## 4. Si algo falla

| Síntoma | Mira |
|---|---|
| La página dice «Delivery no disponible» | `settings.delivery.enabled` del restaurante (debe ser `true`) |
| «No pudimos abrir el pago» | n8n → ejecuciones de «Delivery» → `Price Basket` o `MP Create Preference`. Causas típicas: falta el token, el token es de producción y no de prueba, el token está mal copiado |
| El pago se aprobó pero no hay pedido | n8n → ejecución `mp-delivery-webhook`: ¿llegó?; ¿falló `MP Get Payment` (token distinto)?; ¿correo de «Aviso de fallos» con `delivery_payment_mismatch`? |
| La dirección no deja continuar | Clave de Google Maps: debe permitir `delivery.holu.pro` y la API *Places* |
| La página no abre | `https://delivery.holu.pro/version.txt`; servicio de EasyPanel y su *Archivo* = `Dockerfile.delivery` |

## 5. Al terminar

1. Limpia los pedidos de prueba y el token con la sección 4 de `n8n/prueba-delivery.sql`.
2. Para activarle delivery a un cliente real: que sea plan **Completo** (o actívalo a mano si es «A Medida»), que
   cargue **su** token de producción en Ajustes → Delivery, y dale su enlace `https://delivery.holu.pro/?r=<id>`.
3. Haz con él **un pedido real de $1.500** y confirma que el dinero llega a **su** cuenta de MercadoPago.

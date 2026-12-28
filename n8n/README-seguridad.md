# Auditoría de seguridad (nov. 2026) — qué se arregló y qué queda pendiente

Se hizo una auditoría completa de n8n, Supabase/RLS y las apps frontend.
Esto resume qué se corrigió ya (en producción) y qué queda pendiente,
para no perder el hilo en la próxima sesión.

## Ya corregido en producción

**n8n** (workflow "HOLU - Delivery (MercadoPago Checkout)", id `wjuez84ARaq2Qm9f`):
- Clave `service_role` de Supabase que estaba hardcodeada en texto plano en 16
  nodos → ahora usan `{{ $env.SUPABASE_SERVICE_ROLE_KEY }}`.
- Inyección de JSON sin escapar en `Save Basket`, `Insert Call1`, `Insert Order1`,
  `Insert Review1`, `Insert Bill Call1` → ahora usan `JSON.stringify` sobre un
  objeto real en vez de concatenar texto con comillas a mano.
- `order-create` (pedidos de mesa/kiosco) confiaba en el precio que mandaba el
  cliente → ahora un nodo nuevo (`Fetch Menu Prices1` → `Price Order1`) recalcula
  el precio real contra `menu_items`, igual que ya hacía `delivery-checkout`.
  `mesa.jsx`/`kiosco.jsx` ya mandan solo `menu_item_id`+`qty`.
- `staff-create`, `restaurant-onboard` y `activate-restaurant` no tenían NINGUNA
  autenticación — cualquiera podía crear un usuario admin para cualquier
  restaurante, crear restaurantes sin límite, o pedir un código de activación
  ajeno. Ahora los tres exigen el header `x-holu-internal-key` contra
  `$env.HOLU_INTERNAL_SECRET` (variable nueva — ver abajo).
- Se crearon y publicaron 3 workflows que estaban documentados en los README
  pero nunca se habían importado: `signup-free` (registro gratis — la landing
  ya lo llamaba, estaba roto en producción), `subscription-resubscribe`
  (reactivación — `admin.jsx` ya lo llamaba, estaba roto en producción), y
  `whatsapp-agent` (creado pero sin publicar, ver pendientes).
- `Create Restaurant1` interpolaba `restaurantName`/`legalName`/etc. a mano
  dentro de un string JSON (mismo patrón de inyección que ya se arregló en
  los otros nodos, pero este se había quedado afuera) → ahora usa
  `JSON.stringify` como el resto.
- **Verificación de correo obligatoria** antes de abrir el panel (nov. 2026):
  el registro gratis dejaba entrar al instante a cualquiera que llenara el
  formulario, sin confirmar que el correo fuera real. Ahora `Create
  Restaurant1` guarda un `email_verify_token`, el correo de bienvenida manda
  un botón "Confirmar mi correo", y `admin.jsx` bloquea el panel
  (`EmailUnverifiedScreen`) hasta que `restaurants.email_verified_at` se
  marca. Workflow separado `HOLU - Verificación de correo`
  (`OhKVgJZeAIRdPNsX`) con `verify-email` (GET) y `resend-verification`
  (POST, rate-limit de 2 min) — ver `README-registro-gratis.md` §4.
- CRM + aviso al admin (nov. 2026): cada cuenta creada (trial o pago)
  dispara un intento de WhatsApp al número del admin vía Evolution API
  (`Notify Admin WhatsApp1`, necesita la variable `EVOLUTION_ADMIN_INSTANCE`
  — sin ella, falla en silencio) y queda registrada como lead en el **Hub de
  Autix** (`Hub - Armar evento signup` → `Hub - Enviar evento`, `POST
  {{$env.HUB_URL}}/ingest` con `x-api-key: {{$env.HUB_API_KEY_HOLU}}`), el
  CRM cross-producto que ya usan el resto de los sistemas de Autix. Hubo
  brevemente una tabla `admin_leads` local además del Hub — se unificó en
  uno solo (el Hub) y se borró la tabla
  (`20261124150000_drop_admin_leads_unified_with_hub.sql`) para no mantener
  el mismo dato en dos lugares. Los tres nodos (`Notify Admin WhatsApp1`,
  `Hub - Armar evento signup`, `Hub - Enviar evento`) tienen
  `onError: continueRegularOutput` para que una falla ahí nunca bloquee la
  creación de la cuenta.

**Supabase** (migración `20260901000000_security_hardening_batch.sql`, aplicada):
- `apply_stock_movement()`/`recalc_table_bill()` sin `REVOKE` → cualquiera con
  la clave anon podía manipular inventario/cuenta de cualquier restaurante.
- `whatsapp_sessions`: policy sin `to authenticated` (aplicaba a `anon` también).
- `cancel_order()`: no validaba que `p_staff_id` perteneciera al restaurante.
- `set_staff_pin()`: cualquier empleado podía resetear el PIN de cualquier otro.
- Trigger nuevo que bloquea que un restaurante autenticado escriba directo
  `activated_at`/`trial_ends_at`/`mp_access_token` vía PATCH (auto-activación
  sin pagar).
- `claim_signup()`: condición de carrera que podía duplicar el aprovisionamiento
  si MercadoPago reintentaba la notificación muy rápido.

**Frontend**:
- `admin.jsx` ya no trae `mp_access_token` al navegador (antes cualquier
  empleado autenticado podía leer el token real de MercadoPago del restaurante).
- `mesa.jsx`/`kiosco.jsx` ya no mandan el precio calculado en cliente.
- `staff-login` (Edge Function): comparaba el PIN en texto plano contra el hash
  bcrypt — nunca coincidía, todo el personal operaba con la clave anon en vez
  de su propia sesión. Ahora usa el RPC `staff_login()` que sí compara bien.

- **Aislamiento entre restaurantes (24 nov. 2026).** `get_user_restaurant_id()`
  leía `user_metadata`, que el propio usuario puede editar: probado en vivo,
  un usuario del demo se cambió el `restaurant_id` y pasó a ver las filas de otro
  restaurante (cualquier usuario autenticado podía leer y escribir los datos de
  cualquier restaurante). Ahora el restaurante y el rol salen de `app_metadata`,
  que solo escribe el servidor: `restaurant-onboard`, `staff-create` y
  `staff-login` lo fijan al crear el usuario, los usuarios existentes se
  rellenaron, y `get_user_restaurant_id()` y `set_staff_pin()` leen solo
  `app_metadata` (migración `20261124180000_tenant_isolation_app_metadata.sql`).
  Se repitió el ataque después del cambio: `PUT /auth/v1/user` con `app_metadata`
  responde 403 y el usuario sigue viendo solo su restaurante. De paso se cerró
  `set_staff_pin`, que dejaba a un mozo hacerse pasar por administrador borrando
  su `staff_id` del metadata y cambiar el PIN de cualquiera. Los tokens
  anteriores no traen `app_metadata`: esas sesiones deben volver a iniciar sesión
  (el panel ya las manda al login).
- **Login por PIN.** La Edge Function `staff-login` no estaba desplegada
  (`/functions/v1/staff-login` respondía 404): el personal por PIN quedaba con la
  clave anónima y, como las políticas son `to authenticated`, no veía nada.
  Desplegada y probada en vivo (mozo y caja entran, un PIN malo da 401). Los
  administradores entran con correo y contraseña, no con PIN (`staff_login()`
  excluye `role = 'admin'` a propósito).
- **`whatsapp-agent`** usaba `fetch` dentro de un nodo Code y en esta instancia
  `fetch` no existe; ahora lleva un adaptador sobre `this.helpers.httpRequest`.
  Sigue sin publicar hasta que estén Evolution API y `ANTHROPIC_API_KEY`.

- **Webhooks de la mesa (24 nov. 2026).** `camarero-call`, `bill-request`,
  `feedback` y `order-create` confiaban en el `restaurant_id` y el `table_id` que
  mandaba el navegador (con fallback silencioso a `'holu'`). Ahora cada
  validador resuelve la mesa desde el `qr_token` real (mesa activa) y usa SU
  restaurante y SU mesa; el `qr_token`, el `session_id` y el `menu_item_id` solo
  admiten caracteres seguros (antes entraban sin escapar a URLs y JSON armados a
  mano: se podía colar un filtro y actualizar varias mesas, o reescribir la
  sesión de otro restaurante vía `merge-duplicates`, hoy `ignore-duplicates`).
  Probado en vivo con un navegador "mentiroso": queda en el restaurante correcto
  y un QR falso o con filtro colado se rechaza. `mesa.jsx` ahora manda el
  `qr_token` también en la reseña.
- **Mesa rota en producción (24 nov. 2026).** Al pegar a mano `Insert Call1`,
  `Insert Bill Call1`, `Insert Review1` e `Insert Order1` en el editor quedó un
  `=` de más al inicio del cuerpo (`=={{ ... }}`) y n8n lo rechaza como JSON
  inválido: llamar al camarero, pedir la cuenta, dejar una reseña y hacer un
  pedido desde la mesa respondían 500. Corregido y verificado con ejecuciones
  reales. Lección: después de editar un nodo en el editor, probar con una
  ejecución real, no solo mirar que el texto esté.
- **`subscription-resubscribe`**: antes cualquiera que conociera un
  `restaurant_id` podía iniciar el cobro de otro y, vía `start_resubscription()`,
  cancelar su intento de pago pendiente. Ahora valida la sesión contra Supabase y
  exige ser el administrador de ese restaurante (`app_metadata`). El panel manda
  su `access_token` (hay que redesplegar `admin`). La `back_url` y el monto ya no
  los decide el navegador.
- **QR de mesas nuevas** ahora son aleatorios (`<slug>-` + 12 caracteres) en vez
  de `<slug>-T1..T5`. Los QR ya impresos de restaurantes existentes no cambian.

- **Aviso de fallos (24 nov. 2026).** Workflow `HOLU - Aviso de fallos`
  (`yDjW10KL9aUJTtEL`, Error Trigger → Code `n8n/holu-aviso-fallos.code.js` →
  correo). Está fijado como `errorWorkflow` de los 5 flujos activos de HOLU
  (`wjuez84ARaq2Qm9f`, `0zO9QSjr28CarnJM`, `6aU7YwIxvQIWnezT`, `TROwkSxloLfiJFfq`,
  `OhKVgJZeAIRdPNsX`): si uno falla **en producción** llega un correo a
  `grupoestradaspa@gmail.com` con flujo, nodo, error y enlace a la ejecución.
  No avisa por rechazos esperados (QR inválido, sin sesión, carrito vacío...) y
  no repite el mismo error en 30 minutos. Probado en vivo con un flujo temporal que
  falla a propósito: llegó el correo y la segunda falla idéntica se suprimió.
  También intenta un WhatsApp al admin si en n8n existen `EVOLUTION_API_URL`,
  `EVOLUTION_API_KEY` y `EVOLUTION_ADMIN_INSTANCE` (sin ellas solo sale el correo).
  Un flujo nuevo de HOLU hay que enlazarlo a mano: `setWorkflowSettings
  errorWorkflow = yDjW10KL9aUJTtEL` (las ejecuciones manuales no disparan el aviso).
  Pruebas: `node n8n/tests/holu-aviso-fallos.test.cjs`.

- **Fotos de carta y de personal (24 nov. 2026).** Las políticas de `storage.objects`
  dejaban a cualquier usuario autenticado subir, reemplazar o borrar archivos de
  `menu-images` y `staff-avatars` sin mirar el restaurante. Ahora solo se escribe en
  la carpeta `<restaurant_id>/` del propio usuario (migración
  `20261124200000_storage_tenant_isolation.sql`); la lectura sigue pública porque la
  carta del cliente carga las fotos sin sesión. Probado en la base con un usuario
  simulado: subir a su carpeta pasa; a la de otro restaurante o sin carpeta se rechaza.
  `admin.jsx` sube a esa carpeta y reduce la foto antes (lado mayor 1280 px, JPEG): hay
  que redesplegar `admin` o las subidas del panel viejo fallan.

- **Toma de pedidos por el personal (24 nov. 2026).** Función
  `staff_create_order(p_table_id, p_items, p_notes)` (migración
  `20261124210000_staff_create_order.sql`). El restaurante sale del JWT, los precios
  y nombres de `menu_items` (el panel solo manda id, cantidad y nota), solo admin,
  camarero y caja pueden llamarla (cocina no), y el camarero queda como `waiter_id`.
  `p_table_id = null` es "Mostrador": una mesa especial (zona `Mostrador`) que se
  crea sola la primera vez. No pasa por n8n. Probada en la base con usuarios
  simulados: precio falso ignorado, cocina rechazada, mesa de otro restaurante y
  platos inexistentes rechazados, cantidades inválidas rechazadas.

- **Panel "abierto" pero anónimo (25 nov. 2026).** El token de acceso de Supabase dura 1 hora
  y el panel nunca usaba el `refresh_token`. Al recargar pasada la hora, la sesión vencida se
  descartaba pero el usuario guardado en `sessionStorage` no: el panel seguía "logueado" y
  hablaba como visitante anónimo (listas vacías con 200, y todo lo que se guardaba o leía de
  tablas protegidas respondía 401 en silencio: abrir caja, crear mesas, configuración fiscal).
  Visto en los logs de la API: `POST /rest/v1/cash_sessions` 401 y `GET restaurant_fiscal` 401
  desde `app.holu.pro` mientras los sondeos de `orders`/`tables` daban 200. Ahora el panel renueva
  el token antes de vencer (y reintenta una vez si recibe 401), no entra sin sesión real y vuelve
  al login con un aviso si la sesión se pierde. `Abrir caja` muestra el error en vez de callarlo.
  Los inicios de sesión por PIN que no obtengan sesión (si la función `staff-login` falla) ya no
  entran como anónimos.

## Acción requerida AHORA en EasyPanel

Agregar `HOLU_INTERNAL_SECRET` como variable de entorno en el servicio de
n8n — es un string aleatorio largo (ej. `openssl rand -base64 32`). **Hasta
que esto se configure, `restaurant-onboard`/`staff-create`/`activate-restaurant`
rechazan todo con "No autorizado"**, lo que incluye crear cuentas nuevas por
suscripción o por registro gratis. No es opcional, es bloqueante.

## Pendiente (no resuelto todavía)

- **`whatsapp-agent`**: el workflow se creó pero se dejó **sin publicar**
  porque depende de Evolution API + `ANTHROPIC_API_KEY`, que no se confirmó
  que estén configurados. Publicarlo (`mcp__n8n__publish_workflow`) cuando
  esas credenciales estén listas. Usa `?key=HOLU_INTERNAL_SECRET` en la URL
  del webhook (no un header) porque Evolution API no siempre soporta headers
  custom — ver `README-whatsapp-agente.md`.
- **Delivery (plan A Medida) — antes de activárselo a un cliente.** Hoy el servidor
  exige `settings.delivery.enabled === true` (24 nov. 2026; antes solo bloqueaba
  si era `false`, y un restaurante nuevo no quedaba bloqueado). Delivery nunca se
  ha probado de punta a punta (0 pedidos reales). Checklist para el primer
  cliente: (1) ~~arreglar `Save Basket`~~ (hecho el 1 dic. 2026: ahora usa `JSON.stringify` de un objeto
  real, igual que `MP Create Preference`; antes una comilla en el nombre o la dirección rompía el pedido y
  permitía inyectar columnas como `mp_payment_id` u `order_id`. Probado con una ejecución real con datos
  hostiles); (2) cargarle su token de MercadoPago; (3) hacer un
  pedido de prueba completo con un token de pruebas de MercadoPago (cobro →
  webhook `mp-delivery-webhook` → pedido en cocina); (4) confirmar
  `DELIVERY_PUBLIC_URL` en n8n.
- **`mp-delivery-webhook`** (1 dic. 2026): el `restaurant_id` con el que se elige el token de MercadoPago sigue
  viniendo del query string de la notificación, pero ya no se confía en él: el pago se re-verifica contra la API
  de MercadoPago y `claim_delivery_payment_checked` (solo `service_role`) exige que el pedido sea de ESE
  restaurante y que el monto pagado cubra el total; si no, falla con `delivery_payment_mismatch` y avisa por
  correo. Sin `restaurant_id` la notificación se ignora. Antes un pago real de otro restaurante podía "pagar"
  el pedido de un tercero.
- **Token de MercadoPago del restaurante** (1 dic. 2026): el panel lo guardaba con un `PATCH` que
  `reject_billing_column_tampering` rechazaba, así que ningún dueño podía configurar delivery. Ahora lo guarda
  `save_restaurant_mp_token` (solo el administrador de ese restaurante); el `PATCH` directo sigue bloqueado.
- Buena parte del esquema base (funciones como `get_user_restaurant_id()`,
  `resolve_qr()`, `activate_restaurant()`, y las policies de `orders`,
  `staff`, `tables`, etc.) no están versionadas en `supabase/migrations/` —
  existen en la base real pero no hay forma de auditar ni hacer rollback de
  cambios futuros ahí sin un `supabase db pull` que genere una migración
  baseline.

## Auditoría del 28 dic. 2026

Demostrado con una prueba en la base (y corregido; `supabase/tests/permisos_por_rol.sql`):
- Un camarero con su PIN podía, por la API, cambiar precios, hacerse administrador y dejar una cuenta de $50.000 en
  $1 para cobrarla. Ahora la base distingue roles y protege las columnas de dinero.
- `increment_cash_session` se podía llamar sin sesión e inflar la caja de cualquier restaurante: eliminada.
- `staff_login` se podía llamar sin sesión y sin límite de intentos (adivinar un PIN): solo `service_role`.
- `activate_restaurant` confiaba en `user_metadata` y además nunca activaba: arreglada.
- El QR de una mesa nueva tenía 4 letras al azar; ahora 12. Los QR ya impresos siguen sirviendo.
- Pendiente: ocultar `staff.pin_hash` después de redesplegar `admin` (ver `PENDIENTES.md`).

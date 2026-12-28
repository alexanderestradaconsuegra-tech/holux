# HOLU — por hacer

## Siguiente
- **Ganancias y auditoría (28 dic.)**: hechas. **Orden pendiente**: después de redesplegar `admin`, ocultar el hash
  del PIN al personal (`revoke select on staff from authenticated; grant select (id,restaurant_id,name,email,role,
  shift,status,avatar_url,phone,created_at,auth_user_id) on staff to authenticated;`). Antes no: el panel viejo
  lo pide al crear un empleado y fallaría.
- **Carta con foto (28 dic.)**: programada y publicada en n8n. **Falta**: poner `ANTHROPIC_API_KEY` en el servicio
  de n8n (EasyPanel), redesplegar `admin` y probarla con una carta real: la lectura de la IA nunca se ha ejecutado
  todavía, solo simulada. Ver `n8n/README-carta-foto.md`.
- **Carta de mesa (`mesa.jsx`)**: hechos el botón +, la tarjeta del plato, el contraste, el detalle
  por plato y, en el panel, subir foto (reducida, por carpeta de restaurante), alérgenos y detalle.
  Portada acortada con botón "Ver la carta" (24 nov.). Con esto la carta de mesa queda al día.
- **Toma de pedidos desde el panel (24 nov.)**: hecha (mesa y mostrador). Limitación: el mostrador
  es una sola mesa; si hay dos clientes a la vez, sus pedidos se suman en la misma cuenta, así que hay
  que cobrar uno antes de tomar el siguiente. Falta, si hace falta: dividir la cuenta por pedido.
- ~~Bug de números de pedido (n8n)~~: arreglado, ahora `ORD-` + 8 caracteres hex (probado con un pedido real).

- **Fotos del demo**: no hay. La idea del producto es que cada dueño suba las suyas en el panel (Carta → Editar)
  y se compartan solas en mesa, kiosco y delivery, porque las tres leen `menu_items.image_url`. Una foto
  subida al demo se pierde en el siguiente reseteo (cada 30 min).

- **Login y contraseñas del panel (30 nov.)**: foto de fondo, tarjeta de vidrio, ojito, "¿Olvidaste tu
  contraseña?" (`/auth/v1/recover`), pantalla de clave nueva desde el enlace del correo y "Cambiar
  contraseña" en Ajustes. Las reglas de clave (mín. 8, letras + números, nada común/secuencial) viven en
  `passwordIssues()` de `admin.jsx` y son ayuda de pantalla. **Falta en el panel de Supabase (Authentication)**:
  1) URL Configuration → Redirect URLs: agregar el dominio del panel (si no, el enlace del correo cae en la
  landing); 2) Sign In / Providers → Email: largo mínimo 8 y exigir letras+números; 3) activar *Leaked
  password protection* (el advisor la marca desactivada; requiere plan Pro); 4) SMTP propio (el de Supabase
  por defecto limita a pocos correos por hora y el aviso de "recuperar" puede no llegar).

- **Dos planes (1 dic.)**: Básico $14.900 y Completo $19.900 (con delivery), en la base, n8n, panel ("Mi plan" en
  Ajustes y elección en la pantalla de bloqueo) y landing. **Falta probar con credenciales de prueba de MercadoPago**:
  suscribirse a cada plan y subir/bajar de plan (el `PUT /preapproval` del monto es lo único que no se ha ejecutado
  contra MercadoPago). Antes de vender Completo también falta el pedido de delivery de punta a punta (ver abajo),
  un servicio de EasyPanel para la página de pedidos (`Dockerfile.delivery`) y confirmar `DELIVERY_PUBLIC_URL`.
  El plan anual (Básico $142.800, Completo $190.800) se cobra a mano por WhatsApp.

- **Prueba completa del delivery (1 dic.)**: preparada (`n8n/PRUEBA-DELIVERY.md`). Restaurante `prueba-delivery` creado
  aparte de la demo, base/n8n/página/panel probados con simulaciones y ejecuciones reales hasta el pago. **Falta tu
  parte con MercadoPago de prueba**: cargar el token de pruebas, hacer el pedido, pagar con el comprador de prueba y
  los dos casos de falla (rechazo y reintento). También confirmar que `https://delivery.holu.pro/version.txt` abre
  (el servicio de EasyPanel con `Dockerfile.delivery`) y que la clave de Google Maps permite ese dominio.

- **Landing (25 nov.)**: sin plan A Medida, con copy de venta, 4 videos del sistema real y carta con platos
  ilustrados. Pendiente tuyo: fotos reales de platos (`landing/public/platos/<nombre>.jpg` reemplaza la
  ilustración sola), videos con voz si quieres (mismo nombre en `landing/public/videos/`), y revisar que la
  boleta electrónica con Tuu esté probada antes de anunciarla. Ver `landing/videos-src/README.md`.

- **Admin: tema "glass" (30 nov.)**: fase 1 hecha, solo CSS y solo en tema oscuro (foto de restaurante de fondo,
  riel lateral y escenario de vidrio, paneles, botones, modales). El tema claro y la vista de cocina siguen igual.
  Estilo de referencia guardado en `autix-core/design/glass-ui` (STYLE-GUIDE.md). Fotos: `public/fondo-restaurante.webp`
  (filtro ya horneado en la imagen). Pendiente: gráficos y vista de Ventas con el estilo de la referencia, agrupar la
  navegación si crece de 11 pestañas, revisar contraste de cada pantalla con datos reales y probar en una tablet real
  (el `backdrop-filter` pesa en equipos modestos; hay respaldo sólido con "reducir transparencia").

## Después
- **WhatsApp en el aviso de fallos**: agregar en n8n `EVOLUTION_API_URL`,
  `EVOLUTION_API_KEY` y `EVOLUTION_ADMIN_INSTANCE`. Hoy el aviso sale solo por correo.
  (La misma `EVOLUTION_ADMIN_INSTANCE` activa el aviso de cuentas nuevas.)
- ~~Dividir la cuenta por ítem~~: hecho el 1 dic. (pestaña «Por plato» en el cobro; migración `20261201120000_split_bill_by_item.sql`). Limitaciones: un plato compartido entre varios se cobra con «Partes iguales» o por monto; una sola boleta por mesa (si cada persona pidiera la suya, hay que emitir un ticket por pago).
- ~~Rate limit en el registro gratis~~: hecho el 1 dic. (3 por hora por IP, 1 por correo al día, 40 por hora global; ver `n8n/README-registro-gratis.md` §5). Falta solo el captcha si vuelve a abusarse.
- Probar boleta real con una clave de pruebas de Tuu.
- ~~`Save Basket` (delivery) arma el JSON a mano~~: arreglado el 1 dic. (también `MP Create Preference`). Para activar delivery a un cliente siguen faltando su token de MercadoPago y un pedido de prueba completo con token de pruebas.

## Acciones tuyas
- Redesplegar `admin`, `kiosco` y `landing` en EasyPanel (ya no hay cachebust: revisa `/version.txt` de cada uno). Mesa ya está al día.
- Borrar los leads falsos de prueba en el Hub de Autix.
- Activar "Leaked password protection" en Supabase y confirmar backups.
- Cambiar o borrar la contraseña de la cuenta demo (`demo@holu.pro`).

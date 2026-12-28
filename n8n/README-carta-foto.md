# Carta con foto

Workflow **HOLU - Carta con foto** (`hyVZoukIiFuKG1X6`), webhook `POST /webhook/menu-from-photo`.
Código: `holu-carta-foto.code.js` (nodo "Leer carta"). Prueba: `node n8n/tests/holu-carta-foto.test.cjs`.

- **Variable nueva en el servicio de n8n (EasyPanel): `ANTHROPIC_API_KEY`.** Es la misma que usaría el agente de
  WhatsApp. Sin ella el dueño ve "no está disponible, puedes pegar tu carta como texto" y llega un correo de fallo.
  También usa `SUPABASE_SERVICE_ROLE_KEY`, que ya está.
- **Permisos**: solo el administrador, según `app_metadata` de su sesión.
- **Solo plan Completo**: `claim_menu_photo_read` devuelve -1 si `settings.delivery.enabled` no es true. El Básico, la
  prueba gratis y el demo no gastan nunca.
- **Tope**: 20 fotos al día y 30 cada 30 días por restaurante, 200 al día entre todos. Si la lectura falla por el
  proveedor, no se descuenta.
- **Costo**: usa Claude Opus ($4 / $20 USD por millón de tokens de entrada / salida, dic. 2026). Estimado, sin medir:
  entre 5 y 15 centavos de dólar por página.
- **Privacidad**: el workflow no guarda sus ejecuciones, porque llevan la foto y la sesión del dueño. Para depurar,
  ejecútalo a mano desde el editor.
- **Avisos**: el último nodo ("Avisar si falló") falla a propósito si la clave, el saldo o el proveedor fallan, y así
  sale el correo de `HOLU - Aviso de fallos`. Una foto mala o el tope no avisan.

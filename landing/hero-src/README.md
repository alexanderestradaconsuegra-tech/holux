# Hero: carta QR montada sobre la foto del celular

El hero muestra una foto (`public/hero/hero-carta-qr.webp`) con la pantalla del celular
reemplazada por capturas reales de la app de mesa (`mesa.jsx`), en dos estados:

- `hero-pantalla-a.webp`: carta sin pedido.
- `hero-pantalla-b.webp`: carta con 2 platos agregados ("$25.800 · Ver pedido").

En `Landing.tsx` las dos capas se superponen y se cambian con la animación del pedido
(`HF_STEPS`, `HF_CARDS`). Los platos y precios coinciden con la carta de ejemplo (`DISHES`).

## Cuándo regenerarlas
Cuando cambie el diseño de la carta de mesa, o los platos/precios de ejemplo. Si cambia el total
del pedido de la animación, actualiza también `HF_CARDS` ("Cuenta $25.800").

## Cómo
1. Desde la raíz del repo: `VITE_FORCE_VIEW=mesa npx vite build --outDir /tmp/mesa-dist`.
2. Copia a `/tmp/mesa-dist/platos/` las fotos de `landing/public/platos/` y sirve esa carpeta en
   `http://localhost:4180` (`python3 -m http.server 4180`).
3. `node landing/hero-src/capture-mesa.cjs /tmp/hero` genera `screen_a.png` y `screen_b.png`
   (390x804 a 2x, con Supabase simulado: no toca la base real). Requiere Playwright.
4. `python3 landing/hero-src/compose.py /tmp/hero /tmp/hero/out` monta las capas con perspectiva
   sobre la foto (esquinas de la pantalla en `DST`) y deja los `.webp` listos para copiar a
   `landing/public/hero/`.

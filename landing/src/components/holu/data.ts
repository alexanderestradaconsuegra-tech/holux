// Datos de la landing. El precio vive SOLO aquí (y en lib/faqs.ts para el texto de la FAQ).
// Debe coincidir con lo que cobra n8n (nodo "Prepare Resubscription", n8n/holu-resubscribe-prepare.code.js)
// y con PLAN_PRICE de admin.jsx. Si cambias uno, cambia los tres.

export const WA = "https://wa.me/56992103974";

export const PLAN = {
  name: "HOLU Completo",
  monthly: 14900,
  /** Precio mensual equivalente pagando el año completo. */
  annualMonthly: 11900,
  features: [
    "Carta QR por mesa, con fotos, alérgenos y notas por plato",
    "Pantalla de cocina en vivo, sin papel",
    "Camareros con su PIN y toma de pedidos desde el celular",
    "Caja por turnos, propinas, cuenta dividida y cuadre de efectivo",
    "Boleta electrónica con tu propia cuenta de Tuu",
    "Carta, inventario, reportes y equipo en un solo panel",
  ],
};
export const ANNUAL_TOTAL = PLAN.annualMonthly * 12; // 142.800
export const ANNUAL_SAVING = PLAN.monthly * 12 - ANNUAL_TOTAL; // 36.000

export const clp = (n: number) => `$${n.toLocaleString("es-CL")}`;

export type Dish = { id: string; name: string; desc: string; price: number };
/** Carta de ejemplo (imágenes referenciales en /public/platos/<id>.jpg). */
export const DISHES: Dish[] = [
  { id: "ceviche", name: "Ceviche de reineta", desc: "Cítricos, cebolla morada y cilantro", price: 9900 },
  { id: "lomo", name: "Lomo a lo pobre", desc: "Papas fritas, cebolla y huevo", price: 15900 },
  { id: "pastel", name: "Pastel de choclo", desc: "En greda, con pino tradicional", price: 13900 },
  { id: "pisco", name: "Pisco sour", desc: "Pisco 35°, limón de pica", price: 6900 },
  { id: "empanada", name: "Empanada de pino", desc: "Masa casera, horno de barro", price: 4500 },
  { id: "leche", name: "Leche asada", desc: "Caramelo natural", price: 5500 },
];

export type Step = { tab: string; eyebrow: string; title: string; text: string; points: [string, string]; screen: string; alt: string };
/** Los tres pasos del recorrido, con capturas reales de la app de mesa en modo claro (/public/app). */
export const STEPS: Step[] = [
  {
    tab: "El cliente pide",
    eyebrow: "Paso 1 · Carta QR",
    title: "Escanea, mira la carta y pide.",
    text: "Cada mesa tiene su QR. Tu cliente ve la carta con fotos, agrega sus platos y los envía a cocina sin esperar a nadie.",
    points: ["Fotos y alérgenos en cada plato", "Notas para cocina: sin cebolla, punto de la carne"],
    screen: "/app/carta.webp",
    alt: "Carta de HOLU en el celular: ceviche y lomo agregados, total $25.800",
  },
  {
    tab: "La cocina prepara",
    eyebrow: "Paso 2 · Cocina en vivo",
    title: "Tu cocina lo ve al instante.",
    text: "El pedido llega a la pantalla de cocina y tu cliente sigue su estado desde la mesa: recibido, preparando, servido.",
    points: ["Estado del pedido en vivo para el cliente", "Aviso al camarero cuando el plato está listo"],
    screen: "/app/pedido.webp",
    alt: "Estado del pedido en HOLU: recibido y preparando, 18 minutos",
  },
  {
    tab: "Tú cobras",
    eyebrow: "Paso 3 · Cuenta y caja",
    title: "La cuenta, lista para cobrar.",
    text: "Tu cliente pide la cuenta desde el celular. Tú cobras en efectivo, tarjeta o transferencia, con propina y cuenta dividida.",
    points: ["Propina sugerida del 10%", "Boleta electrónica con tu cuenta de Tuu"],
    screen: "/app/cuenta.webp",
    alt: "Cuenta de la mesa en HOLU: subtotal $25.800, servicio 10% y total $28.380",
  },
];

/** De dolor a solución: lo que pasa hoy en un salón sin sistema y lo que cambia con HOLU. Sin cifras inventadas. */
export const BEFORE_AFTER: { before: string; after: string }[] = [
  { before: "El cliente espera a que lo atiendan para poder pedir.", after: "Escanea el QR, mira la carta con fotos y pide cuando quiere." },
  { before: "La comanda se anota a mano y a veces se lee mal.", after: "El pedido llega a cocina ordenado, con las notas de cada plato." },
  { before: "En cocina nadie sabe qué viene después ni qué está listo.", after: "Pantalla de cocina en vivo: recibido, preparando y listo." },
  { before: "La cuenta tarda y se divide con la calculadora del celular.", after: "Cuenta lista, propina sugerida y división entre personas en segundos." },
];

export const GAINS: { title: string; text: string }[] = [
  { title: "Tu equipo atiende, no anota", text: "El cliente arma su propio pedido, y tus camareros se dedican a lo que importa: el servicio." },
  { title: "Menos errores de comanda", text: "Lo que pide el cliente es lo que lee la cocina, con sus notas: sin cebolla, punto de la carne." },
  { title: "Cobras más rápido", text: "Cuenta, propina, división y boleta electrónica en el mismo lugar, sin pasar por papeles." },
  { title: "Tu carta, siempre al día", text: "Cambias precios, fotos y disponibilidad al instante, y se actualiza en todas las mesas." },
];

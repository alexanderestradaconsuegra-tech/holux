// Datos de la landing. El precio vive SOLO aquí (y en lib/faqs.ts para el texto de la FAQ).
// Debe coincidir con lo que cobra n8n (n8n/holu-resubscribe-prepare.code.js y n8n/holu-plan-change.code.js)
// y con PLAN_PRICES de admin.jsx. Si cambias uno, cambia los tres.

export const WA = "https://wa.me/56992103974";

export type Plan = {
  id: "basico" | "completo";
  name: string;
  tagline: string;
  monthly: number;
  /** Precio mensual equivalente pagando el año completo. */
  annualMonthly: number;
  features: string[];
};

const BASE_FEATURES = [
  "Carta QR por mesa, con fotos, alérgenos y notas por plato",
  "Pantalla de cocina en vivo, sin papel",
  "Camareros con su PIN y toma de pedidos desde el celular",
  "Caja por turnos, propinas, cuenta dividida y cuadre de efectivo",
  "Boleta electrónica con tu propia cuenta de Tuu",
  "Carta, inventario, reportes y equipo en un solo panel",
];

export const PLANS: { basico: Plan; completo: Plan } = {
  basico: {
    id: "basico",
    name: "HOLU Básico",
    tagline: "Carta QR, cocina y administración.",
    monthly: 14900,
    annualMonthly: 11900,
    features: BASE_FEATURES,
  },
  completo: {
    id: "completo",
    name: "HOLU Completo",
    tagline: "Todo lo del Básico, más delivery.",
    monthly: 19900,
    annualMonthly: 15900,
    features: [
      "Todo lo del plan Básico",
      "Página de pedidos a domicilio con tu carta y tus fotos",
      "Pago con tu propia cuenta de MercadoPago: el dinero llega directo a ti",
      "Panel de reparto y seguimiento del pedido para tu cliente",
      "Costo de envío, pedido mínimo y zona de reparto a tu manera",
    ],
  },
};

/** Plan de entrada: lo usan la calculadora y el "desde $X" del cierre. */
export const PLAN = PLANS.basico;

export const annualTotal = (p: Plan) => p.annualMonthly * 12; // Básico 142.800 · Completo 190.800
export const annualSaving = (p: Plan) => p.monthly * 12 - annualTotal(p); // Básico 36.000 · Completo 48.000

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

/** Diferenciales del sistema. Todo lo que dice cada tarjeta existe hoy en la app (mesa.jsx / admin.jsx). */
export const SIGNALS: { tag: string; bg: string; title: string; text: string; img: string; alt: string; chips: string[] }[] = [
  {
    tag: "Cocina conectada",
    title: "Tu cliente ve en qué va su plato.",
    text: "Cocina marca cada pedido y el cliente lo sigue desde su mesa: recibido, preparando, listo. Se acaban los \"¿cuánto falta?\".",
    bg: "/hero/bg-barra.webp", img: "/app/pedido.webp",
    alt: "Estado del pedido en vivo en el celular del cliente",
    chips: ["Recibido", "Preparando", "Listo"],
  },
  {
    tag: "Aviso al camarero",
    title: "El plato sale y el camarero lo sabe.",
    text: "Cuando cocina deja un plato listo, el panel avisa al equipo para retirarlo a tiempo y llevarlo caliente a la mesa.",
    bg: "/hero/bg-cocina.webp", img: "/app/cocina.webp",
    alt: "Pantalla de cocina con aviso de platos listos para servir",
    chips: ["Pantalla de cocina en vivo", "Aviso de plato listo"],
  },
  {
    tag: "Llamar al camarero",
    title: "Agua, servilletas o una duda, sin levantar la mano.",
    text: "Desde el celular el cliente avisa que necesita algo: más agua, retirar platos, una alergia o algo urgente. El equipo lo ve al instante.",
    bg: "/hero/bg-salon.webp", img: "/app/camarero.webp",
    alt: "Pantalla Atención en mesa para llamar al camarero",
    chips: ["Más agua", "Retirar platos", "Tengo una alergia"],
  },
  {
    tag: "Cuenta y reseñas",
    title: "Pide la cuenta y deja su opinión en el mismo lugar.",
    text: "El cliente solicita el cobro desde la mesa. Conecta el enlace de reseñas de tu ficha de Google y su opinión llega directo, con el QR también en la boleta.",
    bg: "/hero/bg-mesa.webp", img: "/app/resena.webp",
    alt: "Pantalla de reseña con calificación de cinco estrellas",
    chips: ["Solicitar cobro", "Enlace de reseñas de Google", "Calificaciones en tu panel"],
  },
];

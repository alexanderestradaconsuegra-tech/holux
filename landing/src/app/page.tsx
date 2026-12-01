import type { Metadata } from "next";
import Landing from "@/components/holu/Landing";

import { faqs } from "@/lib/faqs";

const TITLE = "HOLU: carta QR y sistema para restaurantes en Chile | 30 días gratis";
const DESCRIPTION = "Carta QR con fotos, pantalla de cocina y administración con caja, propinas y boleta electrónica. Tus clientes piden desde el celular y tu cocina lo ve al instante. Prueba 30 días gratis, sin tarjeta.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "carta QR para restaurantes",
    "carta digital QR restaurante",
    "software para restaurantes Chile",
    "sistema de pedidos para restaurantes",
    "pantalla de cocina restaurante",
    "sistema de caja restaurante",
    "boleta electrónica restaurante",
    "pedidos desde la mesa",
    "menú digital con fotos",
    "app para restaurantes",
    "HOLU restaurante",
  ],
  metadataBase: new URL("https://holu.pro"),
  alternates: { canonical: "https://holu.pro" },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: "https://holu.pro",
    siteName: "HOLU",
    locale: "es_CL",
    type: "website",
    images: [{ url: "https://holu.pro/og.jpg", width: 1200, height: 630, alt: "HOLU: carta QR, cocina y administración para restaurantes" }],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: ["https://holu.pro/og.jpg"],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-video-preview": -1, "max-image-preview": "large", "max-snippet": -1 },
  },
};

// Datos estructurados. No hay aggregateRating a propósito: no tenemos reseñas reales que respaldarlo.
const jsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "HOLU",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web",
    inLanguage: "es-CL",
    description: DESCRIPTION,
    url: "https://holu.pro",
    offers: [
      { "@type": "Offer", name: "HOLU Básico mensual", price: "14900", priceCurrency: "CLP", availability: "https://schema.org/InStock", description: "Carta QR, cocina y administración, con 30 días gratis al registrarte" },
      { "@type": "Offer", name: "HOLU Básico anual", price: "142800", priceCurrency: "CLP", availability: "https://schema.org/InStock", description: "Plan Básico anual: equivale a $11.900 al mes" },
      { "@type": "Offer", name: "HOLU Completo mensual", price: "19900", priceCurrency: "CLP", availability: "https://schema.org/InStock", description: "Todo lo del Básico más delivery, con 30 días gratis al registrarte" },
      { "@type": "Offer", name: "HOLU Completo anual", price: "190800", priceCurrency: "CLP", availability: "https://schema.org/InStock", description: "Plan Completo anual: equivale a $15.900 al mes" },
    ],
    featureList: [
      "Carta digital QR por mesa, con fotos y alérgenos",
      "Pedidos en tiempo real con notas por plato",
      "Pantalla de cocina",
      "Toma de pedidos del camarero y venta de mostrador",
      "Caja con turnos, propinas y cuenta dividida",
      "Boleta electrónica con cuenta propia de Tuu",
    ],
  },
  {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: faqs.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  },
];

export default function Page() {
  return (
    <>
      {jsonLd.map((d) => (
        <script key={d["@type"]} type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(d) }} />
      ))}
      <Landing />
    </>
  );
}

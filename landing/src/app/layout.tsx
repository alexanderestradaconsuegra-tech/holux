import type { Metadata, Viewport } from "next";
// Fuentes autoalojadas (sin Google Fonts en el build ni en tiempo de carga; solo se descargan si se usan).
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "@fontsource-variable/inter/wght.css";

export const metadata: Metadata = {
  title: "HOLU",
};

export const viewport: Viewport = {
  themeColor: "#f6f0e4",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es-CL">
      <body style={{ margin: 0, padding: 0 }}>{children}</body>
    </html>
  );
}

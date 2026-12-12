import type { Metadata } from "next";
import "./globals.css";
import Providers from "./providers";

export const metadata: Metadata = {
  title: "Incidencias RSA",
  description: "Gestión de incidencias — Residencial Santa Aurelia",
  icons: { icon: { url: "/ico.png", type: "image/png" }, apple: "/ico.png" },
};

// Se ejecuta antes de pintar para evitar el parpadeo de tema/aspecto al cargar.
const SCRIPT_APARIENCIA = `(function(){try{var t=localStorage.getItem("rsa-tema");var o=t==="oscuro"||(t!=="claro"&&window.matchMedia("(prefers-color-scheme: dark)").matches);var e=document.documentElement;e.dataset.tema=o?"oscuro":"claro";e.dataset.aspecto=localStorage.getItem("rsa-aspecto")==="moderno"?"moderno":"actual";}catch(x){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SCRIPT_APARIENCIA }} />
      </head>
      <body className="min-h-screen">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}

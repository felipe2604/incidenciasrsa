"use client";
import Link from "next/link";
import { LayoutGrid, Table2 } from "lucide-react";

// La preferencia se guarda en una cookie para que el servidor pueda pintar
// la vista elegida sin parpadeo la próxima vez que se abra el listado.
function recordar(vista: string) {
  document.cookie = `rsa-vista=${vista}; path=/; max-age=31536000; samesite=lax`;
}

export default function SelectorVista({ vista, hrefTarjetas, hrefTabla }: { vista: "tarjetas" | "tabla"; hrefTarjetas: string; hrefTabla: string }) {
  const opciones = [
    { valor: "tarjetas" as const, etiqueta: "Tarjetas", href: hrefTarjetas, Icono: LayoutGrid },
    { valor: "tabla" as const, etiqueta: "Tabla", href: hrefTabla, Icono: Table2 },
  ];
  return (
    <div role="group" aria-label="Vista del listado" className="flex shrink-0 items-center gap-1 rounded-md border border-gray-200 bg-white p-1 text-xs">
      {opciones.map(({ valor, etiqueta, href, Icono }) => (
        <Link key={valor} href={href} onClick={() => recordar(valor)} aria-current={vista === valor ? "true" : undefined}
          className={`flex items-center gap-1.5 rounded px-2 py-1.5 font-medium transition ${vista === valor ? "bg-gray-800 text-white" : "text-gray-600 hover:bg-gray-100"}`}>
          <Icono size={15} aria-hidden="true" />{etiqueta}
        </Link>
      ))}
    </div>
  );
}

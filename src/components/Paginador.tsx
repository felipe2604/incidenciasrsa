import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { TAMANOS_PAGINA, enlaceConParametros, type PaginaResultado } from "@/lib/paginacion";

type Parametros = Record<string, string | undefined>;

// Ventana de números de página alrededor de la actual, con la primera y la última siempre visibles.
function numerosVisibles(actual: number, total: number): (number | "…")[] {
  const conjunto = new Set([1, total, actual - 1, actual, actual + 1].filter((n) => n >= 1 && n <= total));
  const ordenados = [...conjunto].sort((a, b) => a - b);
  return ordenados.flatMap((numero, indice) => (indice > 0 && numero - ordenados[indice - 1] > 1 ? ["…" as const, numero] : [numero]));
}

export default function Paginador({ pagina, parametros, tamano }: { pagina: PaginaResultado<unknown>; parametros: Parametros; tamano: number }) {
  const enlace = (numero: number) => enlaceConParametros("/incidencias", parametros, { pagina: numero > 1 ? String(numero) : undefined });
  const claseBase = "flex h-9 min-w-9 items-center justify-center rounded-md border px-2 text-sm";
  return (
    <nav aria-label="Paginación del listado" className="mt-4 flex flex-col items-center justify-between gap-3 sm:flex-row">
      <p className="text-sm text-gray-600" aria-live="polite">
        {pagina.total === 0 ? "Sin resultados" : `Mostrando ${pagina.desde}–${pagina.hasta} de ${pagina.total}`}
      </p>
      {pagina.totalPaginas > 1 && (
        <ul className="flex items-center gap-1">
          <li>
            {pagina.pagina > 1 ? (
              <Link href={enlace(pagina.pagina - 1)} aria-label="Página anterior" className={`${claseBase} hover:bg-marca-100/50`}><ChevronLeft size={16} aria-hidden="true" /></Link>
            ) : <span aria-hidden="true" className={`${claseBase} opacity-40`}><ChevronLeft size={16} /></span>}
          </li>
          {numerosVisibles(pagina.pagina, pagina.totalPaginas).map((numero, indice) => (
            <li key={`${numero}-${indice}`}>
              {numero === "…" ? <span className="px-1 text-gray-500">…</span> : (
                <Link href={enlace(numero)} aria-label={`Página ${numero}`} aria-current={numero === pagina.pagina ? "page" : undefined}
                  className={`${claseBase} ${numero === pagina.pagina ? "border-marca-500 bg-marca-600 font-semibold text-white" : "hover:bg-marca-100/50"}`}>{numero}</Link>
              )}
            </li>
          ))}
          <li>
            {pagina.pagina < pagina.totalPaginas ? (
              <Link href={enlace(pagina.pagina + 1)} aria-label="Página siguiente" className={`${claseBase} hover:bg-marca-100/50`}><ChevronRight size={16} aria-hidden="true" /></Link>
            ) : <span aria-hidden="true" className={`${claseBase} opacity-40`}><ChevronRight size={16} /></span>}
          </li>
        </ul>
      )}
      <div className="flex items-center gap-2 text-sm text-gray-600">
        <span>Por página:</span>
        {TAMANOS_PAGINA.map((opcion) => (
          <Link key={opcion} href={enlaceConParametros("/incidencias", parametros, { tamano: String(opcion), pagina: undefined })}
            aria-current={opcion === tamano ? "true" : undefined}
            className={`rounded-md px-2 py-1 ${opcion === tamano ? "bg-gray-800 font-semibold text-white" : "hover:bg-marca-100/50"}`}>{opcion}</Link>
        ))}
      </div>
    </nav>
  );
}

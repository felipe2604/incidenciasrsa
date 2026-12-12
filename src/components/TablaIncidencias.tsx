import Link from "next/link";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { COLORES_ESTADO, ETIQUETAS_ESTADO, type CampoOrden, type OpcionCatalogo } from "@/lib/constants";
import { enlaceConParametros } from "@/lib/paginacion";
import type { IncidenciaProyectada } from "@/lib/types";

type Parametros = Record<string, string | undefined>;

const COLUMNAS: { titulo: string; campo?: CampoOrden }[] = [
  { titulo: "Código", campo: "id" },
  { titulo: "Título", campo: "titulo" },
  { titulo: "Estado", campo: "estado" },
  { titulo: "Prioridad", campo: "prioridad" },
  { titulo: "Ubicación" },
  { titulo: "Responsable", campo: "responsable" },
  { titulo: "Alta", campo: "fecha" },
  { titulo: "Plazo", campo: "prevista" },
];

const CLASE_PRIORIDAD: Record<string, string> = { URGENTE: "font-semibold text-red-700", ALTA: "font-medium text-marca-700" };

export function sentidoPorDefecto(orden: string): "asc" | "desc" {
  return orden === "fecha" ? "desc" : "asc";
}

function formatearFechaIso(fecha: string) {
  const instante = Date.parse(fecha);
  return Number.isFinite(instante) ? new Date(instante).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric" }) : "";
}

function formatearPlazo(fecha: string) {
  const [anio, mes, dia] = String(fecha || "").slice(0, 10).split("-");
  return anio && mes && dia ? `${dia}/${mes}/${anio}` : "";
}

function ubicacion(incidencia: IncidenciaProyectada, catalogos: { BLOQUES: OpcionCatalogo[]; ZONAS: OpcionCatalogo[] }) {
  return incidencia.tipoUbicacion === "BLOQUE" ?
    catalogos.BLOQUES.find((opcion) => opcion.codigo === incidencia.bloque)?.etiqueta || incidencia.bloque :
    catalogos.ZONAS.find((opcion) => opcion.codigo === incidencia.zonaComun)?.etiqueta || incidencia.zonaComun;
}

export default function TablaIncidencias({ incidencias, catalogos, parametros }: {
  incidencias: IncidenciaProyectada[];
  catalogos: { BLOQUES: OpcionCatalogo[]; ZONAS: OpcionCatalogo[] };
  parametros: Parametros;
}) {
  const orden = parametros.orden || "fecha";
  const sentido = parametros.dir === "asc" || parametros.dir === "desc" ? parametros.dir : sentidoPorDefecto(orden);
  const hoy = new Date().toISOString().slice(0, 10);

  return (
    <div className="overflow-x-auto rounded-md border border-marca-200 bg-white shadow-sm">
      <table className="w-full min-w-[820px] text-left text-sm">
        <caption className="sr-only">Listado de incidencias. Pulse una cabecera para ordenar.</caption>
        <thead className="border-b border-marca-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-600">
          <tr>
            {COLUMNAS.map(({ titulo, campo }) => {
              const activa = !!campo && campo === orden;
              const siguiente = activa ? (sentido === "asc" ? "desc" : "asc") : sentidoPorDefecto(campo || "");
              const Icono = !activa ? ChevronsUpDown : sentido === "asc" ? ArrowUp : ArrowDown;
              return (
                <th key={titulo} scope="col" className="whitespace-nowrap px-3 py-2 font-semibold"
                  aria-sort={activa ? (sentido === "asc" ? "ascending" : "descending") : undefined}>
                  {campo ? (
                    <Link href={enlaceConParametros("/incidencias", parametros, { orden: campo, dir: siguiente, pagina: undefined })}
                      className={`inline-flex items-center gap-1 hover:underline ${activa ? "text-marca-700" : ""}`}>
                      {titulo}<Icono size={13} aria-hidden="true" />
                    </Link>
                  ) : titulo}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-marca-100">
          {incidencias.map((i) => {
            const vencida = !!i.fechaPrevistaActuacion && formatearPlazo(i.fechaPrevistaActuacion) !== "" &&
              i.fechaPrevistaActuacion.slice(0, 10) < hoy && !["RESUELTA", "CERRADA", "CANCELADA"].includes(i.estado);
            return (
              <tr key={i.idIncidencia} className="hover:bg-marca-100/30">
                <td className="whitespace-nowrap px-3 py-2 text-gray-600">{i.idIncidencia}</td>
                <td className="max-w-xs px-3 py-2">
                  <Link href={`/incidencias/${i.idIncidencia}`} className="break-words font-medium hover:underline">{i.titulo}</Link>
                </td>
                <td className="px-3 py-2">
                  <span className={`whitespace-nowrap rounded-full px-2 py-1 text-xs ${COLORES_ESTADO[i.estado] || "bg-marca-200"}`}>{ETIQUETAS_ESTADO[i.estado] || i.estado}</span>
                </td>
                <td className={`px-3 py-2 ${CLASE_PRIORIDAD[i.prioridad] || ""}`}>{i.prioridad}</td>
                <td className="px-3 py-2 text-gray-600">{ubicacion(i, catalogos) || "—"}</td>
                <td className="px-3 py-2 text-gray-600">{i.responsableNombre || "—"}</td>
                <td className="whitespace-nowrap px-3 py-2 text-gray-600">{formatearFechaIso(i.fechaCreacion)}</td>
                <td className={`whitespace-nowrap px-3 py-2 ${vencida ? "font-semibold text-red-700" : "text-gray-600"}`}>{formatearPlazo(i.fechaPrevistaActuacion) || "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

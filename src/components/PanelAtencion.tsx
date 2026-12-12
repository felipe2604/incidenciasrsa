import Link from "next/link";
import { CheckCheck, Clock3, UserRoundCheck } from "lucide-react";
import { COLORES_ESTADO, ETIQUETAS_ESTADO } from "@/lib/constants";
import type { AtencionUsuario, GrupoAtencion } from "@/lib/panel";

const GRUPOS = [
  { clave: "vencidas", titulo: "Vencidas", vacio: "No tienes incidencias vencidas.", filtro: "MIS_VENCIDAS", Icono: Clock3, acento: "text-red-700" },
  { clave: "asignadas", titulo: "Asignadas a ti", vacio: "No tienes incidencias abiertas asignadas.", filtro: "ASIGNADAS_A_MI", Icono: UserRoundCheck, acento: "text-marca-700" },
  { clave: "porValidar", titulo: "Por validar", vacio: "No hay incidencias esperando tu validación.", filtro: "POR_VALIDAR", Icono: CheckCheck, acento: "text-blue-700" },
] as const;

function formatearFecha(fecha: string) {
  const [anio, mes, dia] = fecha.split("-");
  return anio && mes && dia ? `${dia}/${mes}/${anio}` : fecha;
}

function Tarjeta({ titulo, vacio, filtro, Icono, acento, grupo }: (typeof GRUPOS)[number] & { grupo: GrupoAtencion }) {
  return (
    <section className="flex min-w-0 flex-col rounded-md border border-marca-200 bg-white p-3 shadow-sm" aria-label={titulo}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h4 className={`flex items-center gap-2 text-sm font-semibold ${acento}`}>
          <Icono size={17} aria-hidden="true" />{titulo}
        </h4>
        <span className="rounded-full bg-marca-100/50 px-2 py-0.5 text-xs font-semibold text-gray-700">{grupo.total}</span>
      </div>
      {grupo.items.length === 0 ? (
        <p className="py-2 text-sm text-gray-500">{vacio}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-marca-100">
          {grupo.items.map((item) => (
            <li key={item.idIncidencia}>
              <Link href={`/incidencias/${item.idIncidencia}`} className="block rounded-md p-2 hover:bg-marca-100/30">
                <span className="block break-words text-sm font-medium">{item.titulo}</span>
                <span className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                  <span className={`rounded-full px-2 py-0.5 ${COLORES_ESTADO[item.estado] || "bg-marca-200"}`}>{ETIQUETAS_ESTADO[item.estado] || item.estado}</span>
                  <span>{item.idIncidencia}</span>
                  {item.fechaPrevista && (
                    <span className={item.vencida ? "font-semibold text-red-700" : ""}>
                      {item.vencida ? "Venció el " : "Plazo "}{formatearFecha(item.fechaPrevista)}
                    </span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {grupo.total > grupo.items.length && (
        <Link href={`/incidencias?filtroRapido=${filtro}`} className="mt-2 self-start text-sm font-medium text-marca-600 underline">
          Ver las {grupo.total}
        </Link>
      )}
    </section>
  );
}

export default function PanelAtencion({ atencion }: { atencion: AtencionUsuario }) {
  const hayPendiente = atencion.vencidas.total + atencion.asignadas.total + atencion.porValidar.total > 0;
  return (
    <section className="mb-6" aria-labelledby="titulo-atencion">
      <h3 id="titulo-atencion" className="mb-2 text-lg font-semibold">Requiere tu atención</h3>
      {!hayPendiente && <p className="mb-2 text-sm text-gray-500">Estás al día: no tienes nada pendiente.</p>}
      <div className="grid gap-3 md:grid-cols-3">
        {GRUPOS.map((grupo) => <Tarjeta key={grupo.clave} {...grupo} grupo={atencion[grupo.clave]} />)}
      </div>
    </section>
  );
}

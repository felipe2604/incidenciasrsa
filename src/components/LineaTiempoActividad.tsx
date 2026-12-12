import { CirclePlus, MessageSquare, Paperclip, Pencil, RefreshCw } from "lucide-react";
import type { EventoActividad, TipoEventoActividad } from "@/lib/actividad";

const ICONOS: Record<TipoEventoActividad, typeof Pencil> = {
  CREACION: CirclePlus, COMENTARIO: MessageSquare, ESTADO: RefreshCw, EDICION: Pencil, ARCHIVO: Paperclip,
};

const COLORES: Record<TipoEventoActividad, string> = {
  CREACION: "bg-green-200 text-green-900",
  COMENTARIO: "bg-blue-200 text-blue-900",
  ESTADO: "bg-orange-200 text-orange-900",
  EDICION: "bg-gray-200 text-gray-800",
  ARCHIVO: "bg-purple-200 text-purple-900",
};

function formatearFecha(fecha: string) {
  return new Date(fecha).toLocaleString("es-ES", { timeZone: "Europe/Madrid", dateStyle: "short", timeStyle: "short" });
}

export default function LineaTiempoActividad({ eventos }: { eventos: EventoActividad[] }) {
  if (eventos.length === 0) return <p className="text-sm text-gray-500">Sin actividad registrada.</p>;
  return (
    <ol className="relative flex flex-col gap-4 before:absolute before:bottom-2 before:left-4 before:top-2 before:w-px before:bg-marca-200 before:content-['']">
      {eventos.map((evento) => {
        const Icono = ICONOS[evento.tipo];
        return (
          <li key={evento.id} className="relative flex gap-3">
            <span className={`z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${COLORES[evento.tipo]}`}>
              <Icono size={15} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-sm">
                {evento.autor && <span className="font-semibold">{evento.autor} </span>}
                {evento.tipo !== "COMENTARIO" && <span className="text-gray-600">{evento.autor ? evento.texto.charAt(0).toLowerCase() + evento.texto.slice(1) : evento.texto}</span>}
                <time dateTime={evento.fecha} className="ml-1 text-xs text-gray-500">· {formatearFecha(evento.fecha)}</time>
              </p>
              {evento.tipo === "COMENTARIO" && (
                <p className="mt-1 whitespace-pre-wrap break-words rounded-md bg-marca-100/30 p-2 text-sm">{evento.texto}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

import { ETIQUETAS_ESTADO, HOJAS, type Estado } from "./constants";
import { leerFilasComoObjetos } from "./sheets";

export type TipoEventoActividad = "CREACION" | "COMENTARIO" | "ESTADO" | "EDICION" | "ARCHIVO";

export interface EventoActividad {
  id: string;
  tipo: TipoEventoActividad;
  fecha: string;
  autor: string;
  texto: string;
}

export interface EventoAuditoria { fecha: string; accion: string; detalle: string; usuario: string }

interface EntradaActividad {
  incidencia: { idIncidencia: string; fechaCreacion: string; creador: string };
  comentarios: { id_comentario?: string; fecha?: string; usuario?: string; texto?: string }[];
  archivos: { id_archivo?: string; nombre_original?: string; fecha_subida?: string; usuario_subida?: string }[];
  auditoria: EventoAuditoria[];
  // Convierte un identificador o correo de usuario en su nombre visible.
  nombre: (id: string, email?: string) => string;
}

// Una edición registrada en el mismo instante que un cambio de estado es la
// misma acción (guardar el formulario con otro estado): solo se muestra el cambio.
const VENTANA_FUSION_MS = 10_000;

function instante(fecha: string | undefined): number {
  const valor = Date.parse(fecha || "");
  return Number.isFinite(valor) ? valor : 0;
}

export function construirActividad({ incidencia, comentarios, archivos, auditoria, nombre }: EntradaActividad): EventoActividad[] {
  const eventos: EventoActividad[] = [];
  // El resolvedor devuelve "Desconocido" cuando el ID es ambiguo; en ese caso se usa el valor por defecto.
  const resolver = (id: string, porDefecto: string) => {
    const resuelto = nombre(id);
    return resuelto === "Desconocido" ? porDefecto : resuelto;
  };
  if (incidencia.fechaCreacion) {
    eventos.push({ id: `creacion-${incidencia.idIncidencia}`, tipo: "CREACION", fecha: incidencia.fechaCreacion, autor: incidencia.creador, texto: "Creó la incidencia" });
  }
  for (const comentario of comentarios) {
    eventos.push({
      id: `comentario-${comentario.id_comentario}`, tipo: "COMENTARIO", fecha: String(comentario.fecha || ""),
      autor: resolver(String(comentario.usuario || ""), String(comentario.usuario || "Desconocido")),
      texto: String(comentario.texto || ""),
    });
  }
  for (const archivo of archivos) {
    eventos.push({
      id: `archivo-${archivo.id_archivo}`, tipo: "ARCHIVO", fecha: String(archivo.fecha_subida || ""),
      autor: resolver(String(archivo.usuario_subida || ""), ""),
      texto: `Adjuntó «${archivo.nombre_original || "archivo"}»`,
    });
  }
  const cambiosEstado = auditoria.filter((evento) => evento.accion === "CAMBIAR_ESTADO");
  for (const evento of auditoria) {
    const resuelto = evento.usuario ? nombre("", evento.usuario) : "";
    const autor = resuelto === "Desconocido" ? evento.usuario : resuelto;
    if (evento.accion === "CAMBIAR_ESTADO") {
      const codigo = /Nuevo estado:\s*(\S+)/.exec(evento.detalle)?.[1] || "";
      const etiqueta = ETIQUETAS_ESTADO[codigo as Estado] || codigo;
      eventos.push({ id: `estado-${evento.fecha}-${codigo}`, tipo: "ESTADO", fecha: evento.fecha, autor, texto: etiqueta ? `Cambió el estado a «${etiqueta}»` : "Cambió el estado" });
    } else if (evento.accion === "EDITAR_INCIDENCIA") {
      const fusionada = cambiosEstado.some((estado) => Math.abs(instante(estado.fecha) - instante(evento.fecha)) <= VENTANA_FUSION_MS);
      if (!fusionada) eventos.push({ id: `edicion-${evento.fecha}`, tipo: "EDICION", fecha: evento.fecha, autor, texto: "Editó la incidencia" });
    }
  }
  return eventos
    .filter((evento) => instante(evento.fecha) > 0)
    .sort((a, b) => instante(a.fecha) - instante(b.fecha));
}

// Solo se leen las acciones que se muestran; el resto de la auditoría no sale de aquí.
export async function listarEventosAuditoria(idIncidencia: string): Promise<EventoAuditoria[]> {
  const datos = await leerFilasComoObjetos(HOJAS.AUDITORIA);
  return datos.filas
    .map(({ objeto }) => objeto)
    .filter((fila) => fila.entidad === "INCIDENCIA" && fila.id_entidad === idIncidencia &&
      (fila.accion === "CAMBIAR_ESTADO" || fila.accion === "EDITAR_INCIDENCIA"))
    .map((fila) => ({ fecha: String(fila.fecha || ""), accion: String(fila.accion), detalle: String(fila.detalle || ""), usuario: String(fila.usuario || "") }));
}

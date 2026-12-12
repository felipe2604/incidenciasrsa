import { ESTADOS, ESTADOS_PENDIENTES, ESTADOS_SIN_TRABAJO_PENDIENTE, HOJAS, PRIORIDADES, TIPO_UBICACION, type Estado } from "./constants";
import { leerFilasComoObjetos } from "./sheets";
import { esResponsable, incidenciaEnAmbito } from "./permissions";
import { estaArchivada, estaVencida, obtenerResolverNombres, requiereValidacion } from "./incidencias";
import type { Incidencia, Usuario } from "./types";

export interface IncidenciaReciente {
  idIncidencia: string;
  titulo: string;
  estado: Estado;
  fecha: string;
  creador: string;
}

export interface ItemAtencion {
  idIncidencia: string;
  titulo: string;
  estado: Estado;
  prioridad: string;
  fechaPrevista: string;
  vencida: boolean;
}

export interface GrupoAtencion {
  total: number;
  items: ItemAtencion[];
}

// "Requiere tu atención": lo que cada persona tiene pendiente de hacer.
export interface AtencionUsuario {
  asignadas: GrupoAtencion;
  vencidas: GrupoAtencion;
  porValidar: GrupoAtencion;
}

export const MAX_ITEMS_ATENCION = 5;

export interface DatosPanel {
  totalAbiertas: number;
  urgentes: number;
  pendientes: number;
  vencidas: number;
  asignadasAMi: number;
  finalizadas: number;
  porEstado: Record<string, number>;
  porZona: Record<string, number>;
  porBloque: Record<string, number>;
  recientes: IncidenciaReciente[];
  atencion: AtencionUsuario;
}

function aItemAtencion(inc: Incidencia, hoy: string): ItemAtencion {
  return {
    idIncidencia: inc.id_incidencia, titulo: inc.titulo, estado: inc.estado, prioridad: inc.prioridad,
    fechaPrevista: String(inc.fecha_prevista_actuacion || "").slice(0, 10), vencida: estaVencida(inc, hoy),
  };
}

function grupoAtencion(lista: Incidencia[], hoy: string, comparar: (a: Incidencia, b: Incidencia) => number): GrupoAtencion {
  return { total: lista.length, items: lista.slice().sort(comparar).slice(0, MAX_ITEMS_ATENCION).map((inc) => aItemAtencion(inc, hoy)) };
}

// Primero las más urgentes y, a igual prioridad, las de plazo más cercano (sin plazo al final).
function porUrgencia(a: Incidencia, b: Incidencia): number {
  const prioridad = PRIORIDADES.indexOf(b.prioridad) - PRIORIDADES.indexOf(a.prioridad);
  if (prioridad) return prioridad;
  const plazoA = String(a.fecha_prevista_actuacion || "9999").slice(0, 10);
  const plazoB = String(b.fecha_prevista_actuacion || "9999").slice(0, 10);
  return plazoA.localeCompare(plazoB);
}

export function calcularAtencion(actor: Usuario, incidencias: Incidencia[], hoy = new Date().toISOString().slice(0, 10)): AtencionUsuario {
  const abiertas = incidencias.filter((inc) => !ESTADOS_SIN_TRABAJO_PENDIENTE.includes(inc.estado));
  const asignadas = abiertas.filter((inc) => esResponsable(actor, inc));
  return {
    asignadas: grupoAtencion(asignadas, hoy, (a, b) => Number(estaVencida(b, hoy)) - Number(estaVencida(a, hoy)) || porUrgencia(a, b)),
    vencidas: grupoAtencion(asignadas.filter((inc) => estaVencida(inc, hoy)), hoy,
      (a, b) => String(a.fecha_prevista_actuacion).slice(0, 10).localeCompare(String(b.fecha_prevista_actuacion).slice(0, 10))),
    porValidar: grupoAtencion(incidencias.filter((inc) => requiereValidacion(actor, inc)), hoy,
      (a, b) => String(a.fecha_ultima_modificacion || "").localeCompare(String(b.fecha_ultima_modificacion || ""))),
  };
}

// Equivalente a obtenerPanelCliente del backend Apps Script: agrega los
// indicadores del panel principal a partir de las incidencias en el ámbito
// del usuario (misma regla de visibilidad que el listado).
export async function obtenerDatosPanel(actor: Usuario): Promise<DatosPanel> {
  const [datos, nombre] = await Promise.all([leerFilasComoObjetos(HOJAS.INCIDENCIAS), obtenerResolverNombres()]);
  const incidencias = datos.filas
    .map((f) => f.objeto as Incidencia)
    .filter((inc) => incidenciaEnAmbito(actor, inc))
    .filter((inc) => !estaArchivada(inc));

  const hoy = new Date().toISOString().slice(0, 10);
  const estaAbierta = (inc: Incidencia) => !ESTADOS_SIN_TRABAJO_PENDIENTE.includes(inc.estado);
  const abiertas = incidencias.filter(estaAbierta);

  const porEstado: Record<string, number> = {};
  const porZona: Record<string, number> = {};
  const porBloque: Record<string, number> = {};

  for (const inc of abiertas) {
    porEstado[inc.estado] = (porEstado[inc.estado] || 0) + 1;
    if (inc.tipo_ubicacion === TIPO_UBICACION.ZONA_COMUN && inc.zona_comun) {
      porZona[inc.zona_comun] = (porZona[inc.zona_comun] || 0) + 1;
    }
    if (inc.tipo_ubicacion === TIPO_UBICACION.BLOQUE && inc.bloque) {
      porBloque[inc.bloque] = (porBloque[inc.bloque] || 0) + 1;
    }
  }

  const recientes: IncidenciaReciente[] = incidencias
    .slice()
    .sort((a, b) => String(b.fecha_ultima_modificacion).localeCompare(String(a.fecha_ultima_modificacion)))
    .slice(0, 8)
    .map((inc) => ({
      idIncidencia: inc.id_incidencia,
      titulo: inc.titulo,
      estado: inc.estado,
      fecha: inc.fecha_ultima_modificacion,
      creador: nombre(inc.usuario_creador, inc.usuario_creador_email),
    }));

  return {
    totalAbiertas: abiertas.length,
    urgentes: abiertas.filter((inc) => inc.prioridad === "URGENTE").length,
    pendientes: abiertas.filter((inc) => ESTADOS_PENDIENTES.includes(inc.estado)).length,
    vencidas: abiertas.filter((inc) => estaVencida(inc, hoy)).length,
    asignadasAMi: abiertas.filter((inc) => esResponsable(actor, inc)).length,
    finalizadas: incidencias.filter((inc) => inc.estado === ESTADOS.RESUELTA || inc.estado === ESTADOS.CERRADA).length,
    porEstado,
    porZona,
    porBloque,
    recientes,
    atencion: calcularAtencion(actor, incidencias, hoy),
  };
}

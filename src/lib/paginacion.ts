export const TAMANOS_PAGINA = [10, 20, 50] as const;
export const TAMANO_PAGINA_POR_DEFECTO = 20;

export interface PaginaResultado<T> {
  items: T[];
  pagina: number;
  totalPaginas: number;
  total: number;
  desde: number;
  hasta: number;
}

function entero(valor: string | undefined): number {
  return /^\d{1,6}$/.test(valor || "") ? Number(valor) : NaN;
}

export function leerPaginacion(parametros: Record<string, string | undefined>): { pagina: number; tamano: number } {
  const tamano = entero(parametros.tamano);
  const pagina = entero(parametros.pagina);
  return {
    pagina: Number.isFinite(pagina) && pagina >= 1 ? pagina : 1,
    tamano: (TAMANOS_PAGINA as readonly number[]).includes(tamano) ? tamano : TAMANO_PAGINA_POR_DEFECTO,
  };
}

// Una página fuera de rango se ajusta a la última para no mostrar una lista vacía.
export function paginar<T>(lista: T[], pagina: number, tamano: number): PaginaResultado<T> {
  const total = lista.length;
  const totalPaginas = Math.max(1, Math.ceil(total / tamano));
  const actual = Math.min(Math.max(1, pagina), totalPaginas);
  const inicio = (actual - 1) * tamano;
  const items = lista.slice(inicio, inicio + tamano);
  return { items, pagina: actual, totalPaginas, total, desde: total === 0 ? 0 : inicio + 1, hasta: inicio + items.length };
}

// Construye una URL conservando los parámetros actuales; un valor undefined/"" elimina el parámetro.
export function enlaceConParametros(base: string, parametros: Record<string, string | undefined>, cambios: Record<string, string | undefined> = {}): string {
  const resultado = new URLSearchParams();
  for (const [clave, valor] of Object.entries({ ...parametros, ...cambios })) {
    if (valor) resultado.set(clave, valor);
  }
  const consulta = resultado.toString();
  return consulta ? `${base}?${consulta}` : base;
}

// Parámetros que definen QUÉ incidencias se ven (no cómo se muestran).
export const CLAVES_FILTRO = ["texto", "estado", "prioridad", "categoria", "bloque", "zona", "fechaDesde", "fechaHasta", "campoFecha", "filtroRapido"] as const;

export function consultaDeFiltros(parametros: Record<string, string | undefined>): string {
  const resultado = new URLSearchParams();
  for (const clave of CLAVES_FILTRO) {
    if (parametros[clave]) resultado.set(clave, parametros[clave]!);
  }
  return resultado.toString();
}

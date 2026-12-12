import { after } from "next/server";
import { HOJAS } from "./constants";
import { agregarFila, obtenerEncabezados } from "./sheets";

// Registro de auditoría — puerto de Auditoria.gs. No lanza si falla: un fallo
// al auditar nunca debe impedir la operación de negocio que se está auditando.
async function escribirAuditoria(
  accion: string,
  entidad: string,
  idEntidad: string,
  detalle: string,
  resultado: "OK" | "ERROR",
  usuario?: string
): Promise<void> {
  try {
    const encabezados = await obtenerEncabezados(HOJAS.AUDITORIA, usuario ? ["usuario"] : []);
    await agregarFila(HOJAS.AUDITORIA, encabezados, {
      id_auditoria: `AUD-${Date.now()}`,
      fecha: new Date().toISOString(),
      usuario: usuario || "",
      accion,
      entidad,
      id_entidad: idEntidad,
      detalle,
      resultado,
    });
  } catch {
    // Silenciado intencionadamente: ver comentario superior.
  }
}

// El apunte se escribe en segundo plano: `after` mantiene viva la función
// serverless hasta que termina, pero la respuesta al usuario no espera por él.
// Fuera de una petición (scripts, pruebas) `after` no está disponible y se espera.
export async function registrarAuditoria(
  accion: string,
  entidad: string,
  idEntidad: string,
  detalle: string,
  resultado: "OK" | "ERROR",
  usuario?: string
): Promise<void> {
  const escritura = escribirAuditoria(accion, entidad, idEntidad, detalle, resultado, usuario);
  try {
    after(escritura);
  } catch {
    await escritura;
  }
}

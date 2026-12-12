"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Bookmark, Trash2 } from "lucide-react";

interface FiltroGuardado { id: string; nombre: string; consulta: string }

const MAXIMO = 10;

// Los filtros se guardan en este navegador (localStorage), separados por cuenta.
export default function FiltrosGuardados({ correo, consultaActual }: { correo: string; consultaActual: string }) {
  const clave = `rsa-filtros:${correo.toLowerCase()}`;
  const [guardados, setGuardados] = useState<FiltroGuardado[]>([]);
  const [nombre, setNombre] = useState("");
  const [mensaje, setMensaje] = useState("");

  useEffect(() => {
    try {
      const datos = JSON.parse(localStorage.getItem(clave) || "[]");
      if (Array.isArray(datos)) {
        setGuardados(datos.filter((d): d is FiltroGuardado => typeof d?.id === "string" && typeof d?.nombre === "string" && typeof d?.consulta === "string"));
      }
    } catch { /* Sin almacenamiento local no hay filtros guardados. */ }
  }, [clave]);

  function persistir(lista: FiltroGuardado[]) {
    setGuardados(lista);
    try { localStorage.setItem(clave, JSON.stringify(lista)); } catch { setMensaje("No se pudo guardar en este navegador."); }
  }

  function guardar(evento: React.FormEvent) {
    evento.preventDefault();
    const limpio = nombre.trim().slice(0, 40);
    if (!limpio || !consultaActual) return;
    if (guardados.length >= MAXIMO && !guardados.some((g) => g.nombre.toLowerCase() === limpio.toLowerCase())) {
      setMensaje(`Solo se pueden guardar ${MAXIMO} filtros. Elimine alguno primero.`);
      return;
    }
    const resto = guardados.filter((g) => g.nombre.toLowerCase() !== limpio.toLowerCase());
    persistir([...resto, { id: String(Date.now()), nombre: limpio, consulta: consultaActual }]);
    setNombre("");
    setMensaje(`Filtro «${limpio}» guardado.`);
  }

  return (
    <details className="mb-3 rounded-md border border-marca-200 bg-white p-3 text-sm">
      <summary className="flex cursor-pointer items-center gap-2 font-medium">
        <Bookmark size={16} aria-hidden="true" />Mis filtros guardados{guardados.length > 0 && ` (${guardados.length})`}
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        {guardados.length === 0 ? (
          <p className="text-gray-500">Aún no ha guardado ninguno. Aplique unos filtros y póngales un nombre para reutilizarlos.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {guardados.map((filtro) => (
              <li key={filtro.id} className={`flex items-center overflow-hidden rounded-md border ${filtro.consulta === consultaActual ? "border-marca-500" : "border-marca-200"}`}>
                <Link href={`/incidencias?${filtro.consulta}`} className="px-3 py-1.5 font-medium hover:bg-marca-100/50">{filtro.nombre}</Link>
                <button type="button" aria-label={`Eliminar el filtro ${filtro.nombre}`} title="Eliminar"
                  onClick={() => persistir(guardados.filter((g) => g.id !== filtro.id))}
                  className="border-l border-marca-200 px-2 py-1.5 text-red-700 hover:bg-red-50"><Trash2 size={14} aria-hidden="true" /></button>
              </li>
            ))}
          </ul>
        )}
        <form onSubmit={guardar} className="flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 basis-48 text-xs font-medium">Guardar los filtros actuales como
            <input value={nombre} onChange={(e) => setNombre(e.target.value)} maxLength={40} disabled={!consultaActual}
              placeholder={consultaActual ? "Por ejemplo: Urgentes del bloque 2" : "Aplique primero algún filtro"}
              className="mt-1 w-full rounded-md border p-2 text-sm disabled:bg-gray-100" />
          </label>
          <button type="submit" disabled={!consultaActual || !nombre.trim()}
            className="rounded-md bg-marca-600 px-4 py-2 text-sm font-medium text-white hover:bg-marca-700 disabled:opacity-50">Guardar</button>
        </form>
        {mensaje && <p role="status" className="text-gray-600">{mensaje}</p>}
      </div>
    </details>
  );
}

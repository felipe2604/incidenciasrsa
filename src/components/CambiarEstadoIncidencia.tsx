"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ETIQUETAS_ESTADO, type Estado } from "@/lib/constants";

// En pantallas pequeñas (barra fija inferior) se usa un selector compacto;
// en las grandes, un botón por cada estado al que se puede pasar.
export default function CambiarEstadoIncidencia({
  idIncidencia,
  transicionesPosibles,
}: {
  idIncidencia: string;
  transicionesPosibles: string[];
}) {
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [seleccion, setSeleccion] = useState("");

  async function cambiar(nuevoEstado: string) {
    setEnviando(true);
    setError("");
    try {
      const resp = await fetch(`/api/incidencias/${idIncidencia}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: nuevoEstado }),
      });
      const json = await resp.json();
      if (!json.ok) {
        setError(json.message || "No se pudo cambiar el estado.");
        return;
      }
      setSeleccion("");
      router.refresh();
    } catch {
      setError("No se pudo cambiar el estado. Compruebe su conexión.");
    } finally {
      setEnviando(false);
    }
  }

  const etiqueta = (estado: string) => ETIQUETAS_ESTADO[estado as Estado] || estado;

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <span className="hidden text-sm text-gray-500 sm:inline">Cambiar estado:</span>
      <div className="flex items-center gap-2 sm:hidden">
        <label htmlFor="estado-nuevo" className="sr-only">Nuevo estado</label>
        <select id="estado-nuevo" value={seleccion} onChange={(e) => setSeleccion(e.target.value)} disabled={enviando}
          className="max-w-[11rem] rounded-md border p-2 text-sm">
          <option value="">Cambiar estado…</option>
          {transicionesPosibles.map((estado) => <option key={estado} value={estado}>{etiqueta(estado)}</option>)}
        </select>
        <button type="button" disabled={!seleccion || enviando} onClick={() => cambiar(seleccion)}
          className="rounded-md bg-marca-500 px-3 py-2 text-sm font-semibold text-white hover:bg-marca-600 disabled:opacity-50">Aplicar</button>
      </div>
      <div className="hidden flex-wrap items-center gap-2 sm:flex">
        {transicionesPosibles.map((estado) => (
          <button
            key={estado}
            disabled={enviando}
            onClick={() => cambiar(estado)}
            className="rounded-md border border-marca-400 px-3 py-1 text-sm hover:bg-marca-100 disabled:opacity-50"
          >
            {etiqueta(estado)}
          </button>
        ))}
      </div>
      {error && <p role="alert" className="w-full text-sm text-marca-700">{error}</p>}
    </div>
  );
}

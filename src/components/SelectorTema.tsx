"use client";
import { useEffect, useState } from "react";
import { Monitor, Moon, Sun } from "lucide-react";

type Preferencia = "claro" | "oscuro" | "sistema";

const OPCIONES: { valor: Preferencia; etiqueta: string; Icono: typeof Sun }[] = [
  { valor: "claro", etiqueta: "Claro", Icono: Sun },
  { valor: "oscuro", etiqueta: "Oscuro", Icono: Moon },
  { valor: "sistema", etiqueta: "Según el sistema", Icono: Monitor },
];

function aplicar(preferencia: Preferencia) {
  const oscuro = preferencia === "oscuro" || (preferencia === "sistema" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.tema = oscuro ? "oscuro" : "claro";
}

export default function SelectorTema() {
  const [preferencia, setPreferencia] = useState<Preferencia>("sistema");

  useEffect(() => {
    let guardada: Preferencia = "sistema";
    try {
      const valor = localStorage.getItem("rsa-tema");
      if (valor === "claro" || valor === "oscuro") guardada = valor;
    } catch { /* Sin almacenamiento local se sigue el tema del sistema. */ }
    setPreferencia(guardada);
    aplicar(guardada);
  }, []);

  useEffect(() => {
    if (preferencia !== "sistema") return;
    const medio = window.matchMedia("(prefers-color-scheme: dark)");
    const alCambiar = () => aplicar("sistema");
    medio.addEventListener("change", alCambiar);
    return () => medio.removeEventListener("change", alCambiar);
  }, [preferencia]);

  function seleccionar(valor: Preferencia) {
    setPreferencia(valor);
    aplicar(valor);
    try { localStorage.setItem("rsa-tema", valor); } catch { /* El tema sigue funcionando sin almacenamiento local. */ }
  }

  return (
    <div role="group" aria-label="Tema de color" className="flex shrink-0 items-center gap-1 rounded-md border border-gray-200 bg-white p-1 text-xs">
      {OPCIONES.map(({ valor, etiqueta, Icono }) => (
        <button key={valor} type="button" title={`Tema ${etiqueta.toLowerCase()}`} aria-label={`Tema ${etiqueta.toLowerCase()}`}
          aria-pressed={preferencia === valor} onClick={() => seleccionar(valor)}
          className={`flex items-center rounded p-1.5 transition ${preferencia === valor ? "bg-gray-800 text-white" : "text-gray-600 hover:bg-gray-100"}`}>
          <Icono size={15} aria-hidden="true" />
        </button>
      ))}
    </div>
  );
}

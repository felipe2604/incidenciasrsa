"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, X } from "lucide-react";

export interface ImagenGaleria { idArchivo: string; nombre: string }

const urlImagen = (idArchivo: string) => `/api/archivos/${idArchivo}/descarga`;

// Miniaturas con visor ampliado: flechas o deslizar para cambiar, Esc para cerrar.
export default function GaleriaImagenes({ imagenes }: { imagenes: ImagenGaleria[] }) {
  const [abierta, setAbierta] = useState<number | null>(null);
  const dialogo = useRef<HTMLDivElement>(null);
  const botonCerrar = useRef<HTMLButtonElement>(null);
  const origen = useRef<HTMLElement | null>(null);
  const inicioToque = useRef<number | null>(null);

  const mover = useCallback((paso: number) => {
    setAbierta((actual) => (actual === null ? null : (actual + paso + imagenes.length) % imagenes.length));
  }, [imagenes.length]);

  const cerrar = useCallback(() => {
    setAbierta(null);
    origen.current?.focus();
  }, []);

  const estaAbierta = abierta !== null;
  useEffect(() => {
    if (!estaAbierta) return;
    const overflowPrevio = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    botonCerrar.current?.focus();
    function teclado(evento: KeyboardEvent) {
      if (evento.key === "Escape") cerrar();
      else if (evento.key === "ArrowLeft") mover(-1);
      else if (evento.key === "ArrowRight") mover(1);
      else if (evento.key === "Tab") {
        // Mantiene el foco dentro del visor mientras está abierto.
        const controles = dialogo.current?.querySelectorAll<HTMLElement>("button, a[href]");
        if (!controles?.length) return;
        const primero = controles[0];
        const ultimo = controles[controles.length - 1];
        if (evento.shiftKey && document.activeElement === primero) { evento.preventDefault(); ultimo.focus(); }
        else if (!evento.shiftKey && document.activeElement === ultimo) { evento.preventDefault(); primero.focus(); }
      }
    }
    document.addEventListener("keydown", teclado);
    return () => { document.removeEventListener("keydown", teclado); document.body.style.overflow = overflowPrevio; };
  }, [estaAbierta, cerrar, mover]);

  if (imagenes.length === 0) return null;
  const actual = abierta !== null ? imagenes[abierta] : null;

  return (
    <>
      <ul className="flex flex-wrap gap-3">
        {imagenes.map((imagen, indice) => (
          <li key={imagen.idArchivo}>
            <button type="button" title={imagen.nombre} aria-label={`Ampliar ${imagen.nombre}`}
              onClick={(evento) => { origen.current = evento.currentTarget; setAbierta(indice); }}>
              {/* Las imágenes requieren cookie de sesión, por eso se usa <img> directo en vez de next/image */}
              <img src={urlImagen(imagen.idArchivo)} alt={imagen.nombre} loading="lazy" decoding="async"
                className="h-28 w-28 rounded-md border border-marca-200 object-cover transition hover:opacity-80" />
            </button>
          </li>
        ))}
      </ul>
      {actual && (
        <div ref={dialogo} role="dialog" aria-modal="true" aria-label={`Visor de imágenes: ${actual.nombre}`}
          className="fixed inset-0 z-[60] flex flex-col bg-black/90 text-white"
          onClick={cerrar}
          onTouchStart={(evento) => { inicioToque.current = evento.touches[0].clientX; }}
          onTouchEnd={(evento) => {
            if (inicioToque.current === null || imagenes.length < 2) return;
            const desplazamiento = evento.changedTouches[0].clientX - inicioToque.current;
            inicioToque.current = null;
            if (Math.abs(desplazamiento) > 60) mover(desplazamiento > 0 ? -1 : 1);
          }}>
          <div className="flex items-center justify-between gap-3 p-3" onClick={(evento) => evento.stopPropagation()}>
            <p className="min-w-0 truncate text-sm" aria-live="polite">
              {actual.nombre}{imagenes.length > 1 && <span className="ml-2 text-white/60">{(abierta ?? 0) + 1} / {imagenes.length}</span>}
            </p>
            <div className="flex shrink-0 items-center gap-2">
              <a href={urlImagen(actual.idArchivo)} target="_blank" rel="noreferrer" title="Abrir original en otra pestaña"
                className="flex items-center gap-1 rounded-md border border-white/30 px-3 py-1.5 text-sm hover:bg-white/10">
                <ExternalLink size={15} aria-hidden="true" /><span className="hidden sm:inline">Original</span>
              </a>
              <button ref={botonCerrar} type="button" onClick={cerrar} aria-label="Cerrar visor"
                className="rounded-md border border-white/30 p-1.5 hover:bg-white/10"><X size={18} aria-hidden="true" /></button>
            </div>
          </div>
          <div className="relative flex min-h-0 flex-1 items-center justify-center px-2 pb-4">
            {imagenes.length > 1 && (
              <button type="button" onClick={(evento) => { evento.stopPropagation(); mover(-1); }} aria-label="Imagen anterior"
                className="absolute left-2 z-10 rounded-full bg-black/60 p-2 hover:bg-black/80"><ChevronLeft size={24} aria-hidden="true" /></button>
            )}
            <img key={actual.idArchivo} src={urlImagen(actual.idArchivo)} alt={actual.nombre}
              className="max-h-full max-w-full object-contain" onClick={(evento) => evento.stopPropagation()} />
            {imagenes.length > 1 && (
              <button type="button" onClick={(evento) => { evento.stopPropagation(); mover(1); }} aria-label="Imagen siguiente"
                className="absolute right-2 z-10 rounded-full bg-black/60 p-2 hover:bg-black/80"><ChevronRight size={24} aria-hidden="true" /></button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

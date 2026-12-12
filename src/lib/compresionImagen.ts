import { LIMITES } from "./constants";

// Las imágenes de hasta 1 MB y de un tipo admitido se envían tal cual. Las
// mayores se reducen (dimensión máxima y calidad JPEG) hasta quedar por debajo
// de 1 MB; los PDF nunca se tocan. Solo se puede invocar desde componentes
// cliente (usa FileReader/Image/canvas).
export interface ArchivoComprimido {
  base64: string;
  tipoMime: string;
  nombre: string;
}

const DIMENSION_MAXIMA = 1600;
const CALIDADES = [0.85, 0.75, 0.65, 0.55];
const DIMENSION_MINIMA = 400;

// Imagen que hay que reducir o convertir a JPEG: supera 1 MB o su formato no está admitido.
export function requiereProcesarImagen(archivo: { type: string; size: number }): boolean {
  return /^image\//.test(archivo.type) &&
    (archivo.size > LIMITES.IMAGEN_MAX_BYTES || !(LIMITES.TIPOS_ARCHIVO_PERMITIDOS as readonly string[]).includes(archivo.type));
}

function bytesDeDataUrl(dataUrl: string): number {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const relleno = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;
  return Math.floor((base64.length * 3) / 4) - relleno;
}

function leerComoDataUrl(archivo: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result));
    lector.onerror = () => reject(new Error("No se pudo leer el archivo."));
    lector.readAsDataURL(archivo);
  });
}

function cargarImagen(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const imagen = new Image();
    imagen.onload = () => resolve(imagen);
    imagen.onerror = () => reject(new Error("No se pudo leer la imagen."));
    imagen.src = dataUrl;
  });
}

function dibujarJpeg(imagen: HTMLImageElement, dimensionMaxima: number, calidad: number): string {
  const escala = Math.min(1, dimensionMaxima / Math.max(imagen.width, imagen.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.max(1, Math.round(imagen.width * escala));
  lienzo.height = Math.max(1, Math.round(imagen.height * escala));
  const contexto = lienzo.getContext("2d");
  if (!contexto) throw new Error("No se pudo procesar la imagen.");
  // JPEG no admite transparencia: se pinta sobre blanco para que no salga negro.
  contexto.fillStyle = "#ffffff";
  contexto.fillRect(0, 0, lienzo.width, lienzo.height);
  contexto.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
  return lienzo.toDataURL("image/jpeg", calidad);
}

export async function comprimirImagen(archivo: File): Promise<ArchivoComprimido> {
  const original = await leerComoDataUrl(archivo);
  if (!requiereProcesarImagen(archivo)) {
    return { base64: original.split(",")[1], tipoMime: archivo.type, nombre: archivo.name };
  }
  const imagen = await cargarImagen(original);
  let dimension = DIMENSION_MAXIMA;
  let resultado = "";
  while (true) {
    for (const calidad of CALIDADES) {
      resultado = dibujarJpeg(imagen, dimension, calidad);
      if (bytesDeDataUrl(resultado) <= LIMITES.IMAGEN_MAX_BYTES) break;
    }
    if (bytesDeDataUrl(resultado) <= LIMITES.IMAGEN_MAX_BYTES || dimension <= DIMENSION_MINIMA) break;
    dimension = Math.max(DIMENSION_MINIMA, Math.round(dimension * 0.8));
  }
  if (bytesDeDataUrl(resultado) > LIMITES.IMAGEN_MAX_BYTES) throw new Error("No se pudo reducir la imagen por debajo de 1 MB.");
  return { base64: resultado.split(",")[1], tipoMime: "image/jpeg", nombre: archivo.name.replace(/\.[^.]+$/, "") + ".jpg" };
}

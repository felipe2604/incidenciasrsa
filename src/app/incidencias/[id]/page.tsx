import { MessageSquare } from "lucide-react";
import { obtenerUsuarioActual } from "@/lib/sesion";
import { listarComentarios, obtenerIncidenciaDetalle, obtenerResolverNombres } from "@/lib/incidencias";
import { listarArchivosPorIncidencia } from "@/lib/archivos";
import { construirActividad, listarEventosAuditoria } from "@/lib/actividad";
import { esCreador, puedeCambiarEstado, puedeColaborar, tienePermiso, transicionesPermitidas } from "@/lib/permissions";
import { obtenerCatalogos } from "@/lib/catalogos";
import { ETIQUETAS_ESTADO, COLORES_ESTADO, ROLES, type Estado } from "@/lib/constants";
import AccesoDenegado from "@/components/AccesoDenegado";
import FormularioComentario from "@/components/FormularioComentario";
import CambiarEstadoIncidencia from "@/components/CambiarEstadoIncidencia";
import ModalEditarIncidencia from "@/components/ModalEditarIncidencia";
import UbicacionCategoriaIncidencia from "@/components/UbicacionCategoriaIncidencia";
import EliminarIncidenciaBoton from "@/components/EliminarIncidenciaBoton";
import GaleriaImagenes from "@/components/GaleriaImagenes";
import LineaTiempoActividad from "@/components/LineaTiempoActividad";

export default async function DetalleIncidenciaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let actor;
  try {
    actor = await obtenerUsuarioActual();
  } catch (e) {
    return <AccesoDenegado mensaje={(e as Error).message} />;
  }

  let incidencia;
  try {
    incidencia = await obtenerIncidenciaDetalle(actor, id);
  } catch (e) {
    return <AccesoDenegado mensaje={(e as Error).message} />;
  }

  const [comentarios, archivos, catalogos, nombre, auditoria] = await Promise.all([
    listarComentarios(actor, id),
    listarArchivosPorIncidencia(actor, id),
    obtenerCatalogos(),
    obtenerResolverNombres(),
    // La línea de tiempo es un añadido: si la auditoría no se puede leer, el detalle sigue funcionando.
    listarEventosAuditoria(id).catch(() => []),
  ]);
  // Solo se exponen campos no sensibles de cada archivo: la URL real del blob
  // nunca llega al navegador, las descargas pasan por /api/archivos/[id]/descarga.
  const archivosSeguro = archivos.map((a) => ({
    idArchivo: a.id_archivo as string,
    nombreOriginal: a.nombre_original as string,
    tipoMime: a.tipo_mime as string,
  }));
  const imagenes = archivosSeguro.filter((a) => a.tipoMime?.startsWith("image/")).map((a) => ({ idArchivo: a.idArchivo, nombre: a.nombreOriginal }));
  const documentos = archivosSeguro.filter((a) => !a.tipoMime?.startsWith("image/"));

  const actividad = construirActividad({
    incidencia: { idIncidencia: incidencia.idIncidencia, fechaCreacion: incidencia.fechaCreacion, creador: nombre(incidencia.usuarioCreador, incidencia.usuarioCreadorEmail) },
    comentarios, archivos, auditoria, nombre,
  });

  const puedeCambiarEstadoActual = puedeCambiarEstado(actor, {
    usuario_creador: incidencia.usuarioCreador,
    usuario_creador_email: incidencia.usuarioCreadorEmail,
    responsable: incidencia.responsable,
    responsable_email: incidencia.responsableEmail,
  });
  const transicionesPosibles = transicionesPermitidas(actor, incidencia.estado as Estado);
  const puedeEditar =
    tienePermiso(actor, "INCIDENCIAS_EDITAR") ||
    (tienePermiso(actor, "INCIDENCIAS_EDITAR_PROPIO_AMBITO") && esCreador(actor, { usuario_creador: incidencia.usuarioCreador, usuario_creador_email: incidencia.usuarioCreadorEmail }));
  const puedeComentar = tienePermiso(actor, "COMENTARIOS_CREAR") && puedeColaborar(actor, incidencia.usuarioCreador, incidencia.usuarioCreadorEmail);
  const puedeCambiar = puedeCambiarEstadoActual && transicionesPosibles.length > 0;
  const esAdmin = actor.rol === ROLES.ADMIN;
  const hayAcciones = puedeEditar || puedeCambiar || puedeComentar || esAdmin;

  return (
    <div className="flex flex-col gap-4 pb-28 sm:pb-0">
      <div className="rounded-md border border-marca-200 bg-white p-4 shadow-sm">
        <h2 className="min-w-0 break-words text-xl font-semibold">{incidencia.titulo}</h2>
        <p className="mt-1 text-sm text-gray-500">
          {incidencia.idIncidencia} · Prioridad {incidencia.prioridad}
        </p>
        <UbicacionCategoriaIncidencia incidencia={incidencia} catalogos={catalogos} />
        <dl className="mb-3 flex flex-wrap gap-x-8 gap-y-3 text-sm">
          <div><dt className="text-xs text-gray-500">Creada por</dt><dd className="break-words font-medium">{nombre(incidencia.usuarioCreador, incidencia.usuarioCreadorEmail)}</dd></div>
          <div><dt className="text-xs text-gray-500">Responsable</dt><dd className="break-words font-medium">{incidencia.responsableNombre || "Sin asignar"}</dd></div>
          {incidencia.fechaPrevistaActuacion && <div><dt className="text-xs text-gray-500">Fecha prevista de resolución</dt><dd className="font-medium"><time dateTime={incidencia.fechaPrevistaActuacion}>{new Date(incidencia.fechaPrevistaActuacion).toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" })}</time></dd></div>}
        </dl>
        <span
          className={`mt-2 inline-block rounded-full px-3 py-1 text-sm font-medium ${
            COLORES_ESTADO[incidencia.estado as Estado] || "bg-marca-200"
          }`}
        >
          {incidencia.archivada ? "Archivada · " : ""}{ETIQUETAS_ESTADO[incidencia.estado as Estado] || incidencia.estado}
        </span>
        <p className="mt-3 whitespace-pre-wrap text-gray-700">{incidencia.descripcion}</p>
      </div>

      {hayAcciones && (
        <div role="region" aria-label="Acciones de la incidencia"
          className="barra-acciones fixed inset-x-0 bottom-0 z-30 border-t border-marca-200 bg-white p-2 shadow-[0_-4px_14px_rgba(0,0,0,0.15)] sm:static sm:z-auto sm:rounded-md sm:border sm:p-4 sm:shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            {puedeCambiar && <CambiarEstadoIncidencia idIncidencia={incidencia.idIncidencia} transicionesPosibles={transicionesPosibles} />}
            <div className="ml-auto flex items-center gap-2">
              {puedeComentar && (
                <a href="#nuevo-comentario" className="flex items-center gap-2 rounded-md border border-marca-400 px-3 py-1.5 text-sm font-semibold text-marca-600 hover:bg-marca-500 hover:text-white">
                  <MessageSquare size={16} aria-hidden="true" />Comentar
                </a>
              )}
              {puedeEditar && (
                <ModalEditarIncidencia
                  idIncidencia={incidencia.idIncidencia}
                  catalogos={catalogos}
                  estadosPermitidos={puedeCambiarEstadoActual ? transicionesPosibles : []}
                  valoresIniciales={{
                    titulo: incidencia.titulo,
                    descripcion: incidencia.descripcion,
                    tipoUbicacion: incidencia.tipoUbicacion,
                    bloque: incidencia.bloque,
                    planta: incidencia.planta,
                    zonaComun: incidencia.zonaComun,
                    ubicacionDetalle: incidencia.ubicacionDetalle,
                    categoria: incidencia.categoria,
                    prioridad: incidencia.prioridad,
                    confidencial: incidencia.confidencial,
                    responsableEmail: incidencia.responsableEmail,
                    responsableNombre: incidencia.responsableNombre,
                    fechaPrevistaActuacion: incidencia.fechaPrevistaActuacion,
                    estado: incidencia.estado,
                  }}
                />
              )}
              {esAdmin && <EliminarIncidenciaBoton idIncidencia={incidencia.idIncidencia} titulo={incidencia.titulo} />}
            </div>
          </div>
        </div>
      )}

      <section className="rounded-md border border-marca-200 bg-white p-4 shadow-sm">
        <h3 className="mb-3 font-semibold">Archivos adjuntos</h3>
        {archivosSeguro.length === 0 ? (
          <p className="text-sm text-gray-500">Sin archivos.</p>
        ) : (
          <div className="flex flex-col gap-3">
            <GaleriaImagenes imagenes={imagenes} />
            {documentos.length > 0 && (
              <ul className="flex flex-col gap-1">
                {documentos.map((a) => (
                  <li key={a.idArchivo}>
                    <a
                      className="text-marca-600 underline"
                      href={`/api/archivos/${a.idArchivo}/descarga`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {a.nombreOriginal}
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="rounded-md border border-marca-200 bg-white p-4 shadow-sm" aria-labelledby="titulo-actividad">
        <h3 id="titulo-actividad" className="mb-3 font-semibold">Actividad</h3>
        <LineaTiempoActividad eventos={actividad} />
        {puedeComentar && <div id="nuevo-comentario" className="mt-4 scroll-mt-4 border-t border-marca-100 pt-1">
          <FormularioComentario idIncidencia={incidencia.idIncidencia} />
        </div>}
      </section>
    </div>
  );
}

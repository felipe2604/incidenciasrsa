const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function cargar(archivo, imports = {}) {
  const exports = {};
  const codigo = ts.transpileModule(fs.readFileSync(archivo, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  vm.runInNewContext(codigo, { exports, Buffer, Date, URLSearchParams, process: { env: { GOOGLE_SHEETS_SPREADSHEET_ID: "TEST" } }, require: (nombre) => imports[nombre] || require(nombre) });
  return exports;
}

const constantes = cargar("src/lib/constants.ts");
const permisos = cargar("src/lib/permissions.ts", { "./constants": constantes });
const claves = cargar("src/lib/password.ts");
const admin = { id_usuario: "ADMIN-TEST", email: "admin@example.invalid", rol: "ADMIN", activo: true };
const vocal = { id_usuario: "VOCAL-TEST", email: "vocal@example.invalid", rol: "VOCAL", activo: true, ambito_bloques: "B1", ambito_zonas: "PISCINA" };
const passwordPrueba = "Solo-pruebas-locales-123";

function entornoUsuarios(fila, anteriores = []) {
  const escrituras = [];
  const filas = [...anteriores, fila];
  const usuarios = cargar("src/lib/usuarios.ts", {
    "./constants": constantes, "./permissions": permisos, "./password": claves,
    "./sheets": {
      leerFilasComoObjetos: async () => ({ filas: filas.map((objeto, indice) => ({ objeto, numeroFila: indice + 2 })) }),
      obtenerEncabezados: async () => [],
      actualizarCelda: async (_hoja, indice, _encabezados, cambios) => { Object.assign(filas[indice - 2], cambios); escrituras.push(cambios); },
    },
    "./validaciones": { sanearTextoEntrada: (valor) => String(valor || "").trim() },
    "./auditoria": { registrarAuditoria: async () => {} },
  });
  return { usuarios, escrituras };
}

test("todos los roles habilitados entran con contraseña y deben cambiar la inicial", async () => {
  const hash = await claves.crearHashPassword(passwordPrueba);
  for (const rol of Object.values(constantes.ROLES)) {
    const { usuarios } = entornoUsuarios({ ...vocal, rol, password_hash: hash, acceso_password: true });
    const usuario = await usuarios.autenticarConPassword(vocal.email, passwordPrueba);
    assert.equal(usuario.rol, rol);
    assert.equal(usuario.cambio_password_obligatorio, true);
    assert.equal("password_hash" in usuario, false);
  }
});

test("se rechazan cuentas inactivas, acceso deshabilitado y contraseñas caducadas", async () => {
  const hash = await claves.crearHashPassword(passwordPrueba);
  for (const cambios of [{ activo: false }, { acceso_password: false }, { password_expira: "2020-01-01T00:00:00Z" }]) {
    const { usuarios } = entornoUsuarios({ ...vocal, password_hash: hash, acceso_password: true, ...cambios });
    assert.equal(await usuarios.autenticarConPassword(vocal.email, passwordPrueba), null);
  }
});

test("cinco fallos bloquean el acceso y el bloqueo caduca", async () => {
  const fila = { ...vocal, acceso_password: true, password_hash: await claves.crearHashPassword(passwordPrueba) };
  const { usuarios } = entornoUsuarios(fila);
  for (let intento = 0; intento < 5; intento++) assert.equal(await usuarios.autenticarConPassword(vocal.email, "incorrecta"), null);
  assert.ok(Date.parse(fila.auth_bloqueado_hasta) > Date.now());
  assert.equal(await usuarios.autenticarConPassword(vocal.email, passwordPrueba), null);
  fila.auth_bloqueado_hasta = new Date(Date.now() - 1000).toISOString();
  assert.ok(await usuarios.autenticarConPassword(vocal.email, passwordPrueba));
  assert.equal(fila.auth_intentos, 0);
});

test("ADMIN resetea sin exponer hashes y el cambio de contraseña revoca sesiones", async () => {
  const fila = { ...vocal };
  const { usuarios, escrituras } = entornoUsuarios(fila);
  await assert.rejects(() => usuarios.resetearPassword(vocal, vocal.id_usuario), (error) => error.codigo === "PERMISO_DENEGADO");
  assert.equal(escrituras.length, 0);
  await assert.rejects(() => usuarios.resetearPassword(admin, admin.id_usuario));
  const temporal = await usuarios.resetearPassword(admin, vocal.id_usuario);
  assert.ok(await claves.comprobarPassword(temporal, fila.password_hash));
  assert.equal(fila.cambio_password_obligatorio, true);
  assert.ok(Date.parse(fila.password_expira) > Date.now());
  const anterior = fila.version_sesion;
  const actor = await usuarios.buscarUsuarioPorEmail(vocal.email);
  await assert.rejects(() => usuarios.cambiarPasswordPropia(actor, "incorrecta", passwordPrueba));
  await assert.rejects(() => usuarios.cambiarPasswordPropia(actor, temporal, temporal));
  await usuarios.cambiarPasswordPropia(actor, temporal, passwordPrueba);
  assert.equal(fila.cambio_password_obligatorio, false);
  assert.equal(fila.password_expira, "");
  assert.notEqual(fila.version_sesion, anterior);
  assert.ok(await claves.comprobarPassword(passwordPrueba, fila.password_hash));
});

test("las operaciones rechazan sesión caducada, revocada y cambio pendiente", async () => {
  let usuario = { ...vocal, version_sesion: "actual", cambio_password_obligatorio: true };
  let session = { user: { email: vocal.email, versionSesion: "actual", expiraAcceso: Date.now() + 60000 } };
  const sesion = cargar("src/lib/sesion.ts", {
    "next-auth": { getServerSession: async () => session }, "@/auth": { authOptions: {} },
    "./usuarios": { buscarUsuarioPorEmail: async () => usuario }, "./configuracion": { obtenerParametro: async () => "FALSE" },
    "./permissions": permisos, "./constants": constantes,
  });
  await assert.rejects(() => sesion.obtenerUsuarioActual(), (error) => error.codigo === "CAMBIO_PASSWORD_OBLIGATORIO");
  assert.ok(await sesion.obtenerUsuarioActual({ permitirCambioPassword: true }));
  usuario = { ...usuario, cambio_password_obligatorio: false, version_sesion: "nueva" };
  await assert.rejects(() => sesion.obtenerUsuarioActual(), (error) => error.codigo === "ACCESO_NO_AUTORIZADO");
  session = { user: { email: vocal.email, versionSesion: "nueva", expiraAcceso: Date.now() - 1 } };
  await assert.rejects(() => sesion.obtenerUsuarioActual(), (error) => error.codigo === "ACCESO_NO_AUTORIZADO");
});

function entornoIncidencias(filas, usuarios = [admin, vocal], escrituras = []) {
  const sheets = {
    leerFilasComoObjetos: async (hoja) => ({ encabezados: [], filas: (hoja === "Usuarios" ? usuarios : filas).map((objeto, indice) => ({ objeto, numeroFila: indice + 2 })) }),
    obtenerEncabezados: async () => [],
    actualizarCelda: async (_hoja, indice, _encabezados, cambios) => { escrituras.push(cambios); return Object.assign(filas[indice - 2], cambios); },
    generarSiguienteId: async () => `TEST-NUEVA-${filas.length + 1}`,
    agregarFila: async (_hoja, _encabezados, objeto) => filas.push(objeto),
  };
  const validaciones = cargar("src/lib/validaciones.ts", { "./constants": constantes, "./permissions": permisos });
  const asignaciones = cargar("src/lib/asignaciones.ts", { "./constants": constantes, "./permissions": permisos, "./sheets": sheets });
  return cargar("src/lib/incidencias.ts", {
    "./constants": constantes, "./permissions": permisos, "./validaciones": validaciones, "./asignaciones": asignaciones,
    "./auditoria": { registrarAuditoria: async () => {} },
    "./sheets": sheets,
  });
}

const datosEdicionEstado = { titulo: "Incidencia editada", descripcion: "Descripción de prueba", tipoUbicacion: "BLOQUE", bloque: "B1", planta: "P1", categoria: "FONT", prioridad: "MEDIA" };

test("todos los perfiles cambian estado propio por separado y al guardar la edición", async () => {
  for (const rol of Object.values(constantes.ROLES)) {
    const actor = { ...vocal, rol };
    const fila = { id_incidencia: "ESTADO-PROPIO", usuario_creador: actor.id_usuario, usuario_creador_email: actor.email,
      tipo_ubicacion: "BLOQUE", bloque: "B1", estado: "ASIGNADA", titulo: "Original" };
    const escrituras = [];
    const lib = entornoIncidencias([fila], [actor], escrituras);
    await lib.cambiarEstadoIncidencia(actor, fila.id_incidencia, "EN_CURSO");
    assert.equal(fila.estado, "EN_CURSO");
    fila.estado = "ASIGNADA";
    escrituras.length = 0;
    await lib.actualizarIncidencia(actor, fila.id_incidencia, { ...datosEdicionEstado, estado: "EN_CURSO" });
    assert.equal(fila.estado, "EN_CURSO");
    assert.equal(fila.titulo, datosEdicionEstado.titulo);
    assert.equal(escrituras.length, 1);
  }
});

test("el selector de edición rechaza transiciones no permitidas y no guarda parcialmente", async () => {
  for (const rol of ["VOCAL", "COORDINADOR", "ADMINISTRADOR_FINCAS"]) {
    const actor = { ...vocal, rol };
    const fila = { id_incidencia: "EDICION-INVALIDA", usuario_creador: actor.id_usuario, usuario_creador_email: actor.email,
      tipo_ubicacion: "BLOQUE", bloque: "B1", estado: "REGISTRADA", titulo: "Original" };
    const escrituras = [];
    const lib = entornoIncidencias([fila], [actor], escrituras);
    await assert.rejects(() => lib.actualizarIncidencia(actor, fila.id_incidencia, { ...datosEdicionEstado, estado: "EN_CURSO" }),
      (error) => error.codigo === "ESTADO_INVALIDO");
    assert.equal(fila.titulo, "Original");
    assert.equal(fila.estado, "REGISTRADA");
    assert.equal(escrituras.length, 0);
    fila.estado = "CANCELADA";
    await assert.rejects(() => lib.actualizarIncidencia(actor, fila.id_incidencia, { ...datosEdicionEstado, estado: "REGISTRADA" }));
    assert.equal(escrituras.length, 0);
  }
});

test("estado propio en edición conserva el actual y actualiza resolución, reapertura y archivado", async () => {
  const fila = { id_incidencia: "FECHAS-ESTADO", usuario_creador: vocal.id_usuario, usuario_creador_email: vocal.email,
    tipo_ubicacion: "BLOQUE", bloque: "B1", estado: "EN_CURSO", archivada: false };
  const lib = entornoIncidencias([fila]);
  await lib.actualizarIncidencia(vocal, fila.id_incidencia, datosEdicionEstado);
  assert.equal(fila.estado, "EN_CURSO");
  await lib.actualizarIncidencia(vocal, fila.id_incidencia, { ...datosEdicionEstado, estado: "EN_CURSO" });
  assert.equal(fila.estado, "EN_CURSO");
  await lib.actualizarIncidencia(vocal, fila.id_incidencia, { ...datosEdicionEstado, estado: "RESUELTA" });
  assert.ok(fila.fecha_resolucion);
  assert.equal(fila.fecha_resolucion, fila.fecha_estado_final);
  assert.equal(fila.archivada, false);
  await lib.actualizarIncidencia(vocal, fila.id_incidencia, { ...datosEdicionEstado, estado: "REABIERTA" });
  assert.equal(fila.fecha_resolucion, "");
  assert.equal(fila.fecha_estado_final, "");
});

test("el responsable asignado cambia el estado, pero no edita incidencias ajenas; el cambio de responsable transfiere el permiso", async () => {
  for (const rol of ["VOCAL", "COORDINADOR", "ADMINISTRADOR_FINCAS"]) {
    const actor = { ...vocal, rol };
    const fila = { id_incidencia: "ESTADO-AJENO", usuario_creador: admin.id_usuario, usuario_creador_email: admin.email,
      responsable_email: actor.email, tipo_ubicacion: "BLOQUE", bloque: "B2", estado: "ASIGNADA", titulo: "Original" };
    const escrituras = [];
    const lib = entornoIncidencias([fila], [actor], escrituras);
    await assert.rejects(() => lib.actualizarIncidencia(actor, fila.id_incidencia, { ...datosEdicionEstado, estado: "EN_CURSO" }), (error) => error.codigo === "PERMISO_DENEGADO");
    assert.equal(escrituras.length, 0);
    await lib.cambiarEstadoIncidencia(actor, fila.id_incidencia, "EN_CURSO");
    assert.equal(fila.estado, "EN_CURSO");
    fila.responsable_email = "otra.persona@example.invalid";
    await assert.rejects(() => lib.cambiarEstadoIncidencia(actor, fila.id_incidencia, "RESUELTA"), (error) => error.codigo === "PERMISO_DENEGADO");
    assert.equal(fila.estado, "EN_CURSO");
  }
});

test("creador, responsable, ADMIN y PRESIDENTE cambian estado; un tercero no", () => {
  const inc = { usuario_creador: "U-CREA", usuario_creador_email: "crea@example.invalid", responsable: "U-RESP", responsable_email: "resp@example.invalid" };
  const como = (rol, id, email) => ({ ...vocal, rol, id_usuario: id, email, id_unico: true });
  assert.equal(permisos.puedeCambiarEstado(como("VOCAL", "U-CREA", "crea@example.invalid"), inc), true);
  assert.equal(permisos.puedeCambiarEstado(como("VOCAL", "U-RESP", "resp@example.invalid"), inc), true);
  assert.equal(permisos.puedeCambiarEstado(como("ADMIN", "U-X", "x@example.invalid"), inc), true);
  assert.equal(permisos.puedeCambiarEstado(como("PRESIDENTE", "U-Y", "y@example.invalid"), inc), true);
  assert.equal(permisos.puedeCambiarEstado(como("VOCAL", "U-Z", "z@example.invalid"), inc), false);
});

test("ADMIN y PRESIDENTE pueden salir de Cancelada a cualquier otro estado", async () => {
  for (const destino of Object.values(constantes.ESTADOS).filter((estado) => estado !== "CANCELADA")) {
    for (const rol of ["ADMIN", "PRESIDENTE"]) {
      const actor = { ...admin, rol };
      const fila = { id_incidencia: "CANCELADA-TEST", usuario_creador: admin.id_usuario, usuario_creador_email: admin.email,
        tipo_ubicacion: "BLOQUE", bloque: "B1", estado: "CANCELADA", fecha_resolucion: "2020-01-01", fecha_estado_final: "2020-01-01", archivada: true };
      const lib = entornoIncidencias([fila]);
      await lib.cambiarEstadoIncidencia(actor, fila.id_incidencia, destino);
      assert.equal(fila.estado, destino);
      assert.equal(fila.archivada, false);
      if (!["RESUELTA", "CERRADA"].includes(destino)) {
        assert.equal(fila.fecha_resolucion, "");
        assert.equal(fila.fecha_estado_final, "");
      }
    }
  }
  for (const rol of ["ADMINISTRADOR_FINCAS", "VOCAL", "COORDINADOR"]) {
    const actor = { ...vocal, rol };
    const fila = { id_incidencia: "CANCELADA-TEST", usuario_creador: actor.id_usuario, usuario_creador_email: actor.email,
      tipo_ubicacion: "BLOQUE", bloque: "B1", estado: "CANCELADA" };
    await assert.rejects(() => entornoIncidencias([fila]).cambiarEstadoIncidencia(actor, fila.id_incidencia, "REGISTRADA"));
    assert.equal(fila.estado, "CANCELADA");
  }
});

test("Registrada a En curso es exclusivo de ADMIN y PRESIDENTE y no permite estados inventados", async () => {
  for (const rol of Object.values(constantes.ROLES)) {
    const actor = { ...vocal, rol };
    const fila = { id_incidencia: "REGISTRADA-TEST", usuario_creador: actor.id_usuario, usuario_creador_email: actor.email,
      tipo_ubicacion: "BLOQUE", bloque: "B1", estado: "REGISTRADA" };
    const lib = entornoIncidencias([fila]);
    if (rol === "ADMIN" || rol === "PRESIDENTE") {
      await lib.cambiarEstadoIncidencia(actor, fila.id_incidencia, "EN_CURSO");
      assert.equal(fila.estado, "EN_CURSO");
    } else {
      await assert.rejects(() => lib.cambiarEstadoIncidencia(actor, fila.id_incidencia, "EN_CURSO"));
      assert.equal(fila.estado, "REGISTRADA");
    }
  }
  const fila = { id_incidencia: "CANCELADA-TEST", estado: "CANCELADA" };
  await assert.rejects(() => entornoIncidencias([fila]).cambiarEstadoIncidencia(admin, fila.id_incidencia, "INVENTADO"));
  assert.equal(fila.estado, "CANCELADA");
});

test("VOCAL tiene lectura estricta en las ajenas incluso asignadas, pero comenta las propias", async () => {
  const fila = { id_incidencia: "LECTURA-TEST", usuario_creador: admin.id_usuario, usuario_creador_email: admin.email,
    responsable: vocal.id_usuario, responsable_email: vocal.email, tipo_ubicacion: "BLOQUE", bloque: "B2", estado: "REGISTRADA" };
  const filas = [fila];
  const lib = entornoIncidencias(filas);
  assert.ok(await lib.obtenerIncidenciaDetalle(vocal, fila.id_incidencia));
  await assert.rejects(() => lib.agregarComentario(vocal, fila.id_incidencia, "Comentario"), (error) => error.codigo === "PERMISO_DENEGADO");
  assert.equal(filas.length, 1);
  fila.usuario_creador = vocal.id_usuario;
  fila.usuario_creador_email = vocal.email;
  await lib.agregarComentario(vocal, fila.id_incidencia, "Comentario propio");
  assert.equal(filas.length, 2);
  for (const rol of ["ADMIN", "PRESIDENTE", "COORDINADOR", "ADMINISTRADOR_FINCAS"]) {
    assert.equal(permisos.puedeColaborar({ ...vocal, rol }, admin.id_usuario, admin.email), true);
  }
});

test("VOCAL no puede registrar adjuntos en incidencias ajenas", async () => {
  let escrituras = 0;
  const archivos = cargar("src/lib/archivos.ts", {
    "./constants": constantes, "./permissions": permisos, "@vercel/blob": {}, "./auditoria": {},
    "./incidencias": { obtenerIncidenciaDetalle: async () => ({ usuarioCreador: admin.id_usuario, usuarioCreadorEmail: admin.email }) },
    "./sheets": { agregarFila: async () => { escrituras++; } },
  });
  await assert.rejects(() => archivos.registrarArchivo(vocal, { idIncidencia: "AJENA", nombreOriginal: "prueba.png", tipoMime: "image/png", tamanoBytes: 1, urlBlob: "https://example.invalid/prueba.png" }),
    (error) => error.codigo === "PERMISO_DENEGADO");
  assert.equal(escrituras, 0);
});

test("los adjuntos se insertan desde la columna A sin sobrescribir filas desplazadas", async () => {
  const cabeceras = ["id_archivo", "id_incidencia", "nombre_original", "tipo_mime", "url_blob"];
  const desplazada = ["", "", "", "", "", "", "ARC-anterior", "INC-anterior"];
  const filas = [cabeceras, ["ARC-1", "INC-1", "anterior.jpg", "image/jpeg", "https://blob.test/1"], [], desplazada];
  const api = {
    spreadsheets: {
      values: {
        get: async () => ({ data: { values: filas } }),
        append: async (solicitud) => {
          assert.equal(solicitud.range, "Archivos!A:A");
          assert.equal(solicitud.insertDataOption, "INSERT_ROWS");
          filas.splice(2, 0, Array.from(solicitud.requestBody.values[0]));
        },
      },
    },
  };
  const google = { auth: { JWT: class { async authorize() {} } }, sheets: () => api };
  const sheets = cargar("src/lib/sheets.ts", { googleapis: { google } });
  const archivos = cargar("src/lib/archivos.ts", {
    "./constants": constantes, "./permissions": permisos, "@vercel/blob": {},
    "./auditoria": { registrarAuditoria: async () => {} }, "./sheets": sheets,
    "./incidencias": { obtenerIncidenciaDetalle: async () => ({ usuarioCreador: admin.id_usuario, usuarioCreadorEmail: admin.email }) },
  });
  await archivos.registrarArchivo(admin, {
    idIncidencia: "INC-2", nombreOriginal: "foto.jpg", tipoMime: "image/jpeg",
    tamanoBytes: 123, urlBlob: "https://blob.test/2",
  });
  const resultado = await archivos.listarArchivosPorIncidencia(admin, "INC-2");
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].nombre_original, "foto.jpg");
  assert.equal(resultado[0].url_blob, "https://blob.test/2");
  assert.equal(filas[4], desplazada);
});

test("las imágenes de hasta 1 MB no se reducen y las mayores o de formato no admitido sí", () => {
  const { requiereProcesarImagen } = cargar("src/lib/compresionImagen.ts", { "./constants": constantes });
  const MB = 1024 * 1024;
  assert.equal(requiereProcesarImagen({ type: "image/jpeg", size: MB }), false);
  assert.equal(requiereProcesarImagen({ type: "image/png", size: 200 * 1024 }), false);
  assert.equal(requiereProcesarImagen({ type: "image/jpeg", size: MB + 1 }), true);
  assert.equal(requiereProcesarImagen({ type: "image/heic", size: 200 * 1024 }), true);
  assert.equal(requiereProcesarImagen({ type: "application/pdf", size: 5 * MB }), false);
});

test("las lecturas de Sheets se reutilizan, se invalidan al escribir y 'fresco' las salta", async () => {
  let lecturas = 0;
  let autorizaciones = 0;
  const hojas = { Archivos: [["id_archivo"], ["ARC-1"]] };
  const api = { spreadsheets: { values: {
    get: async ({ range }) => { lecturas++; return { data: { values: hojas[range.split("!")[0]] } }; },
    append: async ({ range, requestBody }) => { hojas[range.split("!")[0]].push(...requestBody.values); },
    batchUpdate: async () => {},
  } } };
  const google = { auth: { JWT: class { async authorize() { autorizaciones++; } } }, sheets: () => api };
  const sheets = cargar("src/lib/sheets.ts", { googleapis: { google } });
  assert.equal((await sheets.leerFilasComoObjetos("Archivos")).filas.length, 1);
  assert.equal((await sheets.leerFilasComoObjetos("Archivos")).filas.length, 1);
  assert.equal(lecturas, 1);
  await sheets.leerFilasComoObjetos("Archivos", { fresco: true });
  assert.equal(lecturas, 2);
  await sheets.agregarFila("Archivos", ["id_archivo"], { id_archivo: "ARC-2" });
  assert.equal((await sheets.leerFilasComoObjetos("Archivos")).filas.length, 2);
  assert.equal(lecturas, 3);
  const [primera] = (await sheets.leerFilasComoObjetos("Archivos")).filas;
  primera.objeto.id_archivo = "MODIFICADO";
  assert.equal((await sheets.leerFilasComoObjetos("Archivos")).filas[0].objeto.id_archivo, "ARC-1");
  assert.equal(autorizaciones, 1);
});

test("subir adjuntos a una ajena se rechaza antes de crear el Blob", async () => {
  let subidas = 0;
  const esquemas = cargar("src/lib/esquemas.ts", { "./constants": constantes });
  const api = cargar("src/lib/api.ts", { "./permissions": permisos });
  const ruta = cargar("src/app/api/archivos/route.ts", {
    "@/lib/sesion": { obtenerUsuarioActual: async () => vocal }, "@/lib/constants": constantes, "@/lib/esquemas": esquemas,
    "@/lib/permissions": permisos, "@/lib/api": api, "@/lib/archivos": {},
    "@/lib/incidencias": { obtenerIncidenciaDetalle: async () => ({ usuarioCreador: admin.id_usuario, usuarioCreadorEmail: admin.email }) },
    "@vercel/blob": { put: async () => { subidas++; } },
  });
  const request = new Request("http://localhost/api/archivos", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idIncidencia: "AJENA", nombreOriginal: "prueba.png", tipoMime: "image/png", contenidoBase64: "AA==" }) });
  const respuesta = await ruta.POST(request);
  assert.equal(respuesta.status, 403);
  assert.equal(subidas, 0);
});

test("crear asigna al creador por defecto y permite elegir cualquier cuenta activa", async () => {
  const filas = [];
  const lib = entornoIncidencias(filas);
  const datos = { titulo: "Nueva incidencia", descripcion: "Descripción", tipoUbicacion: "BLOQUE", bloque: "B1", planta: "P1", categoria: "FONT", prioridad: "MEDIA" };
  await lib.crearIncidencia(vocal, datos);
  assert.equal(filas[0].responsable_email, vocal.email);
  assert.equal(filas[0].usuario_creador_email, vocal.email);
  await lib.crearIncidencia(vocal, { ...datos, responsableEmail: admin.email, fechaPrevistaActuacion: "2026-12-01" });
  assert.equal(filas[1].responsable_email, admin.email);
  assert.equal(filas[1].responsable, admin.id_usuario);
  await assert.rejects(() => lib.crearIncidencia(vocal, { ...datos, responsableEmail: "inexistente@example.invalid" }));
  await assert.rejects(() => lib.crearIncidencia(vocal, { ...datos, fechaPrevistaActuacion: "2026-02-30" }));
});

test("asignar permite leer fuera de ámbito y cambiar estado, sin dar edición ni revelar descripciones confidenciales", async () => {
  const fila = { id_incidencia: "ASIGNADA", usuario_creador: admin.id_usuario, usuario_creador_email: admin.email, responsable: vocal.id_usuario,
    responsable_email: vocal.email, tipo_ubicacion: "BLOQUE", bloque: "B2", estado: "REGISTRADA", titulo: "Asignada", confidencial: true, descripcion: "Privada" };
  const lib = entornoIncidencias([fila]);
  assert.equal((await lib.listarIncidencias(vocal)).length, 1);
  assert.equal((await lib.obtenerIncidenciaDetalle(vocal, "ASIGNADA")).descripcion, "(Información confidencial)");
  await assert.rejects(() => lib.actualizarIncidencia(vocal, "ASIGNADA", {}), (error) => error.codigo === "PERMISO_DENEGADO");
  await lib.cambiarEstadoIncidencia(vocal, "ASIGNADA", "ASIGNADA");
  assert.equal(fila.estado, "ASIGNADA");
  const otra = { ...vocal, email: "otra@example.invalid", id_unico: false };
  assert.equal((await lib.listarIncidencias(otra)).length, 0);
});

function entornoNotificaciones(incidencias, registros = []) {
  const sheets = {
    leerFilasComoObjetos: async (hoja) => ({ filas: (hoja === "Incidencias" ? incidencias : registros).map((objeto) => ({ objeto })) }),
    obtenerEncabezados: async () => [],
    agregarFila: async (_hoja, _headers, objeto) => registros.push(objeto),
  };
  return cargar("src/lib/notificaciones.ts", { "./constants": constantes, "./permissions": permisos, "./incidencias": entornoIncidencias([]), "./sheets": sheets });
}

test("avisos propios de asignación, próximos dos días y vencidos excluyen cerradas y otras personas", () => {
  const filas = [
    { id_incidencia: "PROXIMA", responsable: vocal.id_usuario, responsable_email: vocal.email, titulo: "Próxima", estado: "EN_CURSO", fecha_creacion: "2026-10-01", fecha_prevista_actuacion: "2026-10-24" },
    { id_incidencia: "VENCIDA", responsable_email: vocal.email, titulo: "Vencida", estado: "ASIGNADA", fecha_creacion: "2026-10-01", fecha_prevista_actuacion: "2026-10-21" },
    { id_incidencia: "CERRADA", responsable_email: vocal.email, estado: "CERRADA", fecha_prevista_actuacion: "2026-10-21" },
    { id_incidencia: "OTRA", responsable: vocal.id_usuario, responsable_email: "otra@example.invalid", estado: "EN_CURSO", fecha_prevista_actuacion: "2026-10-21" },
  ];
  const lib = entornoNotificaciones(filas);
  const avisos = lib.construirNotificaciones(vocal, filas, new Set(), new Date("2026-10-22T10:00:00Z"));
  assert.equal(avisos.length, 4);
  assert.equal(avisos.filter((aviso) => aviso.tipo === "ASIGNACION").length, 2);
  assert.equal(avisos.filter((aviso) => aviso.tipo === "PROXIMA").length, 1);
  assert.equal(avisos.filter((aviso) => aviso.tipo === "VENCIDA").length, 1);
  assert.equal(avisos[0].tipo, "VENCIDA");
});

test("lectura de notificaciones es privada, persistente e idempotente", async () => {
  const registros = [];
  const filas = [{ id_incidencia: "ASIGNADA", responsable_email: vocal.email, titulo: "Asignada", estado: "REGISTRADA", fecha_creacion: "2026-10-01" }];
  const lib = entornoNotificaciones(filas, registros);
  const inicial = await lib.obtenerNotificaciones(vocal);
  await assert.rejects(() => lib.marcarNotificacionesLeidas(admin, [inicial[0].id]), (error) => error.codigo === "PERMISO_DENEGADO");
  assert.equal(registros.length, 0);
  await lib.marcarNotificacionesLeidas(vocal, [inicial[0].id]);
  assert.equal((await lib.obtenerNotificaciones(vocal))[0].leida, true);
  await lib.marcarNotificacionesLeidas(vocal, [inicial[0].id]);
  assert.equal(registros.length, 1);
  filas[0].fecha_asignacion = "2026-10-22T10:00:00Z";
  assert.equal((await lib.obtenerNotificaciones(vocal))[0].leida, false);
});

test("contadores distinguen IDs duplicados y solo ADMIN/PRESIDENTE pueden consultarlos", async () => {
  let lecturas = 0;
  const usuarios = [{ ...vocal, nombre: "Vocal" }, { ...admin, id_usuario: vocal.id_usuario, nombre: "Administrador" }];
  const filas = [
    { id_incidencia: "NUEVA", usuario_creador: vocal.id_usuario, usuario_creador_email: vocal.email, responsable: vocal.id_usuario, responsable_email: admin.email, estado: "EN_CURSO" },
    { id_incidencia: "CERRADA", usuario_creador_email: vocal.email, responsable_email: admin.email, estado: "CERRADA" },
    { id_incidencia: "HISTORICA", usuario_creador: vocal.id_usuario, responsable: vocal.id_usuario, estado: "REGISTRADA" },
  ];
  const lib = cargar("src/lib/estadisticasUsuarios.ts", { "./constants": constantes, "./permissions": permisos, "./incidencias": entornoIncidencias([]),
    "./sheets": { leerFilasComoObjetos: async (hoja) => { lecturas++; return { filas: (hoja === "Usuarios" ? usuarios : filas).map((objeto) => ({ objeto })) }; } } });
  await assert.rejects(() => lib.obtenerEstadisticasUsuarios(vocal), (error) => error.codigo === "PERMISO_DENEGADO");
  await assert.rejects(() => lib.obtenerEstadisticasUsuarios({ ...admin, rol: "ADMINISTRADOR_FINCAS" }), (error) => error.codigo === "PERMISO_DENEGADO");
  assert.equal(lecturas, 0);
  for (const rol of ["ADMIN", "PRESIDENTE"]) {
    const datos = await lib.obtenerEstadisticasUsuarios({ ...admin, rol });
    assert.equal(datos.usuarios.find((usuario) => usuario.email === vocal.email).creadas, 2);
    const asignado = datos.usuarios.find((usuario) => usuario.email === admin.email);
    assert.equal(asignado.asignadas, 2);
    assert.equal(asignado.abiertas, 1);
    assert.equal(datos.sinIdentificar, 1);
  }
  assert.equal(permisos.tienePermiso({ ...admin, rol: "PRESIDENTE" }, "USUARIOS_GESTIONAR"), false);
});

test("reasignar actualiza la lectura y no devuelve una incidencia fuera de ámbito al responsable anterior", async () => {
  const fila = { id_incidencia: "REASIGNADA", usuario_creador: admin.id_usuario, usuario_creador_email: admin.email, responsable_email: vocal.email,
    responsable: vocal.id_usuario, fecha_asignacion: "2026-01-01", tipo_ubicacion: "BLOQUE", bloque: "B2", planta: "P1", estado: "ASIGNADA", titulo: "Revisión" };
  const lib = entornoIncidencias([fila]);
  assert.equal((await lib.listarIncidencias(vocal)).length, 1);
  await lib.actualizarIncidencia(admin, "REASIGNADA", { titulo: "Revisión", descripcion: "Revisar acceso", tipoUbicacion: "BLOQUE", bloque: "B2", planta: "P1", categoria: "FONT", prioridad: "MEDIA", responsableEmail: admin.email });
  assert.equal(fila.responsable_email, admin.email);
  assert.notEqual(fila.fecha_asignacion, "2026-01-01");
  assert.equal((await lib.listarIncidencias(vocal)).length, 0);
});

test("el directorio de responsables solo devuelve nombres y correos de cuentas activas", async () => {
  const filas = [{ ...vocal, nombre: "Vocal", password_hash: "no-exponer", version_sesion: "no-exponer" }, { ...admin, activo: false }];
  const lib = cargar("src/lib/asignaciones.ts", { "./constants": constantes, "./permissions": permisos,
    "./sheets": { leerFilasComoObjetos: async () => ({ filas: filas.map((objeto) => ({ objeto })) }) } });
  const usuarios = await lib.listarUsuariosAsignables(vocal);
  assert.equal(usuarios.length, 1);
  assert.equal(Object.keys(usuarios[0]).sort().join(","), "email,nombre");
  await assert.rejects(() => lib.resolverResponsable(vocal, admin.email));
});

test("los plazos usan el día de Madrid y omiten fechas históricas inválidas", () => {
  const filas = [
    { id_incidencia: "MANANA", responsable_email: vocal.email, estado: "EN_CURSO", fecha_prevista_actuacion: "2026-10-24" },
    { id_incidencia: "INVALIDA", responsable_email: vocal.email, estado: "EN_CURSO", fecha_prevista_actuacion: "2026-02-30" },
  ];
  const lib = entornoNotificaciones(filas);
  const avisos = lib.construirNotificaciones(vocal, filas, new Set(), new Date("2026-10-22T23:30:00Z"));
  assert.equal(avisos.filter((aviso) => aviso.tipo === "PROXIMA")[0].detalle, "El plazo de resolución vence en 1 día.");
  assert.equal(avisos.filter((aviso) => aviso.idIncidencia === "INVALIDA").length, 1);
});

test("IDs históricos repetidos no conceden propiedad ni asignación sin correo", () => {
  const actor = { ...vocal, id_unico: false };
  assert.equal(permisos.esResponsable(actor, { responsable: vocal.id_usuario }), false);
  assert.equal(permisos.esCreador(actor, { usuario_creador: vocal.id_usuario }), false);
  assert.equal(permisos.esResponsable(actor, { responsable: vocal.id_usuario, responsable_email: vocal.email }), true);
  assert.equal(permisos.esCreador(actor, { usuario_creador: vocal.id_usuario, usuario_creador_email: vocal.email }), true);
});

const base = { id_incidencia: "TEST-1", usuario_creador: vocal.id_usuario, tipo_ubicacion: "BLOQUE", bloque: "B1", estado: "EN_CURSO", fecha_creacion: "2026-01-10T23:59:59Z", fecha_ultima_modificacion: "2026-02-10T10:00:00Z", titulo: "Incidencia" };

test("archivado a los 15 días, conservación del estado y reapertura", async () => {
  const ahora = Date.now();
  const fecha = new Date(ahora - 15 * 86400000).toISOString();
  const fila = { ...base, estado: "RESUELTA", fecha_estado_final: fecha, fecha_resolucion: fecha };
  const lib = entornoIncidencias([fila]);
  assert.equal(lib.estaArchivada(fila, ahora), true);
  assert.equal(lib.estaArchivada(fila, ahora - 1), false);
  assert.equal((await lib.listarIncidencias(admin)).length, 0);
  const historico = await lib.listarIncidencias(admin, { incluirArchivadas: true });
  assert.equal(historico.length, 1);
  assert.equal(historico[0].estado, "RESUELTA");
  assert.equal(historico[0].archivada, true);
  await lib.cambiarEstadoIncidencia(admin, base.id_incidencia, "CERRADA");
  assert.equal(lib.estaArchivada(fila), false);
  await lib.cambiarEstadoIncidencia(admin, base.id_incidencia, "REABIERTA");
  assert.equal(fila.archivada, false);
  assert.equal(fila.fecha_estado_final, "");
  assert.equal(fila.fecha_resolucion, "");
});

test("ubicación y fechas inclusivas respetan el ámbito del vocal", async () => {
  const lib = entornoIncidencias([base, { ...base, id_incidencia: "TEST-2", bloque: "B2" },
    { ...base, id_incidencia: "TEST-3", tipo_ubicacion: "ZONA_COMUN", bloque: "", zona_comun: "PISCINA" }]);
  assert.equal((await lib.listarIncidencias(vocal, { bloque: "B2" })).length, 0);
  assert.equal((await lib.listarIncidencias(vocal, { bloque: "B1", zona: "PISCINA" })).length, 2);
  assert.equal((await lib.listarIncidencias(vocal, { fechaDesde: "2026-01-10", fechaHasta: "2026-01-10" })).length, 2);
  assert.equal((await lib.listarIncidencias(vocal, { fechaDesde: "2026-02-10", fechaHasta: "2026-02-10", campoFecha: "actividad" })).length, 2);
  assert.equal((await lib.listarIncidencias(vocal, { fechaDesde: "2026-02-10", campoFecha: "resolucion" })).length, 0);
  await assert.rejects(() => lib.listarIncidencias(admin, { fechaDesde: "2026-02-30" }));
  await assert.rejects(() => lib.listarIncidencias(admin, { fechaDesde: "2026-03-01", fechaHasta: "2026-01-01" }));
});

test("filtros compartidos no elevan visibilidad ni buscan contenido confidencial oculto", async () => {
  const lib = entornoIncidencias([{ ...base, usuario_creador: "OTRO", confidencial: true, descripcion: "secreto-test" }]);
  const filtros = lib.leerFiltrosIncidencias(new URLSearchParams("bloque=B1&fechaDesde=2026-01-01&incluirArchivadas=true"));
  assert.equal(filtros.bloque, "B1");
  assert.equal(filtros.incluirArchivadas, undefined);
  assert.equal((await lib.listarIncidencias(vocal, { texto: "secreto-test" })).length, 0);
  assert.equal((await lib.listarIncidencias(admin, { texto: "secreto-test" })).length, 1);
});

test("el listado se ordena por campo y sentido, deja sin plazo al final y rechaza criterios inválidos", async () => {
  const filas = [
    { ...base, id_incidencia: "T-1", titulo: "Bomba", prioridad: "BAJA", estado: "EN_CURSO", fecha_creacion: "2026-01-01T10:00:00Z", fecha_prevista_actuacion: "2026-03-05" },
    { ...base, id_incidencia: "T-2", titulo: "ascensor", prioridad: "URGENTE", estado: "ASIGNADA", fecha_creacion: "2026-01-03T10:00:00Z", fecha_prevista_actuacion: "" },
    { ...base, id_incidencia: "T-10", titulo: "Césped", prioridad: "MEDIA", estado: "REGISTRADA", fecha_creacion: "2026-01-02T10:00:00Z", fecha_prevista_actuacion: "2026-02-01" },
  ];
  const lib = entornoIncidencias(filas);
  const ids = async (filtros) => (await lib.listarIncidencias(admin, filtros)).map((i) => i.idIncidencia).join(",");
  assert.equal(await ids({}), "T-2,T-10,T-1");
  assert.equal(await ids({ orden: "fecha", dir: "asc" }), "T-1,T-10,T-2");
  assert.equal(await ids({ orden: "id" }), "T-1,T-2,T-10");
  assert.equal(await ids({ orden: "titulo" }), "T-2,T-1,T-10");
  assert.equal(await ids({ orden: "prioridad", dir: "desc" }), "T-2,T-10,T-1");
  assert.equal(await ids({ orden: "estado" }), "T-10,T-2,T-1");
  assert.equal(await ids({ orden: "prevista" }), "T-10,T-1,T-2");
  assert.equal(await ids({ orden: "prevista", dir: "desc" }), "T-1,T-10,T-2");
  await assert.rejects(() => lib.listarIncidencias(admin, { orden: "inventado" }), (error) => error.codigo === "DATOS_INVALIDOS");
  await assert.rejects(() => lib.listarIncidencias(admin, { dir: "arriba" }), (error) => error.codigo === "DATOS_INVALIDOS");
  const leidos = lib.leerFiltrosIncidencias(new URLSearchParams("orden=titulo&dir=desc"));
  assert.equal(leidos.orden, "titulo");
  assert.equal(leidos.dir, "desc");
});

test("los filtros rápidos MIS_VENCIDAS y POR_VALIDAR solo incluyen lo que esa persona puede atender", async () => {
  const ahora = new Date().toISOString();
  const propia = { responsable_email: vocal.email, estado: "EN_CURSO" };
  const filas = [
    { ...base, id_incidencia: "A", ...propia, fecha_prevista_actuacion: "2000-01-01" },
    { ...base, id_incidencia: "B", ...propia, fecha_prevista_actuacion: "2999-01-01" },
    { ...base, id_incidencia: "C", responsable_email: admin.email, estado: "EN_CURSO", fecha_prevista_actuacion: "2000-01-01" },
    { ...base, id_incidencia: "D", usuario_creador_email: vocal.email, estado: "RESUELTA", fecha_ultima_modificacion: ahora },
    { ...base, id_incidencia: "E", usuario_creador: "OTRO", usuario_creador_email: admin.email, estado: "RESUELTA", fecha_ultima_modificacion: ahora },
    { ...base, id_incidencia: "F", usuario_creador: "OTRO", usuario_creador_email: admin.email, estado: "PENDIENTE_REVISION" },
  ];
  const lib = entornoIncidencias(filas);
  const ids = async (actor, filtroRapido) => (await lib.listarIncidencias(actor, { filtroRapido })).map((i) => i.idIncidencia).sort().join(",");
  const presidente = { ...vocal, id_usuario: "PRES-TEST", email: "presidente@example.invalid", rol: "PRESIDENTE", ambito_bloques: "" };
  assert.equal(await ids(vocal, "MIS_VENCIDAS"), "A");
  assert.equal(await ids(vocal, "POR_VALIDAR"), "D");
  assert.equal(await ids(presidente, "POR_VALIDAR"), "D,E,F");
  assert.equal(await ids(presidente, "MIS_VENCIDAS"), "");
  assert.equal(await ids(vocal, "VENCIDAS"), "A,C");
});

test("«Requiere tu atención» agrupa asignadas, vencidas y por validar por persona y limita la lista", () => {
  const lib = entornoIncidencias([]);
  const panel = cargar("src/lib/panel.ts", { "./constants": constantes, "./sheets": {}, "./permissions": permisos, "./incidencias": lib });
  const mia = (id, extra = {}) => ({ ...base, id_incidencia: id, responsable_email: vocal.email, estado: "EN_CURSO", prioridad: "MEDIA", fecha_prevista_actuacion: "", ...extra });
  const filas = [
    mia("V-1", { fecha_prevista_actuacion: "2026-05-01" }), mia("V-2", { fecha_prevista_actuacion: "2026-04-01", prioridad: "BAJA" }),
    mia("U-1", { prioridad: "URGENTE", fecha_prevista_actuacion: "2026-07-01" }),
    ...["M-1", "M-2", "M-3", "M-4", "M-5"].map((id) => mia(id)),
    { ...base, id_incidencia: "AJENA", responsable_email: admin.email, estado: "EN_CURSO", fecha_prevista_actuacion: "2026-01-01" },
    { ...base, id_incidencia: "RES", usuario_creador_email: vocal.email, estado: "RESUELTA" },
  ];
  const mias = panel.calcularAtencion(vocal, filas, "2026-06-01");
  assert.equal(mias.asignadas.total, 8);
  assert.equal(mias.asignadas.items.length, 5);
  assert.equal(mias.asignadas.items.slice(0, 3).map((i) => i.idIncidencia).join(","), "V-1,V-2,U-1");
  assert.equal(mias.vencidas.total, 2);
  assert.equal(mias.vencidas.items.map((i) => i.idIncidencia).join(","), "V-2,V-1");
  assert.equal(mias.vencidas.items[0].vencida, true);
  assert.equal(mias.porValidar.items.map((i) => i.idIncidencia).join(","), "RES");
  const suyas = panel.calcularAtencion(admin, filas, "2026-06-01");
  assert.equal(suyas.asignadas.items.map((i) => i.idIncidencia).join(","), "AJENA");
  assert.equal(suyas.vencidas.total, 1);
});

test("paginación: ajusta páginas fuera de rango, valida parámetros y conserva filtros en los enlaces", () => {
  const p = cargar("src/lib/paginacion.ts");
  const lista = Array.from({ length: 45 }, (_, i) => i);
  const tercera = p.paginar(lista, 3, 20);
  assert.equal(tercera.items.length, 5);
  assert.equal(`${tercera.desde}-${tercera.hasta}/${tercera.total}`, "41-45/45");
  assert.equal(p.paginar(lista, 99, 20).pagina, 3);
  assert.equal(p.paginar(lista, -4, 20).pagina, 1);
  const vacia = p.paginar([], 1, 20);
  assert.equal(`${vacia.desde}-${vacia.hasta}/${vacia.totalPaginas}`, "0-0/1");
  assert.equal(JSON.stringify(p.leerPaginacion({ pagina: "0", tamano: "7" })), JSON.stringify({ pagina: 1, tamano: 20 }));
  assert.equal(JSON.stringify(p.leerPaginacion({ pagina: "2", tamano: "50" })), JSON.stringify({ pagina: 2, tamano: 50 }));
  assert.equal(JSON.stringify(p.leerPaginacion({ pagina: "abc" })), JSON.stringify({ pagina: 1, tamano: 20 }));
  assert.equal(p.enlaceConParametros("/incidencias", { estado: "X", pagina: "3" }, { pagina: undefined, orden: "id" }), "/incidencias?estado=X&orden=id");
  assert.equal(p.enlaceConParametros("/incidencias", {}), "/incidencias");
  assert.equal(p.consultaDeFiltros({ texto: "a b", vista: "tabla", estado: "ASIGNADA", pagina: "2" }), "texto=a+b&estado=ASIGNADA");
});

test("la línea de tiempo ordena eventos, resuelve autores y fusiona la edición con su cambio de estado", () => {
  const { construirActividad } = cargar("src/lib/actividad.ts", { "./constants": constantes, "./sheets": {} });
  const nombre = (id, email) => email === "bea@example.invalid" ? "Bea" : id === "U-1" ? "Ana" : "Desconocido";
  const eventos = construirActividad({
    incidencia: { idIncidencia: "INC-1", fechaCreacion: "2026-03-01T09:00:00Z", creador: "Ana" },
    comentarios: [{ id_comentario: "C2", fecha: "2026-03-01T12:00:00Z", usuario: "U-X", texto: "Dudoso" },
      { id_comentario: "C1", fecha: "2026-03-01T11:00:00Z", usuario: "U-1", texto: "Hola" }],
    archivos: [{ id_archivo: "A1", nombre_original: "foto.jpg", fecha_subida: "2026-03-01T09:05:00Z", usuario_subida: "U-1" }],
    auditoria: [
      { fecha: "2026-03-02T08:00:03Z", accion: "EDITAR_INCIDENCIA", detalle: "Incidencia editada", usuario: "bea@example.invalid" },
      { fecha: "2026-03-02T08:00:00Z", accion: "CAMBIAR_ESTADO", detalle: "Nuevo estado: EN_CURSO", usuario: "bea@example.invalid" },
      { fecha: "2026-03-03T08:00:00Z", accion: "EDITAR_INCIDENCIA", detalle: "Incidencia editada", usuario: "" },
      { fecha: "sin-fecha", accion: "CAMBIAR_ESTADO", detalle: "Nuevo estado: CERRADA", usuario: "" },
    ],
    nombre,
  });
  assert.equal(eventos.map((e) => e.tipo).join(","), "CREACION,ARCHIVO,COMENTARIO,COMENTARIO,ESTADO,EDICION");
  assert.equal(eventos[2].autor, "Ana");
  assert.equal(eventos[3].autor, "U-X");
  assert.equal(eventos[4].autor, "Bea");
  assert.ok(eventos[4].texto.includes("En curso"));
  assert.equal(eventos[5].autor, "");
});

test("la tabla marca la columna ordenada, enlaza al sentido contrario y reinicia la página", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const Enlace = ({ href, children, ...resto }) => React.createElement("a", { href, ...resto }, children);
  const Tabla = cargar("src/components/TablaIncidencias.tsx", {
    "@/lib/constants": constantes, "@/lib/paginacion": cargar("src/lib/paginacion.ts"), "next/link": { default: Enlace },
  }).default;
  const incidencia = { idIncidencia: "INC1", titulo: "Fuga", estado: "EN_CURSO", prioridad: "URGENTE", tipoUbicacion: "BLOQUE", bloque: "B1",
    responsableNombre: "Ana", fechaCreacion: "2026-03-01T09:00:00Z", fechaPrevistaActuacion: "2000-01-01" };
  const html = renderToStaticMarkup(React.createElement(Tabla, { incidencias: [incidencia],
    catalogos: { BLOQUES: [{ codigo: "B1", etiqueta: "Bloque 1" }], ZONAS: [] }, parametros: { orden: "titulo", dir: "asc", estado: "ASIGNADA", pagina: "4" } }));
  assert.ok(html.includes('aria-sort="ascending"'));
  assert.ok(html.includes("orden=titulo&amp;dir=desc"));
  assert.ok(html.includes("estado=ASIGNADA"));
  assert.equal(html.includes("pagina=4"), false);
  for (const texto of ["Fuga", "Bloque 1", "Ana", "01/01/2000", "En curso"]) assert.ok(html.includes(texto), texto);
});

test("el panel de atención muestra el estado «al día» y, si hay más, enlaza al listado filtrado", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const Enlace = ({ href, children, ...resto }) => React.createElement("a", { href, ...resto }, children);
  const Panel = cargar("src/components/PanelAtencion.tsx", { "@/lib/constants": constantes, "next/link": { default: Enlace } }).default;
  const vacio = { asignadas: { total: 0, items: [] }, vencidas: { total: 0, items: [] }, porValidar: { total: 0, items: [] } };
  assert.ok(renderToStaticMarkup(React.createElement(Panel, { atencion: vacio })).includes("Estás al día"));
  const html = renderToStaticMarkup(React.createElement(Panel, { atencion: { ...vacio, vencidas: { total: 7, items: [
    { idIncidencia: "INC1", titulo: "Fuga", estado: "EN_CURSO", prioridad: "ALTA", fechaPrevista: "2026-05-01", vencida: true }] } } }));
  for (const texto of ["Venció el 01/05/2026", "Fuga", "Ver las 7", "filtroRapido=MIS_VENCIDAS"]) assert.ok(html.includes(texto), texto);
  assert.equal(html.includes("Estás al día"), false);
});

test("tarjetas y detalle muestran nombres completos de ubicación, planta y categoría", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const Componente = cargar("src/components/UbicacionCategoriaIncidencia.tsx").default;
  const catalogos = {
    BLOQUES: [{ codigo: "B1", etiqueta: "Bloque 1" }], PLANTAS: [{ codigo: "P1", etiqueta: "Primera planta" }],
    ZONAS: [{ codigo: "PISC", etiqueta: "Piscina comunitaria" }], CATEGORIAS: [{ codigo: "FONT", etiqueta: "Fontanería" }],
  };
  const incidencia = { tipoUbicacion: "BLOQUE", bloque: "B1", planta: "P1", categoria: "FONT", ubicacionDetalle: "Portal derecho" };
  const bloque = renderToStaticMarkup(React.createElement(Componente, { incidencia, catalogos }));
  for (const texto of ["Bloque 1", "Primera planta", "Fontanería", "Portal derecho"]) assert.ok(bloque.includes(texto));
  const zona = renderToStaticMarkup(React.createElement(Componente, { incidencia: { ...incidencia, tipoUbicacion: "ZONA_COMUN", zonaComun: "PISC" }, catalogos }));
  assert.ok(zona.includes("Zona común"));
  assert.ok(zona.includes("Piscina comunitaria"));
});

test("deshabilitar el acceso local no bloquea el acceso Google por un cambio pendiente", async () => {
  const { usuarios } = entornoUsuarios({ ...vocal, acceso_password: false, cambio_password_obligatorio: true, password_hash: "hash-no-utilizado" });
  const usuario = await usuarios.buscarUsuarioPorEmail(vocal.email);
  assert.equal(usuario.acceso_password, false);
  assert.equal(usuario.cambio_password_obligatorio, false);
});

function entornoEliminacion({ archivos = [], falloBlob = false, existe = true } = {}) {
  const eventos = [];
  const datos = {
    Incidencias: [{ objeto: { id_incidencia: "INC-BORRAR" }, numeroFila: 4 }],
    Archivos: archivos.map((archivo, indice) => ({ objeto: { ...archivo, id_incidencia: "INC-BORRAR" }, numeroFila: indice + 2 })),
    Comentarios: [{ objeto: { id_incidencia: "INC-BORRAR" }, numeroFila: 7 }],
    Actuaciones: [{ objeto: { id_incidencia: "OTRA" }, numeroFila: 2 }, { objeto: { id_incidencia: "INC-BORRAR" }, numeroFila: 8 }],
    Notificaciones: [{ objeto: { id_incidencia: "INC-BORRAR" }, numeroFila: 3 }],
  };
  const lib = cargar("src/lib/eliminarIncidencia.ts", {
    "./constants": constantes, "./permissions": permisos,
    "./incidencias": { obtenerIncidenciaDetalle: async () => { eventos.push("consultar"); if (!existe) throw new permisos.ErrorAplicacion("NO_ENCONTRADO", "No existe"); } },
    "./sheets": {
      leerFilasComoObjetos: async (hoja) => ({ filas: datos[hoja] }),
      eliminarFilas: async (filas) => { eventos.push({ limpiar: filas }); },
    },
    "@vercel/blob": {
      list: async ({ prefix, cursor }) => {
        assert.equal(prefix, "incidencias/INC-BORRAR/");
        return cursor ? { blobs: [{ url: "https://blob.test/segunda.jpg" }], hasMore: false } :
          { blobs: [{ url: "https://blob.test/primera.jpg" }], hasMore: true, cursor: "pagina-2" };
      },
      del: async (urls) => { eventos.push({ blobs: urls }); if (falloBlob) throw new Error("Blob no disponible"); },
    },
    "./auditoria": { registrarAuditoria: async () => { eventos.push("auditar"); } },
  });
  return { eliminar: lib.eliminarIncidencia, eventos };
}

test("solo ADMIN elimina: todos los demás perfiles se rechazan antes de leer datos", async () => {
  for (const rol of ["VOCAL", "COORDINADOR", "PRESIDENTE", "ADMINISTRADOR_FINCAS"]) {
    const { eliminar, eventos } = entornoEliminacion();
    await assert.rejects(() => eliminar({ ...admin, rol }, "INC-BORRAR"), (error) => error.codigo === "PERMISO_DENEGADO");
    assert.equal(eventos.length, 0);
  }
});

test("eliminación borra blobs paginados y registros asociados, conservando otras incidencias", async () => {
  const { eliminar, eventos } = entornoEliminacion({ archivos: [{ url_blob: "https://blob.test/guardada.jpg" }, {}] });
  await eliminar(admin, "INC-BORRAR");
  assert.equal(eventos[0], "consultar");
  assert.equal(eventos[1].blobs.length, 3);
  assert.ok(eventos[1].blobs.includes("https://blob.test/guardada.jpg"));
  const filas = eventos[2].limpiar;
  assert.equal(filas.length, 6);
  assert.ok(filas.some((fila) => fila.hoja === "Incidencias" && fila.numeroFila === 4));
  assert.ok(filas.some((fila) => fila.hoja === "Actuaciones" && fila.numeroFila === 8));
  assert.equal(filas.some((fila) => fila.hoja === "Actuaciones" && fila.numeroFila === 2), false);
  assert.equal(eventos[3], "auditar");
});

test("si falla Blob, no se borra la incidencia ni sus registros", async () => {
  const { eliminar, eventos } = entornoEliminacion({ archivos: [{ url_blob: "https://blob.test/guardada.jpg" }], falloBlob: true });
  await assert.rejects(() => eliminar(admin, "INC-BORRAR"));
  assert.equal(eventos.some((evento) => evento.limpiar), false);
  assert.equal(eventos.includes("auditar"), false);
});

test("sin adjuntos no se necesita Blob; una incidencia inexistente no borra nada", async () => {
  const { eliminar, eventos } = entornoEliminacion();
  await eliminar(admin, "INC-BORRAR");
  assert.equal(eventos.some((evento) => evento.blobs), false);
  assert.equal(eventos[1].limpiar.length, 4);
  const inexistente = entornoEliminacion({ existe: false });
  await assert.rejects(() => inexistente.eliminar(admin, "INC-BORRAR"), (error) => error.codigo === "NO_ENCONTRADO");
  assert.equal(inexistente.eventos.length, 1);
});

test("limpiar filas conserva cabeceras y usa una sola operación sin desplazar otras filas", async () => {
  const peticiones = [];
  const sheets = cargar("src/lib/sheets.ts", { googleapis: { google: {
    auth: { JWT: class { async authorize() {} } },
    sheets: () => ({ spreadsheets: { values: { batchClear: async (peticion) => { peticiones.push(peticion); } } } }),
  } } });
  await sheets.eliminarFilas([{ hoja: "Incidencias", numeroFila: 4 }, { hoja: "Archivos", numeroFila: 7 }]);
  assert.equal(peticiones.length, 1);
  assert.equal(peticiones[0].requestBody.ranges.join(","), "Incidencias!4:4,Archivos!7:7");
  await assert.rejects(() => sheets.eliminarFilas([{ hoja: "Incidencias", numeroFila: 1 }]));
  await sheets.eliminarFilas([]);
  assert.equal(peticiones.length, 1);
});

test("cambiar contraseña distingue cuentas con el mismo ID y no modifica la otra cuenta", async () => {
  const otraCuenta = { ...admin, id_usuario: vocal.id_usuario, acceso_password: false, version_sesion: "sesion-google" };
  const fila = { ...vocal, acceso_password: true, cambio_password_obligatorio: true,
    password_hash: await claves.crearHashPassword(passwordPrueba), version_sesion: "sesion-vocal" };
  const { usuarios, escrituras } = entornoUsuarios(fila, [otraCuenta]);
  const actor = await usuarios.buscarUsuarioPorEmail(vocal.email);
  await assert.rejects(() => usuarios.cambiarPasswordPropia(actor, "incorrecta", "Nueva-password-local-123"));
  assert.equal(escrituras.length, 0);
  await usuarios.cambiarPasswordPropia(actor, passwordPrueba, "Nueva-password-local-123");
  assert.equal(fila.cambio_password_obligatorio, false);
  assert.ok(await claves.comprobarPassword("Nueva-password-local-123", fila.password_hash));
  assert.equal(otraCuenta.password_hash, undefined);
  assert.equal(otraCuenta.version_sesion, "sesion-google");
  assert.equal(escrituras.length, 1);
});

test("resetear distingue correos con el mismo ID y rechaza solicitudes ambiguas", async () => {
  const otraCuenta = { ...admin, id_usuario: vocal.id_usuario, acceso_password: false, version_sesion: "sesion-google" };
  const fila = { ...vocal };
  const { usuarios, escrituras } = entornoUsuarios(fila, [otraCuenta]);
  await assert.rejects(() => usuarios.resetearPassword(admin, vocal.id_usuario), (error) => error.codigo === "DATOS_INVALIDOS");
  assert.equal(escrituras.length, 0);
  const temporal = await usuarios.resetearPassword(admin, vocal.id_usuario, vocal.email);
  assert.ok(await claves.comprobarPassword(temporal, fila.password_hash));
  assert.equal(otraCuenta.password_hash, undefined);
  assert.equal(otraCuenta.version_sesion, "sesion-google");
});

test("editar una cuenta con ID repetido conserva su propia contraseña", async () => {
  const otraCuenta = { ...admin, id_usuario: vocal.id_usuario, acceso_password: false };
  const fila = { ...vocal, acceso_password: true, password_hash: await claves.crearHashPassword(passwordPrueba) };
  const hash = fila.password_hash;
  const { usuarios } = entornoUsuarios(fila, [otraCuenta]);
  await usuarios.guardarUsuario(admin, { email: vocal.email, nombre: "Vocal editado", rol: "VOCAL", accesoPassword: true });
  assert.equal(fila.password_hash, hash);
  assert.equal(fila.nombre, "Vocal editado");
  assert.equal(otraCuenta.password_hash, undefined);
});

test("PATCH de edición acepta estado y rechaza valores inválidos sin guardar cambios", async () => {
  const fila = { id_incidencia: "API-ESTADO", usuario_creador: vocal.id_usuario, usuario_creador_email: vocal.email,
    tipo_ubicacion: "BLOQUE", bloque: "B1", estado: "ASIGNADA", titulo: "Original" };
  const escrituras = [];
  const lib = entornoIncidencias([fila], [vocal], escrituras);
  const esquemas = cargar("src/lib/esquemas.ts", { "./constants": constantes });
  assert.equal(esquemas.esquemaNuevaIncidencia.parse({ ...datosEdicionEstado, estado: "CERRADA" }).estado, undefined);
  const api = cargar("src/lib/api.ts", { "./permissions": permisos });
  const ruta = cargar("src/app/api/incidencias/[id]/route.ts", {
    "@/lib/sesion": { obtenerUsuarioActual: async () => vocal }, "@/lib/incidencias": lib,
    "@/lib/api": api, "@/lib/esquemas": esquemas, "@/lib/eliminarIncidencia": {},
  });
  function request(estado) {
    return new Request("http://localhost/api/incidencias/API-ESTADO", { method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...datosEdicionEstado, estado }) });
  }
  const params = { params: Promise.resolve({ id: fila.id_incidencia }) };
  assert.equal((await ruta.PATCH(request("INVENTADO"), params)).status, 400);
  assert.equal(escrituras.length, 0);
  assert.equal((await ruta.PATCH(request("EN_CURSO"), params)).status, 200);
  assert.equal(fila.estado, "EN_CURSO");
  assert.equal(fila.titulo, datosEdicionEstado.titulo);
  assert.equal(escrituras.length, 1);
});

test("el formulario ofrece selector de estado solo al editar y limita sus destinos", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const Formulario = cargar("src/components/FormularioIncidencia.tsx", {
    "next/navigation": { useRouter: () => ({}) }, "@/lib/compresionImagen": {}, "@/lib/constants": constantes,
  }).default;
  const catalogos = { BLOQUES: [], PLANTAS: [], ZONAS: [], CATEGORIAS: [] };
  const html = renderToStaticMarkup(React.createElement(Formulario, { catalogos, idIncidencia: "FORM-ESTADO",
    valoresIniciales: { ...datosEdicionEstado, estado: "ASIGNADA" }, estadosPermitidos: ["EN_CURSO", "CANCELADA"] }));
  assert.ok(html.includes('name="estado"'));
  assert.ok(html.includes("Asignada (actual)"));
  assert.ok(html.includes('value="EN_CURSO"'));
  assert.equal(html.includes('value="CERRADA"'), false);
  const creacion = renderToStaticMarkup(React.createElement(Formulario, { catalogos }));
  assert.equal(creacion.includes('name="estado"'), false);
});
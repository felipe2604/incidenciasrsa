# Incidencias RSA — Web

Aplicación de gestión de incidencias de la comunidad de vecinos **Residencial Santa
Aurelia**, reescrita como aplicación web desplegable en [Vercel](https://vercel.com).

Sustituye a la versión anterior (Google Apps Script embebido en un Google Sheet) para
que iniciar sesión sea tan simple como pulsar "Continuar con Google", sin avisos de
"aplicación no verificada", sin límite de 100 usuarios de prueba y sin tener que volver
a conceder permisos cada 7 días.

Repositorio: https://github.com/felipe2604/incidenciasrsa

## Índice

- [Stack técnico](#stack-técnico)
- [Arquitectura y seguridad](#arquitectura-y-seguridad)
- [Funcionalidad actual vs. pendiente](#funcionalidad-actual-vs-pendiente)
- [Puesta en marcha en local](#puesta-en-marcha-en-local)
- [Preparar la hoja de cálculo (Google Sheets)](#preparar-la-hoja-de-cálculo-google-sheets)
- [Credenciales de Google Cloud](#credenciales-de-google-cloud)
- [Vercel Blob (almacenamiento de archivos)](#vercel-blob-almacenamiento-de-archivos)
- [Despliegue en Vercel](#despliegue-en-vercel)
- [Scripts disponibles](#scripts-disponibles)
- [Notas de seguridad](#notas-de-seguridad)

## Stack técnico

| Capa | Elección | Motivo |
| --- | --- | --- |
| Framework | **Next.js 15** (App Router) + **TypeScript** | Despliegue nativo en Vercel, API routes y páginas en el mismo proyecto, tipado fuerte para una app con reglas de permisos complejas. |
| Estilos | **Tailwind CSS 3** | Rapidez de maquetación, paleta de color (`marca-*`) ajustada a la identidad visual de la app original. |
| Autenticación | **NextAuth.js** con Google y credenciales habilitadas por ADMIN, sesión JWT | El acceso a Sheets lo gestiona una cuenta de servicio; las contraseñas se guardan como hashes scrypt, nunca como texto. |
| Base de datos | La misma **Google Sheet** ya usada por la app original, vía API de Sheets autenticada con **cuenta de servicio** | No hay que migrar datos a una base de datos nueva; el comité ya conoce y sabe editar esa hoja si hace falta. |
| Archivos adjuntos | **Vercel Blob** | Sustituye a Google Drive; las fotos de más de 1 MB se reducen en el navegador antes de subirlas (las demás se suben sin tocar) y solo se sirven a través de una ruta propia que revalida permisos en cada descarga. |
| Validación | `zod` (forma/tipos en el borde de la API) + funciones de saneado propias (límites de negocio exactos) | Defensa en profundidad: cualquier payload manipulado a mano que no respete la forma esperada se rechaza antes de tocar la lógica de negocio. |

## Arquitectura y seguridad

El principio heredado de la aplicación original es: **el cliente nunca es la barrera de
seguridad real**. Cada ruta de API y cada página protegida:

1. Llama a `obtenerUsuarioActual()`, que valida la sesión de Google **y** vuelve a leer
   el usuario desde la hoja "Usuarios" en cada petición (no se confía en datos
   cacheados en el token más allá del email). Si el usuario está desactivado o hay un
   bloqueo global de acceso, se corta ahí mismo.
2. Revalida permisos por rol (`verificarPermiso`) y ámbito (`incidenciaEnAmbito`) antes
   de leer o escribir cualquier incidencia — un vocal con ámbito limitado a un bloque
   no puede ver ni modificar incidencias de otro bloque aunque adivine su ID.
3. Nunca expone la URL real de Vercel Blob al navegador: las descargas pasan siempre
   por `/api/archivos/[id]/descarga`, que vuelve a comprobar permisos y hace de proxy
   de los bytes.

Otros puntos relevantes:

- Las credenciales de la cuenta de servicio de Google y el token de Vercel Blob solo se
  leen en código de servidor (`lib/sheets.ts`, rutas de API); ningún componente
  `"use client"` las importa, por lo que nunca llegan al bundle del navegador.
- Los errores de negocio (`ErrorAplicacion`) se traducen a códigos HTTP concretos
  (401/403/404/400) sin filtrar trazas internas; cualquier error no controlado se
  registra en el servidor y se devuelve como mensaje genérico (500).
- La generación de IDs correlativos (`INC000001`, etc.) usa reintento optimista contra
  un contador en la pestaña "Configuracion", ya que la API de Sheets no ofrece bloqueo
  real como `LockService` en Apps Script. Es una limitación aceptada para el volumen de
  una comunidad de vecinos; si el número de altas simultáneas creciera mucho, sustituir
  por un lock distribuido (p. ej. Vercel KV).

## Funcionalidad actual vs. pendiente

**Ya implementado:**
- Login con Google restringido a usuarios dados de alta y activos en la hoja "Usuarios".
- Alta de incidencias (bloque/planta o zona común, categoría, prioridad, descripción).
- Adjuntar fotos (las de más de 1 MB se reducen automáticamente en el navegador) y PDFs.
- Listado de incidencias filtrado por ámbito del usuario, detalle, comentarios.
- Panel de inicio con «Requiere tu atención» (asignadas a ti, vencidas y por validar).
- Listado en tarjetas o tabla ordenable, con paginación (10/20/50) y filtros guardados
  por cuenta (se guardan en el navegador).
- Detalle con línea de tiempo de actividad (creación, estados, ediciones, comentarios y
  adjuntos), galería de fotos con visor ampliado y barra de acciones fija en el móvil.
- Tema claro, oscuro o según el sistema (selector en la cabecera).
- Cambios de estado siguiendo la máquina de estados original (registrada → asignada →
  en curso → resuelta → cerrada, con reapertura y cancelación).
- Marcar incidencias como confidenciales (solo visibles para ADMIN/PRESIDENTE y el autor).

**Pendiente (fuera de alcance de esta primera versión):**
- Panel/dashboard con gráficas.
- Informes en PDF.
- Pantalla de administración (alta/baja de usuarios, catálogos de bloques/zonas).
- Notificaciones por email.
- Tareas programadas (recordatorios, cierres automáticos).

## Puesta en marcha en local

### Perfiles

| Perfil | Visibilidad | Operaciones |
| --- | --- | --- |
| ADMIN | Todo | Gestión completa, incluidos usuarios y catálogos. |
| PRESIDENTE | Todas las incidencias, contenido confidencial, informes y contadores por usuario | Crear y editar cualquier incidencia, cambiar estados, comentar y adjuntar. Sin gestión de usuarios ni catálogos. |
| VOCAL | Bloques y zonas de su ámbito e incidencias asignadas personalmente; descripción confidencial solo si es propia | Crear, editar, cambiar estado, comentar y adjuntar solo en las propias. Las ajenas son de lectura estricta. Sin informes. |
| COORDINADOR | Mismo ámbito de lectura que VOCAL | Crear, editar y cambiar estado de las propias; comentar y adjuntar también en las ajenas visibles. Sin informes. |
| ADMINISTRADOR_FINCAS | Todas las incidencias e informes; descripción confidencial solo si es propia | Crear, editar y cambiar estado solo de las propias; comentar y adjuntar también en las ajenas. Sin gestión de usuarios ni catálogos. |

Solo ADMIN puede pasar de Cancelada a cualquier otro estado y de Registrada
directamente a En curso. Las transiciones del resto de perfiles no cambian.
Reactivar una cancelada elimina las fechas de finalización y la marca de archivada;
volver a Resuelta o Cerrada establece una nueva fecha de estado final.

Todos los perfiles pueden cambiar el estado de las incidencias que han creado,
desde los botones del detalle o desde el selector Estado al editar. El selector
incluye el estado actual y sus destinos permitidos; no está disponible en el alta.
Guardar la edición valida y persiste datos y estado juntos: una transición
rechazada no guarda parcialmente el formulario. Ser responsable de una incidencia
ajena no concede permiso para editarla ni cambiar su estado.

### Acceso Sin Google

Cualquier perfil puede entrar mediante correo y contraseña si ADMIN habilita
ese acceso en Administración → Usuarios. El registro sigue siendo exclusivamente
administrativo; no existe un alta pública que pueda asignarse permisos.
ADMIN establece una contraseña temporal (12 a 128 caracteres), o utiliza
«Resetear contraseña». La temporal caduca en 24 horas y se muestra una sola vez
para su entrega manual. Al editar, dejar la contraseña vacía conserva la existente.

En el primer acceso con una contraseña inicial o restablecida se exige cambiarla
antes de consultar o modificar datos. Las cuentas que ya tenían contraseña antes
de incorporar esta función también deben cambiarla una primera vez. Mi perfil
permite consultar los datos y cambiar la contraseña. El cambio o reseteo revoca
las sesiones anteriores; las sesiones tienen además un límite absoluto de ocho
horas y cada operación revalida el estado y los permisos del usuario.

La hoja Usuarios incorpora automáticamente `password_hash`, `auth_intentos` y
`auth_bloqueado_hasta`, `acceso_password`, `cambio_password_obligatorio`,
`password_expira` y `version_sesion`. Tras cinco fallos consecutivos, la cuenta se bloquea durante
15 minutos. El contador se conserva en Sheets; su concurrencia entre distintas
instancias tiene las mismas limitaciones no transaccionales que el resto de la
aplicación. La protección simultánea dentro de cada instancia no sustituye un
limitador distribuido; para exposición a ataques intensivos, configurar además
rate limiting en Vercel para `/api/auth/callback/credentials`.

La cuenta de Domingo GS es `administracion@inmoabades.es` (sin tilde), con el perfil
`ADMINISTRADOR_FINCAS`. No necesita una cuenta Google para este acceso.

### Asignación Y Notificaciones

Cualquier usuario puede crear una incidencia asignada a una cuenta activa de la
aplicación; por defecto, el responsable es quien la crea. La edición permite
reasignarla a quienes ya tenían permiso para editar esa incidencia. La persona
asignada puede visualizarla aunque esté fuera de su bloque o zona, pero no obtiene
permisos de edición, cierre, borrado ni acceso a descripciones confidenciales ajenas.

Se guardan correo de creador y responsable además de los IDs, junto al nombre y
fecha de asignación. Si un ID histórico está duplicado y no consta correo, no se
utiliza para conceder acceso ni para atribuir contadores. No se renumeran IDs ni
se reasignan registros históricos automáticamente.

La campana de la cabecera muestra asignaciones, vencimientos en los próximos dos
días naturales y plazos vencidos, calculados en horario de Madrid a partir de la
fecha prevista de resolución. Se consulta al entrar, al recuperar el foco y cada
dos minutos. Un aviso de bienvenida recuerda los pendientes una vez por sesión.
Marcar leídas guarda la lectura por correo en Notificaciones; una reasignación
genera un nuevo aviso. Las cerradas, resueltas, canceladas y archivadas no generan
avisos pendientes. No se envían correos ni notificaciones fuera de la aplicación.

ADMIN y PRESIDENTE ven en Administración los contadores por usuario de creadas,
asignadas y asignadas abiertas. Los totales incluyen archivadas; las abiertas no
incluyen estados finales ni archivadas. Los registros históricos que no pueden
atribuirse con certeza se advierten y no se suman a una cuenta arbitraria. El
PRESIDENTE solo obtiene consulta de estos contadores, no gestión administrativa.

### Filtros, Archivado Y Aspecto

Listado e informes comparten filtros de bloque, zona común y fechas inclusivas.
Seleccionar bloque y zona incluye cualquiera de las dos ubicaciones, manteniendo
el ámbito del usuario. La referencia de fechas puede ser alta, resolución o
actividad (alta, última modificación de la incidencia o paso a estado final).
PDF y CSV conservan los filtros seleccionados.

Las resueltas y cerradas se consideran archivadas tras 15 días desde el último
paso a uno de esos estados. La marca se calcula en cada lectura: no necesita cron
ni elimina datos. Desaparecen del listado y panel, pero siguen disponibles en
informes y enlace directo con su estado original y la marca «Archivada».
Reabrirlas elimina la marca. Para datos históricos sin fecha de estado final,
se utiliza la fecha de resolución o de última modificación existente.

Solo ADMIN puede eliminar una incidencia desde su detalle, confirmando su
identificador. La eliminación es definitiva: borra los adjuntos en Vercel Blob y
vacía los registros de la incidencia, archivos, comentarios, actuaciones y
notificaciones asociados, sin desplazar otras filas. Se conserva la auditoría.
Si el borrado de Blob falla, no se limpian los registros de Sheets. Si falla Sheets
después de borrar archivos, la operación se puede reintentar; ambos servicios no
comparten una transacción.

El selector Actual/Moderno conserva el aspecto original por defecto y guarda la
elección en el navegador. No cambia permisos ni datos.

**Correo aplazado por decisión del administrador:** no se han habilitado envío
de contraseñas, enlaces de recuperación ni informes periódicos por email porque
no hay servicio de envío configurado. Recuperar contraseña informa de que debe
solicitarse un restablecimiento manual a ADMIN.

Requisitos: **Node.js 20 o superior** y una copia de la hoja de cálculo (ver siguiente
sección).

```bash
git clone https://github.com/felipe2604/incidenciasrsa.git
cd incidenciasrsa
npm install
cp .env.example .env.local   # y rellenar los valores (ver secciones siguientes)
npm run dev
```

La app queda disponible en `http://localhost:3000`.

## Preparar la hoja de cálculo (Google Sheets)

1. Duplicar la hoja de cálculo original de la app Apps Script (Archivo → Crear una copia).
2. Mantener las pestañas **Usuarios** y **Configuracion** tal cual (son la lista blanca
   de acceso y los parámetros/contadores de la app).
3. En el resto de pestañas (Incidencias, Actuaciones, Comentarios, Archivos, Auditoria,
   Notificaciones) borrar las filas de datos pero conservar la fila de cabeceras.
4. En la pestaña **Archivos**, sustituir la columna `id_drive` (si existía) por
   `url_blob`: ahora los adjuntos se guardan en Vercel Blob, no en Google Drive.
5. Copiar el ID de la hoja de cálculo (la parte de la URL entre `/d/` y `/edit`) en la
   variable `GOOGLE_SHEETS_SPREADSHEET_ID`.
6. Compartir la hoja con el email de la cuenta de servicio (ver siguiente sección) con
   permiso de **editor**.

Al añadir registros, la aplicación busca la tabla por la columna A e inserta filas
nuevas para mantener los datos alineados con las cabeceras. Los registros antiguos
que ya estén desplazados deben revisarse y corregirse en la hoja.

## Credenciales de Google Cloud

**1. Cliente OAuth para el login (NextAuth):**
- Google Cloud Console → "APIs y servicios" → "Credenciales" → "Crear credenciales" →
  "ID de cliente de OAuth" → tipo "Aplicación web".
- Orígenes autorizados de JavaScript: `http://localhost:3000` y la URL de producción.
- URI de redirección autorizados: `.../api/auth/callback/google` (local y producción).
- Copiar el Client ID/Secret en `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
- No hace falta pedir scopes sensibles ni pasar verificación de Google: solo se piden
  los scopes básicos (openid/email/profile).

**2. Cuenta de servicio para el acceso del backend a Sheets:**
- Google Cloud Console → "IAM y administración" → "Cuentas de servicio" → "Crear cuenta
  de servicio".
- Generar una clave JSON, copiar `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL` y
  `private_key` → `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` (mantener los `\n` literales si
  se pega como variable de entorno de una sola línea en Vercel).
- Habilitar la API de Google Sheets en el proyecto.
- Compartir la hoja de cálculo con ese email (paso 6 de la sección anterior).

**3. `NEXTAUTH_SECRET`:** generar con `openssl rand -base64 32` (o cualquier generador
de cadena aleatoria de 32+ bytes).

## Vercel Blob (almacenamiento de archivos)

En el proyecto de Vercel: pestaña "Storage" → "Create Database" → "Blob". Al crearlo,
Vercel añade automáticamente la variable `BLOB_READ_WRITE_TOKEN` al proyecto. Para
desarrollo local, copiar ese mismo token a `.env.local`.

## Despliegue en Vercel

1. Importar el repositorio `felipe2604/incidenciasrsa` desde el dashboard de Vercel.
2. Configurar las variables de entorno (sección "Environment Variables") con los mismos
   nombres que `.env.example`, usando los valores de producción (URL real en
   `NEXTAUTH_URL`, etc.).
3. Añadir el almacén de Vercel Blob al proyecto (paso anterior).
4. Desplegar. Vercel ejecuta `npm install` y `next build` automáticamente.
5. Actualizar en Google Cloud Console el cliente OAuth con la URL final de producción
   (orígenes y URI de redirección).

## Scripts disponibles

```bash
npm run dev     # servidor de desarrollo
npm run build   # build de producción (incluye type-check y lint)
npm run start   # sirve el build de producción
npm run lint    # ESLint
npm test        # regresiones de acceso, permisos, filtros, archivado y etiquetas
```

## Notas de seguridad

- Revisado con `tsc --noEmit`, `next build` y `next lint` sin errores ni warnings.
- `npm audit` señala vulnerabilidades en dependencias **transitivas** de `next`,
  `tailwindcss` y `googleapis` (parsing de CSS/sourcemaps y generación interna de UUIDs)
  cuyo arreglo completo exige subir esos paquetes de versión mayor (Next 16, Tailwind 4,
  googleapis 185). No son explotables en el flujo de esta app (no procesamos CSS ni
  buffers de terceros), así que se ha preferido no forzar esas migraciones mayores sin
  probarlas a fondo primero. Revisar periódicamente con `npm audit` y planificar esas
  subidas de versión como tarea aparte.
- Antes de desplegar a producción, confirmar que ninguna variable de entorno sensible
  lleva el prefijo `NEXT_PUBLIC_` (eso la incluiría en el bundle del navegador). Ninguna
  de las definidas en `.env.example` lo lleva.

<p align="center"><a href="README.md">English</a> · <b>Español</b></p>

# Moodle Offline Exporter

Extensión para Chrome y Edge que guarda un curso completo de Moodle como copia sin conexión. Se ve como el original, y los archivos quedan ordenados por sección y se abren directamente: un clic lleva al contenido, lo haya configurado como lo haya configurado el profesor, y Ctrl + clic lo abre en una pestaña.

<p align="center"><img src="docs/screenshot.png" width="640" alt="La página de exportación a mitad de un curso: el curso a la izquierda, la carpeta a la derecha, una barra de progreso entre ambos y 51 % en grande"></p>

## Instalación

1. Descarga el ZIP de la [última versión](https://github.com/Qiu2025/moodle-offline-exporter/releases/latest) y descomprímelo en una carpeta que vayas a conservar. La extensión se ejecuta desde ahí.
2. Abre `chrome://extensions` (`edge://extensions` en Edge) y activa el **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y elige la carpeta que contiene `manifest.json`.

Para actualizar, sustituye el contenido de esa carpeta por el de la nueva versión y pulsa la flecha de recarga en la tarjeta de la extensión.

## Uso

1. Inicia sesión en Moodle y abre el curso.
2. Pulsa el icono de la extensión. La página muestra el curso y la carpeta a la que va: la primera vez, pulsa **Choose folder**; después, pulsa la propia carpeta para cambiarla. El navegador no admite Documentos, Escritorio ni Descargas tal cual, pero sí una carpeta que esté dentro; si la tuya contiene otras cosas, los cursos van a una carpeta `Moodle` dentro de ella. La carpeta se recuerda.
3. Pulsa **Save course** y permite el acceso a tu Moodle y a la carpeta. Las páginas se vuelven a leer cada vez, pero los archivos ya guardados allí no se descargan de nuevo.
4. Espera mientras descarga el curso y crea la copia sin conexión, hasta que diga que está guardado. Hasta entonces, no cierres la página de exportación ni el grupo de pestañas plegado llamado «Saving…»: ahí se leen las páginas.
5. Pulsa **Open** (**Open my courses** si has guardado varios), o abre `index.html` en la carpeta del curso cuando quieras. La página muestra también qué hay de nuevo desde la última vez y qué falta, con su motivo.

Si pulsas el icono fuera de Moodle, escribe la dirección del tuyo. La extensión busca ahí tus cursos y solo te muestra Moodle si tienes que iniciar sesión; después cierra esa pestaña y vuelve sola. Si la dirección es una página con enlaces a varios Moodle, te pregunta cuál es el tuyo.

El reloj de abajo a la derecha muestra qué has exportado y cuándo. Pulsa una entrada para exportar ese curso de nuevo.

Para varios cursos, pulsa el icono en tu área personal de Moodle, o elige **Courses** en la página de exportación, y marca los que quieras. Se guardan uno tras otro, cada uno en su carpeta, y `Moodle.html`, junto a ellas, los enumera y permite buscar en todos a la vez. Si un curso falla, los demás continúan; para volver a intentarlo, pulsa el botón que aparece al final.

El título de la pestaña muestra el progreso, así que puedes hacer otra cosa mientras tanto. Una notificación avisa cuando termina o cuando hace falta iniciar sesión. Si algo se interpone:

- **Your session has expired** (la sesión ha caducado): pulsa **Log in**. Cuando hayas entrado, esa pestaña se cierra y la página de exportación vuelve y continúa.
- **No connection** (sin conexión), o **Moodle is not responding** (Moodle no responde): continúa por sí sola.
- **La detienes, o cierras una pestaña que utiliza**: lo ya leído se convierte en una copia que funciona, y al final se indica qué falta; **Continue** sigue desde ahí. Una copia completa anterior se queda como estaba.
- **El antivirus o el navegador bloquea un archivo**: la exportación sigue sin él y lo nombra al final. Si es un archivo de la propia copia, dice qué no podrá hacer sin él, como buscar.

Al exportar de nuevo en el mismo sitio, solo se descargan los archivos que falten o hayan cambiado, y al final se indican las novedades desde la última vez.

### Opciones

Pulsa **Options** bajo el botón. Tal como vienen sirven para la mayoría de los cursos. Se recuerda lo que elijas, salvo **Lessons and SCORM**, que vuelve a estar desactivada cada vez.

| Opción | Por defecto | Si la activas |
| --- | --- | --- |
| Files from other sites | Activada | Guarda también las imágenes y los archivos públicos de otros sitios que enlaza el curso: Google Drive y Docs, Dropbox, SharePoint y enlaces directos a PDF, vídeos y similares. No se usan tus cuentas en esos sitios, así que un archivo que solo tú puedes abrir no se guarda. Requiere acceso a todos los sitios, que el navegador te pide y que se retira al terminar la exportación. Si lo rechazas, la opción se desactiva y el curso se guarda sin esos archivos. |
| Lessons and SCORM | Desactivada, se omiten | Los abre también. Los riesgos aparecen bajo la opción al activarla, y se explican más abajo. |
| Maximum file size | Sin límite | Omite los archivos que superen los MB que indiques. |

## Qué obtienes

```
Nombre del curso/
  index.html         la página del curso
  files/             PDF, documentos y vídeos, por sección y actividad
  pages/             foros, revisiones de cuestionarios, tareas, notas y otras páginas
  assets/            estilos, iconos y el texto para el buscador
  export-data.json   permite a la siguiente exportación omitir lo ya guardado
```

Todas las páginas guardadas tienen buscador: pulsa la lupa o la tecla `/`. Busca en las páginas y dentro de archivos PDF, PowerPoint, Word, Excel y OpenDocument, y abre el PDF por la página correcta. Los documentos escaneados y los antiguos `.ppt` y `.doc` solo se encuentran por su nombre.

## Qué no funciona sin conexión

- El contenido de otros sitios, como YouTube o Teams. Los enlaces siguen en las páginas. **Files from other sites** guarda los que sean archivos públicos.
- Las actividades H5P, de las que se guarda una imagen de la primera pantalla.
- Todo lo que necesita el servidor, como publicar o entregar. Esos botones y los menús del sitio no aparecen en la copia.

Los plazos como «2 días de retraso» se quedan como estaban el día de la exportación, que figura al final de cada página. La copia se puede leer en claro u oscuro con el botón que hay junto a la búsqueda.

## Qué rastro deja en Moodle

Exportar consiste en abrir el curso página por página con tu cuenta, así que Moodle lo registra.

| Rastro | Por defecto | Con Lecciones · SCORM |
| --- | --- | --- |
| Entradas en el registro de casi todas las páginas en pocos minutos, visibles para los profesores | Sí | Sí |
| Las actividades que se completan al verlas quedan marcadas, y eso puede desbloquear otras | Sí | Sí |
| Mensajes de los foros marcados como leídos, si el foro lo controla | Sí | Sí |
| Lo mismo en actividades de otros cursos tuyos que este enlace | Sí | Sí |
| Lecciones empezadas, con su temporizador | No | **Sí** |
| Intentos de SCORM registrados, que pueden estar limitados | No | **Sí** |
| Entregas, cuestionarios empezados, votos, publicaciones, mensajes o ajustes cambiados | Nunca | Nunca |

Tú no puedes deshacerlo. Si el curso sigue en marcha y esto te importa, espera a que termine.

Las herramientas externas y los tipos de actividad que la extensión no conoce no se abren nunca. Una herramienta podría recibir tu nombre y tu correo, y no hay forma de saber qué hace una actividad desconocida. Además de las actividades propias de Moodle, conoce estos plugins, que solo registran la visita: Attendance, Group choice, Journal, Lightbox Gallery, Questionnaire y Scheduler. Aparecen con sus enlaces al final de la exportación.

## Privacidad

- La extensión usa la sesión que ya tienes abierta en el navegador. No lee tu contraseña, y no tiene servidor propio ni rastreo.
- En este ordenador solo recuerda tus opciones, la última carpeta, la dirección de tu Moodle y un historial de tus exportaciones: curso, fecha, carpeta y cantidades. **Clear history** lo elimina, y las copias se conservan.
- Las páginas se cargan como cuando las visitas, así que el contenido incrustado de otros sitios, como un vídeo de YouTube, se pide a esos sitios. También los archivos públicos que enlaza el curso, salvo que desactives **Files from other sites**; tus cuentas en ellos no se usan.
- Los scripts de las páginas del curso no se ejecutan en la copia. Los sitios web que alguien haya subido al curso como archivos conservan los suyos, igual que al descargarlos de Moodle, pero **Open** los muestra sin scripts, así que algunos se ven incompletos ahí. Ábrelos desde la carpeta si te fías de ellos.
- **Open** muestra las páginas encerradas en un marco que no puede usar la extensión ni la red. Nada sale de tu ordenador salvo que pulses un enlace a otro sitio.
- La copia contiene material de tus profesores, tus notas y nombres de compañeros en los foros. No la compartas.

## Compatibilidad

Probada en Moodle 4.5 y 5.1 con el tema predeterminado (Boost), y en 4.5 con Classic. Otras versiones y temas pueden necesitar ajustes. La interfaz está en inglés.

## Código

| Archivo | Función |
| --- | --- |
| `background.js` `detect.js` `access.js` | Encuentra el Moodle del usuario, el curso abierto y la lista de cursos |
| `app.html` `app.css` `app.js` | La página de exportación |
| `rules.js` | Qué enlaces se pueden abrir, y los nombres de archivo |
| `crawler.js` | Abre páginas, descarga archivos y reescribe enlaces |
| `capture.js` | Espera a que cargue una página de Moodle y la captura |
| `clean.js` | Quita de una página lo que solo funciona con conexión |
| `open.js` `copy.html` `copy.js` | Muestran una copia desde la extensión |
| `frame.html` `frame.js` | El marco aislado donde se dibujan sus páginas |
| `offline.js` `theme-copy.js` | Secciones, menús, búsqueda y colores en la copia sin conexión |
| `texts.js` | Lee el texto de los documentos para el buscador |
| `vendor/` | [PDF.js](https://mozilla.github.io/pdf.js/), que lee los PDF |
| `i18n.js` `_locales/` | Los textos de la interfaz |
| `tests/` | Pruebas automáticas, no hacen falta para usar la extensión |

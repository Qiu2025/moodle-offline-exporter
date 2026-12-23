<p align="center"><a href="README.md">English</a> · <b>Español</b></p>

# Moodle Offline Exporter

Extensión para Chrome y Edge que guarda un curso completo de Moodle como copia sin conexión. Se ve como el original, y los archivos quedan ordenados por sección y se abren directamente: un clic lleva al contenido, lo haya configurado como lo haya configurado el profesor, y Ctrl + clic lo abre en una pestaña.

<p align="center"><img src="docs/screenshot.png" width="640" alt="La página de exportación a mitad de un curso: a la izquierda el curso, al 64 %, con sus dos fases; a la derecha la carpeta a la que va; y entre ambos, cuánto se ha guardado"></p>

## Instalación

1. Descarga el ZIP de la [última versión](https://github.com/Qiu2025/moodle-offline-exporter/releases/latest) y descomprímelo en una carpeta que vayas a conservar. La extensión se ejecuta desde ahí.
2. Abre `chrome://extensions` (`edge://extensions` en Edge) y activa el **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y elige la carpeta que contiene `manifest.json`.

Para actualizar, sustituye el contenido de esa carpeta por el de la nueva versión y pulsa la flecha de recarga en la tarjeta de la extensión.

## Uso

1. Inicia sesión en Moodle y abre el curso.
2. Pulsa el icono de la extensión. La página muestra tus cursos, con el que tienes abierto ya marcado, y la carpeta a la que van: la primera vez, pulsa **Choose folder**; después, pulsa la propia carpeta para cambiarla. El navegador no admite Documentos, Escritorio ni Descargas tal cual, pero sí una carpeta que esté dentro; si la tuya contiene otras cosas, los cursos van a una carpeta `Moodle` dentro de ella. La carpeta se recuerda.
3. Pulsa **Save course** y permite el acceso a tu Moodle y a la carpeta. Las páginas se vuelven a leer cada vez, pero los archivos ya guardados allí no se descargan de nuevo.
4. Espera mientras descarga el curso y crea la copia sin conexión, hasta que diga que está guardado. Hasta entonces, no cierres la página de exportación ni el grupo de pestañas plegado llamado «Saving…»: ahí se leen las páginas.
5. Pulsa **Open** (**Open my courses** si has guardado varios), o abre `index.html` en la carpeta del curso cuando quieras. La página muestra también qué hay de nuevo desde la última vez y qué falta, con su motivo.

Si pulsas el icono fuera de Moodle, escribe la dirección del tuyo. La extensión busca ahí tus cursos y solo te muestra Moodle si tienes que iniciar sesión; después cierra esa pestaña y vuelve sola. Si la dirección es una página con enlaces a varios Moodle, te pregunta cuál es el tuyo.

Para varios cursos, marca los que quieras. La fecha junto a un curso indica cuándo lo guardaste por última vez. Si pulsas el icono en tu área personal de Moodle, se abre la misma lista. Se guardan uno tras otro, cada uno en su carpeta, y `Moodle.html`, junto a ellas, los enumera y permite buscar en todos a la vez. Si un curso falla, los demás continúan; para volver a intentarlo, pulsa el botón que aparece al final.

El título de la pestaña muestra el progreso, así que puedes hacer otra cosa mientras tanto. Una notificación avisa cuando termina o cuando hace falta iniciar sesión. Si algo se interpone:

- **Your session has expired** (la sesión ha caducado): pulsa **Log in**. Cuando hayas entrado, esa pestaña se cierra y la página de exportación vuelve y continúa.
- **No connection** (sin conexión), o **Moodle is not responding** (Moodle no responde): continúa por sí sola.
- **La detienes, o cierras una pestaña que utiliza**: lo ya leído se convierte en una copia que funciona, y al final se indica qué falta; **Continue** sigue desde ahí. Una copia completa anterior se queda como estaba.
- **El antivirus o el navegador bloquea un archivo**: la exportación sigue sin él y lo nombra al final. Si es un archivo de la propia copia, dice qué no podrá hacer sin él, como buscar.

El signo de interrogación de abajo a la derecha abre una página con respuestas a las dudas más comunes.

Al exportar de nuevo en el mismo sitio, solo se descargan los archivos que falten o hayan cambiado, y al final se indican las novedades desde la última vez.

### Opciones

Están bajo el botón, y tal como vienen sirven para la mayoría de los cursos. Se recuerda lo que elijas, salvo **Include lessons and SCORM**, que vuelve a estar desactivada cada vez.

| Opción | Por defecto | Si la activas |
| --- | --- | --- |
| Include external files | Activada | Guarda también las imágenes y los archivos públicos de otros sitios que enlaza el curso: Google Drive y Docs, Dropbox, SharePoint y enlaces directos a PDF, vídeos y similares. No se usan tus cuentas en esos sitios, así que un archivo que solo tú puedes abrir no se guarda. Requiere acceso a todos los sitios, que el navegador te pide y que se retira al terminar la exportación. Si lo rechazas, la opción se desactiva y el curso se guarda sin esos archivos. |
| Skip files over 100 MB | Desactivada, sin límite | Omite los archivos más grandes, que quedan como enlaces a Moodle. Puedes cambiar el tamaño. |
| Include lessons and SCORM | Desactivada, se omiten | Los abre también, lo que puede afectar a tus notas. Antes de activarla, la página dice qué puede pasar y vuelve a preguntar. Se explica más abajo. |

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

- El contenido de otros sitios, como YouTube o Teams. Los enlaces siguen en las páginas. **Include external files** guarda los que sean archivos públicos.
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

Tú no puedes deshacerlo. Si esto te importa, guarda el curso cuando ya no quede trabajo pendiente, pero antes de perder el acceso: algunas universidades dan de baja a los estudiantes poco después de que termine. La copia que guardaste se conserva.

Las herramientas externas y los tipos de actividad que la extensión no conoce no se abren nunca. Una herramienta podría recibir tu nombre y tu correo, y no hay forma de saber qué hace una actividad desconocida. Además de las actividades propias de Moodle, conoce estos plugins, que solo registran la visita: Attendance, Group choice, Journal, Lightbox Gallery, Questionnaire y Scheduler. Aparecen con sus enlaces al final de la exportación.

## Privacidad

- La extensión usa la sesión que ya tienes abierta en el navegador. No lee tu contraseña, y no tiene servidor propio ni rastreo.
- En este ordenador solo recuerda tus opciones, la última carpeta, la dirección de tu Moodle y un historial de tus exportaciones: curso, fecha, carpeta y cantidades. **Clear history**, en la página de ayuda, lo elimina, y las copias se conservan.
- Las páginas se cargan como cuando las visitas, así que el contenido incrustado de otros sitios, como un vídeo de YouTube, se pide a esos sitios. También los archivos públicos que enlaza el curso, salvo que desactives **Include external files**; tus cuentas en ellos no se usan.
- Los scripts de las páginas del curso no se ejecutan en la copia. Los sitios web que alguien haya subido al curso como archivos conservan los suyos, igual que al descargarlos de Moodle, pero **Open** los muestra sin scripts, así que algunos se ven incompletos ahí. Ábrelos desde la carpeta si te fías de ellos.
- **Open** muestra las páginas encerradas en un marco que no puede usar la extensión ni la red. Nada sale de tu ordenador salvo que pulses un enlace a otro sitio.
- La copia contiene material de tus profesores, tus notas y nombres de compañeros en los foros, así que no deberías compartirla.

## Compatibilidad

Probada en Moodle 4.5 y 5.1 con el tema predeterminado (Boost), y en 4.5 con Classic. Otras versiones y temas pueden necesitar ajustes. La interfaz está en inglés.

## Código

| Archivo | Función |
| --- | --- |
| `background.js` `detect.js` `access.js` | Encuentra el Moodle del usuario, el curso abierto y la lista de cursos |
| `app.html` `app.css` `app.js` | La página de exportación |
| `ui/page.js` `state.js` `dom.js` `format.js` | Lo que comparten sus módulos: los datos actuales, qué muestra cada estado y funciones auxiliares |
| `ui/connect.js` `courses.js` `folder.js` `options.js` | Encuentran un Moodle y permiten elegir cursos, carpeta y opciones |
| `ui/run.js` `progress.js` `attention.js` | Guardan los cursos elegidos, muestran el progreso y avisan al usuario |
| `ui/summary.js` `results.js` `history.js` | Muestran los resultados y las exportaciones anteriores |
| `help.html` `help.js` | La página de ayuda |
| `export/exporter.js` | Dirige la exportación de un curso, desde la primera página hasta la copia terminada |
| `export/crawler.js` `rules.js` `outline.js` | Encuentran las páginas y los archivos del curso, y deciden qué enlaces se pueden abrir |
| `export/tabs.js` `capture.js` | Cargan las páginas en pestañas en segundo plano y las capturan |
| `export/network.js` `downloader.js` `stopper.js` | Hacen las peticiones, descargan los archivos y pausan o detienen la exportación |
| `export/disk.js` `state.js` `library.js` | Escriben en la carpeta, registran lo guardado y crean la lista de cursos |
| `export/rewrite.js` `clean.js` `assets.js` | Convierten las páginas capturadas en páginas que funcionan sin conexión |
| `export/search.js` `texts.js` | Crean el índice del buscador, con el texto de los documentos |
| `export/common.js` | Tiempos de espera, errores y funciones que comparten los módulos anteriores |
| `open.js` `copy.html` `copy.js` | Muestran una copia desde la extensión |
| `frame.html` `frame.js` | El marco aislado donde se dibujan sus páginas |
| `offline.js` `theme-copy.js` | Secciones, menús, búsqueda y colores en la copia sin conexión |
| `vendor/` | [PDF.js](https://mozilla.github.io/pdf.js/), que lee los PDF |
| `i18n.js` `_locales/` | Los textos de la interfaz |
| `tests/` | Pruebas automáticas, no hacen falta para usar la extensión |

<p align="center"><a href="README.md">English</a> · <b>Español</b></p>

# Moodle Offline Exporter

Extensión para Chrome y Edge que guarda un curso completo de Moodle como copia sin conexión. Se ve como el original, y los archivos quedan ordenados por sección y se abren directamente.

<p align="center"><img src="docs/screenshot.png" width="640" alt="La página de exportación a mitad de un curso: un anillo de progreso, el número de páginas y archivos, y una casilla por cada elemento guardado"></p>

## Instalación

1. En GitHub, elige **Code → Download ZIP** y descomprímelo en una carpeta que vayas a conservar. La extensión se ejecuta desde ahí.
2. Abre `chrome://extensions` (`edge://extensions` en Edge) y activa el **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y elige la carpeta que contiene `manifest.json`.

## Uso

1. Inicia sesión en Moodle y abre el curso.
2. Pulsa el icono de la extensión y después el botón grande. Permite el acceso a tu Moodle y elige dónde guardar. Si no aparece la ventana para elegir carpeta, pulsa el botón otra vez.
3. Espera a que se cierre el anillo. Hasta entonces, no cierres la página de exportación ni las dos pestañas que abre.
4. Abre `index.html` en la carpeta del curso.

Un candado indica que la sesión ha caducado o que se ha perdido la conexión. Púlsalo, inicia sesión y vuelve a la página de exportación para continuar.

### Opciones

Todas están desactivadas por defecto, lo adecuado para la mayoría de los cursos.

| Opción | Por defecto | Si la activas |
| --- | --- | --- |
| Imágenes externas | Desactivada | Guarda también las imágenes alojadas en otros sitios. Requiere acceso a todos los sitios. |
| Lecciones · SCORM | Desactivada, se omiten | También las abre. Puede iniciar un temporizador o registrar un intento. |
| Tamaño de archivo | Sin límite | Omite los archivos que superen los MB que indiques. |

## Qué obtienes

```
Nombre del curso/
  index.html         la página del curso
  files/             PDF, documentos y vídeos, por sección y actividad
  pages/             foros, revisiones de cuestionarios, tareas, notas y otras páginas
  assets/            estilos e iconos
  report.html        lo que ha fallado, se ha omitido o está en otro sitio
  export-data.json   permite a la siguiente exportación omitir lo ya guardado
```

Exporta de nuevo en el mismo lugar para actualizar las páginas y añadir los archivos nuevos.

## Qué no funciona sin conexión

- El contenido de otros sitios, como YouTube, Drive o Teams. El informe incluye los enlaces.
- Las actividades H5P, de las que se guarda una imagen de la primera pantalla.
- Todo lo que necesita el servidor, como buscar, publicar o entregar.

## Privacidad

- La extensión usa la sesión que ya tienes abierta en el navegador. No ve tu contraseña ni envía tus datos a ningún sitio.
- Solo abre páginas que ya puedes ver, y no entrega ni modifica nada. Moodle registra estas visitas como cualquier otra, y las actividades que se completan al verlas pueden quedar marcadas como hechas.
- La copia contiene material de tus profesores, tus notas y nombres de compañeros en los foros. No la publiques.

## Compatibilidad

Probada en Moodle 4.5 con el tema predeterminado (Boost). Otras versiones y temas pueden necesitar ajustes. La interfaz está en inglés, español y chino, según el idioma del navegador.

## Código

| Archivo | Función |
| --- | --- |
| `background.js` | Identifica el curso al pulsar el icono |
| `app.html` `app.css` `app.js` | La página de exportación |
| `rules.js` | Qué enlaces se pueden abrir, y los nombres de archivo |
| `crawler.js` | Abre páginas, descarga archivos y reescribe enlaces |
| `capture.js` | Espera a que cargue una página de Moodle y la captura |
| `offline.js` | Secciones y menús en la copia sin conexión |
| `i18n.js` `_locales/` | Traducciones |
| `tests/` | Pruebas automáticas, no hacen falta para usar la extensión |

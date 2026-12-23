// A small server that mimics the parts of Moodle the exporter relies on.
import http from 'node:http';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const PDF = Buffer.from(`%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2/MediaBox[0 0 300 100]/Resources<</Font<</F 7 0 R>>>>>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/Contents 5 0 R>>endobj
4 0 obj<</Type/Page/Parent 2 0 R/Contents 6 0 R>>endobj
5 0 obj<</Length 38>>stream
BT /F 12 Tf 10 50 Td (Portada) Tj ET
endstream endobj
6 0 obj<</Length 40>>stream
BT /F 12 Tf 10 50 Td (El gradiente) Tj ET
endstream endobj
7 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF
`);

export async function startMoodle() {
  const site = { hits: [], fetched: [], loggedIn: true, version: 1, trouble: {} }; // fetched: requests made by the extension itself, not by a page
  // trouble: path -> what goes wrong on each successive request by the extension or a tab: a status, 'cut' (stalls halfway) or 'hold' (never responds)
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, site.origin);
    const path = url.pathname.replace('/campus', '') + url.search;
    site.hits.push(path);
    if (req.headers['sec-fetch-dest'] === 'empty') site.fetched.push(url.pathname.startsWith('/callado/') ? url.pathname : path);
    const send = (type, body, status = 200) => { res.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body) }); res.end(body); };
    const go = to => { res.writeHead(303, { location: site.root + to }); res.end(); };
    const page = (title, body, course = 7) => send('text/html; charset=utf-8', `<!DOCTYPE html><html><head><title>${title}</title>
      <link rel="stylesheet" href="${site.root}/theme/styles.php/boost/1/all"><script>window.M={cfg:{wwwroot:"${site.root}",sesskey:"SECRET1"},util:{pending_js:[]}}</script></head>
      <body class="path-mod course-${course}" id="page-x"><a href="${site.root}/login/logout.php?sesskey=SECRET1">Salir</a>
      <button data-toggler="drawers" data-target="indice">Índice</button><div id="indice" class="drawer drawer-left show"></div><div id="courseindex" data-flexitour="highlight"><div id="courseindex-content"></div></div><span data-flexitour="container">TOUR</span>
      <nav class="navbar"><a href="${site.root}/mod/page/view.php?id=50">Ayuda</a></nav><main id="region-main"><h1>${title}</h1>${body}</main>
      <script>setTimeout(()=>{document.getElementById('courseindex-content').innerHTML=\`
        <div class="courseindex-section" data-id="31" data-number="1"><a data-for="section_title">Tema 1</a>
        <div data-for="cm" data-id="1"><a class="courseindex-link" href="${site.root}/mod/page/view.php?id=1">Apuntes</a></div>
        <div data-for="cm" data-id="2"><a class="courseindex-link" href="${site.root}/mod/resource/view.php?id=2">Guía</a></div></div>\`},300)</script></body></html>`);

    const wrong = /^(empty|document)$/.test(req.headers['sec-fetch-dest']) && site.trouble[path]?.shift();
    if (wrong === 'hold') return;
    if (wrong === 'cut') { res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': PDF.length }); res.write(PDF.subarray(0, 5)); return; }
    if (wrong) return send('text/html', 'error', wrong);
    if (path === '/login/img/libro.png') return send('image/png', PNG);
    const visitor = (title, cls, root = site.root) => send('text/html; charset=utf-8', `<!DOCTYPE html><title>${title}</title><script>window.M={cfg:{wwwroot:"${root}",sesskey:"SECRET1"}}</script><body${path.startsWith('/login/') ? ' id="page-login-index"' : ''} class="course-1 ${cls}"><div class="usermenu"><a href="${root}/login/index.php">Log in</a></div>${title}</body>`);
    if (url.pathname === '/') return send('text/html', '<title>Portal</title><script>location.href = "/portal.php"</script>'); // redirects to a page that only links to Moodle sites
    if (url.pathname === '/portal.php') return send('text/html; charset=utf-8', `<title>Universidad</title><h1>Universidad</h1><a href="/campus/">Grados</a> <a href="/campus/"><img alt=""></a> <a href="/otro/login/index.php">Másteres</a> <a href="/ayuda.html">Ayuda</a> <a href="https://example.org/">Fuera</a>`);
    if (url.pathname.endsWith('/lib/ajax/service-nologin.php')) {
      if (req.headers.cookie) site.told = true;
      const root = url.pathname.split('/lib/')[0];
      return ['/campus', '/otro'].includes(root) ? send('application/json', JSON.stringify([{ error: false, data: { wwwroot: site.origin + root, sitename: 'Campus &amp; ' + root } }])) : send('text/html', 'not found', 404);
    }
    if (url.pathname.startsWith('/otro/')) return url.pathname === '/otro/my/' ? (res.writeHead(303, { location: '/otro/login/index.php' }), res.end()) : visitor('Otro', 'notloggedin', site.origin + '/otro');
    if (url.pathname === '/ayuda.html') return send('text/html', '<title>Ayuda</title>Nada');
    if (path === '/' && !site.loggedIn) return visitor('Portada', site.guests ? '' : 'notloggedin'); // public, as on many sites
    if (path.startsWith('/login/')) return visitor('Login', 'notloggedin');
    if (path === '/theme/image.php/otra.css') return send('text/css', '@import url(/campus/theme/styles.php/1/all);');
    if (path.startsWith('/theme/styles.php')) return send('text/css', '@import url(/campus/theme/image.php/otra.css); .collapse:not(.show){display:none} h1{background:url(/campus/theme/image.php/bg)} @font-face{font-family:x;src:url(/campus/theme/font.php/x.woff2)} h1{filter:url(\'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg"><filter id="r"><feOffset/></filter></svg>#r\')}');
    if (path.startsWith('/theme/image.php')) return send('image/png', PNG);
    if (path.startsWith('/theme/font.php')) return send('font/woff2', 'font');
    if (req.headers.host.startsWith('127.0.0.2')) { // another site
      if (req.headers.cookie) return send('text/plain', 'cookies must not be sent', 400);
      if (url.pathname.startsWith('/callado/')) return; // never responds
      if (url.pathname === '/fuera/apuntes.pdf') { res.setHeader('content-disposition', 'attachment; filename="x.pdf"'); return send('application/pdf', PDF); }
      return send('text/html', 'Log in');
    }
    if (!site.loggedIn && site.sso) { res.writeHead(303, { location: site.origin.replace('127.0.0.1', 'localhost') + '/campus/login/' }); return res.end(); }
    if (!site.loggedIn) return go('/login/index.php');
    if (path.endsWith('/notas.pdf')) { // like Moodle, uses a hash of the content as the ETag
      const tag = `"${site.version}"`; res.setHeader('etag', site.compressed ? `W/${tag.slice(0, -1)}-gzip"` : tag);
      if (req.headers['if-none-match'] === tag) { res.writeHead(304); return res.end(); }
      return send('application/pdf', 'v' + site.version);
    }
    if (path.startsWith('/mod/lti/launch.php')) return send('text/html', 'data sent');
    if (path.startsWith('/pluginfile.php/22/')) return send('application/pdf', 'otra');
    if (path.endsWith('/web.html')) return send('text/html', `<title>web ${site.web}</title>`);
    if (path.startsWith('/pluginfile.php')) return path.includes('.png') ? send('image/png', PNG) : path.includes('falta') ? send('text/html', 'no', 404) : site.unsized ? (res.writeHead(200, { 'content-type': 'application/pdf' }), res.write(PDF), res.end()) : send('application/pdf', PDF); // unsized: no Content-Length
    if (path.startsWith('/lib/ajax/service.php') && path.includes('timeline')) return send('application/json', JSON.stringify([{ error: false, data: { courses: [
      { id: 7, fullname: 'Curso de prueba', startdate: 3 }, { id: 8, fullname: 'Otro &amp; curso', startdate: 2 }, { id: 9, fullname: 'Curso cerrado', startdate: 1 }] } }]));
    switch (path) {
      case '/': case '/my/': case '/my/courses.php': return page('Mis cursos', '', 1);
      case '/my/lento.php': return page('Mis cursos', `<img src="${site.other}/callado/x.png">`, 1); // never finishes loading
      case '/user/preferences.php': return page('Preferencias', '', 1);
      case '/course/view.php?id=8': return page('Otro & curso', '', 8);
      case '/grade/report/user/index.php?id=8': return page('Notas', '', 8);
      case '/course/view.php?id=12': return go('/mod/forum/view.php?id=120');
      case '/mod/url/view.php?id=121&forceview=1': return page('Vídeo', `<div class="urlworkaround"><a href="${site.other}/fuera/apuntes.pdf">abrir</a></div>`, 12);
      case '/mod/forum/view.php?id=120': return page('Curso de un foro', `<li class="section" id="section-1" data-id="9"><div id="module-121"><span data-activityname="Tema: repaso"></span><a href="${site.root}/mod/url/view.php?id=121">v</a></div></li><a href="${site.other}/fuera/privado.pdf" target="_blank">p</a>${[123, 124, 125].map(n => `<div id="module-${n}"><a href="${site.root}/mod/resource/view.php?id=${n}" onclick="window.open('${site.root}/mod/resource/view.php?id=${n}&amp;redirect=1', '', 'width=620'); return false;">m${n}</a></div>`).join('')}<div id="module-126"><a href="${site.root}/mod/url/view.php?id=126">m126</a></div><div id="module-127"><a href="${site.root}/mod/url/view.php?id=127">m127</a></div><a href="${site.root}/mod/forum/view.php?id=120">Foro</a>${[...Array(9).keys()].map(n => `<img src="${site.other}/callado/${n}.png">`).join('')}`, 12);
      case '/grade/report/user/index.php?id=12': return page('Notas', '', 12);
      case '/course/view.php?id=20': return go('/mod/lti/view.php?id=200');
      case '/course/view.php?id=9': return go('/enrol/index.php?id=9');
      case '/enrol/index.php?id=9': return page('Matriculación', '', 9);
      case '/course/view.php?id=7': return page('Curso de prueba', `<ul><li class="section" id="section-1" data-id="31" data-number="1">
        <a data-for="sectiontoggler" data-toggle="collapse" href="#c1" aria-expanded="true">Tema 1</a><div id="c1" class="collapse show">
        <div id="module-1"><a href="${site.root}/mod/page/view.php?id=1">Apuntes</a></div>
        <div id="module-2"><a href="${site.root}/mod/resource/view.php?id=2">Guía</a></div>
        <div id="module-3"><a href="${site.root}/mod/lesson/view.php?id=3">Lección</a></div>
        <div id="module-4"><a href="${site.root}/mod/url/view.php?id=4">Enlace</a></div>
        <div id="module-5"><a href="${site.root}/mod/page/view.php?id=5">De otro curso</a></div>
        <div id="module-7"><a href="${site.root}/mod/lti/view.php?id=7">Herramienta</a></div>
        <div id="module-8"><a href="${site.root}/mod/someplugin/view.php?id=8">Plugin</a></div>
        <div id="module-13"><a href="${site.root}/mod/choicegroup/view.php?id=13">Equipos</a></div>
        <div id="module-14"><a href="${site.root}/mod/assign/view.php?id=14">Entrega</a></div>
        <div id="module-9"><a href="${site.root}/mod/page/view.php?id=9">Hostil</a></div>
        <div id="module-10"><a href="${site.root}/mod/page/view.php?id=10">Salta</a></div>
        <div id="module-11"><a href="${site.root}/mod/url/view.php?id=11">Enlace hostil</a></div>
        <a href="${site.root}/course/overview.php?id=7">Actividades</a>
        ${site.twin ? `<div id="module-22"><a href="${site.root}/mod/resource/view.php?id=22">Otra guía</a></div>` : ''}
        ${site.version > 1 ? `<div id="module-12"><a href="${site.root}/mod/page/view.php?id=12">Repaso</a></div>` : ''}
        <div id="module-6"><a href="${site.root}/mod/quiz/view.php?id=6">Test</a></div></div></li></ul>`);
      case '/mod/page/view.php?id=1': return page('Apuntes', `<div id="page-content" class="blocks-pre"><div class="columnleft"><div class="block block_navigation">Menú</div></div></div><img src="${site.root}/pluginfile.php/1/mod_page/content/1/foto.png">
        <a href="${site.root}/pluginfile.php/1/mod_page/content/1/falta.pdf">Falta</a><a href="${site.root}/pluginfile.php/1/mod_forum/attachment/3/notas.pdf">Notas</a>${site.web ? `<a href="${site.root}/pluginfile.php/1/mod_page/content/1/web.html">Web</a>` : ''}<div class="singlebutton"><form><button>Responder</button></form></div><div data-region="message-drawer">Mensajes</div><a class="btn" href="">Destacar</a><p class="no-overflow"><input type="checkbox"> Tarea del profesor</p><a href="${site.root}/user/view.php?id=2">Perfil</a><a href="${site.root}/mod/page/view.php?id=51">Contacto</a><img src="${site.root}/login/img/libro.png">`);
      // The ways a teacher can configure an item: open in a new window, embedded, with a description, and an embedded video
      case '/mod/resource/view.php?id=123': return page('Ventana', `<div class="activity-description" id="intro"><span class="resourcedetails">2 KB PDF</span></div><div class="resourceworkaround">Clic en <a href="${site.root}/pluginfile.php/123/mod_resource/content/1/ventana.pdf" onclick="window.open('x')">ventana.pdf</a></div>`, 12);
      case '/mod/resource/view.php?id=124': return page('Dentro', `<div class="resourcecontent resourcepdf"><object data="${site.root}/pluginfile.php/124/mod_resource/content/1/dentro.pdf" type="application/pdf"></object></div>`, 12);
      case '/mod/resource/view.php?id=125': return page('Explicado', `<div class="activity-description" id="intro"><p>Leed solo el apartado 2</p></div><div class="resourceworkaround">Clic en <a href="${site.root}/pluginfile.php/125/mod_resource/content/1/explicado.pdf">explicado.pdf</a></div>`, 12);
      case '/mod/url/view.php?id=126&forceview=1': return page('Película', '<div class="resourcecontent"><div class="mediaplugin"><iframe src="https://www.youtube.com/embed/abcdefghijk"></iframe></div></div>', 12);
      case '/mod/url/view.php?id=127&forceview=1': return page('Enlace a un archivo', `<div class="urlworkaround"><a href="${site.root}/pluginfile.php/9/course/section/9/programa.pdf">abrir</a></div>`, 12);
      case '/mod/resource/view.php?id=22': return go('/pluginfile.php/22/mod_resource/content/1/Gu%C3%ADa.pdf');
      case '/mod/resource/view.php?id=2': return go('/pluginfile.php/2/mod_resource/content/1/Gu%C3%ADa.pdf');
      case '/mod/url/view.php?id=4&forceview=1': return page('Enlace', '<div class="urlworkaround"><a href="https://example.org/lectura">abrir</a></div>');
      case '/course/overview.php?id=7': return page('Actividades', `<div id="course-overview-page">${['forum', 'quiz'].map(m => `
        <a data-bs-toggle="collapse" href="#${m}_overview" aria-expanded="false">${m}</a><div id="${m}_overview" class="collapse">
        <div data-region="loading-icon-container" data-modname="${m}">Cargando</div></div>`).join('')}</div>
        <script>document.getElementById('course-overview-page').addEventListener('core_collapsable_section_shown', e => { // only the forum panel ever loads
          const p = e.target.querySelector('[data-modname=forum]');
          if (p) setTimeout(() => { p.innerHTML = 'Foro de dudas'; p.dataset.loaded = true; }, 300);
        })</script>`);
      case '/mod/choicegroup/view.php?id=13': return page('Equipos', `<form method="post"><input type="hidden" name="sesskey" value="SECRET1"><table class="choicegroups"><tr><th>Grupo <a role="button" class="choicegroup-memberdisplay btn" href="#">Mostrar miembros</a></th></tr>
        <tr><td><input type="radio" name="answer" checked> Grupo 3</td><td><div class="choicegroups-membersnames hidden" style="">Compañera de equipo</div></td></tr></table><input type="submit" value="Guardar"></form><style>.hidden{display:none}</style>`);
      case '/h5p/embed.php?url=x': return send('text/html', `<body style="margin:0"><div class="h5p-content"></div><script>setTimeout(() => { document.querySelector('.h5p-content').innerHTML = '<p style="height:200px;margin:0">Ejercicio interactivo</p>'; }, 600)</script></body>`);
      case '/mod/assign/view.php?id=14': return page('Entrega', `<div class="submissionstatustable"><table><tr><th>Texto</th><td><a href="#" class="expand_t1">más</a><div class="summary_t1">Mi res…</div><div class="full_t1" hidden>Mi respuesta entera</div></td></tr>
        <tr><th>Comentarios</th><td><div><a href="#" class="comment-link" role="button">Comentarios (2)</a><div class="comment-ctrl" style="display:none"><ul class="comment-list"></ul><div class="comment-area"><textarea></textarea></div></div></div></td></tr></table></div>
        <iframe class="h5p-player" style="height:0" src="${site.root}/h5p/embed.php?url=x"></iframe>
        <iframe src="${site.other}/embed/video" title="Clase grabada"></iframe>
        <div class="video-js" title="Tema 3" data-setup-lazy='{"sources":[{"type":"video/youtube","src":"https://www.youtube.com/watch?v=abcdefghijk"}]}'><div></div></div>
        <button>Insertar tabla</button><script>document.querySelector('.comment-link').onclick = e => { e.preventDefault(); const box = document.querySelector('.comment-ctrl'); box.style.display = 'block';
          setTimeout(() => { box.firstChild.innerHTML = '<li><div class="comment-message">Muy buen trabajo</div></li>'; }, 300); };</script>`);
      case '/mod/page/view.php?id=12': return page('Repaso', '');
      case '/mod/page/view.php?id=51': return page('Contacto', '', 1);
      case '/mod/page/view.php?id=5': return page('De otro curso', '', 8);
      case '/mod/page/view.php?id=9': return page('Hostil', `<iframe src="javascript:parent.hacked=1"></iframe>
        <div><template shadowrootmode="open"></template><template shadowrootmode="open"><img src="x:" onerror="window.hacked=1"></template></div>
        <svg width="50" height="20"><a id="evil" xlink:href="javascript:window.hacked=1"><text y="15">clic</text></a></svg>
        <iframe src="${site.root}/mod/lti/launch.php?id=77"></iframe><a href="${site.root}/mod/someplugin/index.php?id=7">x</a><a href="#secci%F3n">x</a><a data-toggle="collapse" href="#%F3">x</a>
        <video src="${site.root}/tokenpluginfile.php/TOKEN1/1/v.mp4"></video>
        <a href="${site.root}/rss/file.php/1/TOKEN1/mod_forum/1/rss.xml">RSS</a><img src="${site.root}/tokenpluginfile.php/TOKEN1/1/user/icon/x.gif">
        <img src="${site.root}/mod/url/view.php?id=99&amp;redirect=1"><p data-key="SECRET1">SECRET1</p>
        <p style="background:url(${site.root}/tokenpluginfile.php/TOKEN1/1/bg.png)">x</p><style>@font-face{font-family:y;src:url(${site.root}/tokenpluginfile.php/TOKEN1/1/y.woff2)}</style>`);
      case '/mod/page/view.php?id=10': return go('/mod/lesson/view.php?id=33');
      case '/mod/url/view.php?id=11&forceview=1': return page('Enlace hostil', `<div class="urlworkaround"><a href="javascript:window.hacked=1">abrir</a></div>`);
      case '/mod/lesson/view.php?id=33':
      case '/mod/lesson/view.php?id=3': return page('Lección', '');
      case '/mod/quiz/view.php?id=6': return page('Test', `<script>for (const f of ['core_user_set_user_preferences', 'core_xapi_statement_post', 'core_courseformat_get_state']) fetch('${site.root}/lib/ajax/service.php?sesskey=SECRET1&info=' + f, { method: 'POST', body: '[]' }); fetch('${site.root}/r.php/api/rest/v2/user/current/preferences/x', { method: 'POST' })</script><form action="${site.root}/mod/quiz/startattempt.php" method="post"><input type="hidden" name="sesskey" value="SECRET1"><button>Empezar</button></form>`);
      case '/grade/report/user/index.php?id=7': return page('Notas', '');
      default: return send('text/html', 'not found', 404);
    }
  });
  await new Promise(r => server.listen(0, '0.0.0.0', r));
  site.origin = `http://127.0.0.1:${server.address().port}`;
  site.root = site.origin + '/campus';
  site.other = site.origin.replace('127.0.0.1', '127.0.0.2');
  site.close = () => { server.closeAllConnections(); server.close(); };
  return site;
}

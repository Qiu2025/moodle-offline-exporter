/* Light and dark in the offline copy. Moodle has no dark colours, so the page is inverted and the pictures are inverted back.
   Runs before the page is drawn, so that it does not flash. */
(function () {
  'use strict';
  if (window !== window.top && !window.moShell) return; // moShell: shown by the extension, in a frame
  var root = document.documentElement, chosen = null, style = document.createElement('style');
  try { chosen = localStorage.getItem('mo-theme'); } catch (e) { /* the browser keeps nothing for files */ }
  style.textContent = '@media screen{html.mo-dark{background:#fff;filter:invert(.91) hue-rotate(180deg)}' +
    'html.mo-dark :is(img:not(.icon,.activityicon,.texrender,.iconsmall),video,iframe,embed,object,.card-img,#mo-toast){filter:invert(1) hue-rotate(180deg)}' +
    'html.mo-dark #region-main img:not(.icon,.activityicon,.texrender,.iconsmall,.userpicture){background:#fff}' +
    'html.mo-dark :is(video,iframe,embed,object) :is(img,video){filter:none}}';
  root.appendChild(style);
  root.classList.toggle('mo-dark', chosen ? chosen === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches);
  window.moTheme = function () {
    var dark = root.classList.toggle('mo-dark');
    try { localStorage.setItem('mo-theme', dark ? 'dark' : 'light'); } catch (e) { /* only for this page, then */ }
  };
})();

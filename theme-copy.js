/* Light and dark mode in the offline copy. Moodle has no dark theme, so the page is inverted and images are inverted back.
   Runs before the first paint, to avoid a flash of the wrong theme. */
(function () {
  'use strict';
  if (window !== window.top && !window.moShell) return; // moShell: opened from the extension, which uses a frame
  var root = document.documentElement, chosen = null, style = document.createElement('style');
  try { chosen = localStorage.getItem('mo-theme'); } catch (e) { /* storage is unavailable for file:// pages in some browsers */ }
  style.textContent = '@media screen{html.mo-dark{background:#fff;filter:invert(.91) hue-rotate(180deg)}' +
    'html.mo-dark :is(img:not(.icon,.activityicon,.texrender,.iconsmall),video,iframe,embed,object,.card-img,#mo-toast){filter:invert(1) hue-rotate(180deg)}' +
    'html.mo-dark #region-main img:not(.icon,.activityicon,.texrender,.iconsmall,.userpicture){background:#fff}' +
    'html.mo-dark :is(video,iframe,embed,object) :is(img,video){filter:none}}';
  root.appendChild(style);
  root.classList.toggle('mo-dark', chosen ? chosen === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches);
  window.moTheme = function () {
    var dark = root.classList.toggle('mo-dark');
    try { localStorage.setItem('mo-theme', dark ? 'dark' : 'light'); } catch (e) { /* storage is unavailable: applies to this page only */ }
  };
})();

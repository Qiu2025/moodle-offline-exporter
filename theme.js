// Runs before the first paint, to avoid a flash of the wrong theme
if (localStorage.theme) document.documentElement.dataset.theme = localStorage.theme;

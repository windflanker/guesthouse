// Loaded in <head> so the saved theme applies before the page paints.
(function () {
  var saved = null;
  try { saved = localStorage.getItem('tg-theme'); } catch (e) {}
  var dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();

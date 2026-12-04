(function () {
  try {
    var stored = localStorage.getItem('testfed_theme') || 'system';
    var isDark =
      stored === 'dark' ||
      (stored === 'system' &&
        window.matchMedia &&
        window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', isDark);
  } catch (e) {}
})();

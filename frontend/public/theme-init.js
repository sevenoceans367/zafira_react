// Apply the saved theme before the first paint so dark mode never flashes white.
// Kept in step with packages/shared-ui/src/theme/themeMode.js.
(function () {
  try {
    if (localStorage.getItem('zafira-theme') === 'dark') {
      var root = document.documentElement;
      root.setAttribute('data-theme', 'dark');
      root.setAttribute('data-bs-theme', 'dark');
    }
  } catch (e) {
    // Storage blocked: stay light.
  }
})();

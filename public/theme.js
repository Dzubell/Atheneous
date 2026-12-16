// Classic script in <head>: apply the saved theme before first paint, then wire the toggle buttons.
const root = document.documentElement;
const saved = (() => { try { return localStorage.getItem('theme'); } catch { return null; } })();
if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;

const isDark = () => (root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches);
const paint = () => document.querySelectorAll('[data-theme-toggle]').forEach((b) => {
  b.textContent = isDark() ? '☀ Sáng' : '☾ Tối';
  b.ariaLabel = isDark() ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối';
});
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('[data-theme-toggle]').forEach((b) => b.addEventListener('click', () => {
    root.dataset.theme = isDark() ? 'light' : 'dark';
    try { localStorage.setItem('theme', root.dataset.theme); } catch { /* private mode: theme lasts for this visit */ }
    paint();
  }));
  paint();
});

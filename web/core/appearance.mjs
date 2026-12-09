// Stops measured for the original glass surface. Keep the 15% default.
const stops = [0, 15, 50, 100];
function interpolate(level, values) {
  const i = stops.findIndex(stop => stop >= level);
  if (i <= 0) return values[0];
  const fraction = (level - stops[i - 1]) / (stops[i] - stops[i - 1]);
  return values[i - 1] + fraction * (values[i] - values[i - 1]);
}

export function applyAppearance(settings = {}) {
  const root = document.documentElement;
  if (settings.theme && settings.theme !== 'default') root.dataset.palette = settings.theme;
  const media = matchMedia('(prefers-reduced-transparency: reduce)');
  function applyGlass() {
    const level = Math.max(0, Math.min(100, Number(settings.glass ?? 15)));
    const prop = (name, value) => root.style.setProperty(name, value);
    prop('--glass-fill', media.matches ? .96 : interpolate(level, [.50, .55, .63, .76]));
    prop('--glass-blur', media.matches ? '0px' : interpolate(level, [1, 1.5, 2.5, 4]) + 'px');
    prop('--glass-light', media.matches ? 1 : interpolate(level, [1, 1.01, 1.02, 1.04]));
    prop('--glass-sat', media.matches ? 1 : interpolate(level, [1.90, 1.82, 1.80, 1.65]));
  }
  applyGlass();
  media.addEventListener('change', applyGlass);
}

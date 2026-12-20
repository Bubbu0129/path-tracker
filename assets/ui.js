export const $ = id => document.getElementById(id)
export const clamp = (value, min, max) => Math.max(min, Math.min(value, max))

const icons = {
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  countdown: '<circle cx="12" cy="14" r="8"/><path d="M10 2h4m-2 0v4m6 2 2-2m-8 8 3-4"/>',
  train:
    '<rect x="5" y="3" width="14" height="15" rx="3"/><path d="M5 10h14M12 4v6M7 21l2-3m8 3-2-3M9 14h.05M15 14h.05"/>',
  sliders:
    '<path d="M3 7h4m6 0h8M3 17h8m6 0h4"/><circle cx="10" cy="7" r="3"/><circle cx="14" cy="17" r="3"/>',
  refresh: '<path d="M20 11a8.3 8.3 0 0 0-14-5L3 9m0-6v6h6m-5 4a8.3 8.3 0 0 0 14 5l3-3m0 6v-6h-6"/>',
  help: '<circle cx="12" cy="12" r="9.4"/><path d="M9 9a3.05 2.85 0 1 1 5 2.2c-1 .65-2 1-2 2.1M12 16.8h.01"/>',
  github:
    '<path d="M9 21v-3c-4 1.3-4-2-6-2.5M15 21v-3.5c0-1-.3-1.8-1-2.4 4-.4 6.5-2 6.5-6.1 0-1.5-.6-2.7-1.6-3.6.3-1.2.2-2.4-.2-3.4-1.6.1-3 1-3.9 1.6a12 12 0 0 0-5.6 0C8.3 3 6.9 2.1 5.3 2c-.4 1-.5 2.2-.2 3.4A4.7 4.7 0 0 0 3.5 9c0 4.1 2.5 5.7 6.5 6.1-.7.6-1 1.4-1 2.4v.5"/>',
  layers: '<path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  eye: '<path d="M2 12Q12-3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  hidden: '<path d="M3 3l18 18M5.4 6.8Q3 9 2 12q7 10 15 6M9 5q7-2 13 7l-2 3M10 10a3 3 0 0 0 4 4"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  right: '<path d="m9 6 6 6-6 6"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="m6 6 12 12M6 18 18 6"/>',
  fit: '<path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5"/>',
  focus:
    '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/>',
}
export const icon = (id, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24"
  fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round"
  aria-hidden="true">${icons[id]}</svg>`

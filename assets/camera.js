import { project } from './track.js'
import { $, clamp } from './ui.js'

const maxZoom = 18

export function camera(stops, render) {
  const tiles = $('tiles'),
    svg = $('map'),
    err = $('tile-error'),
    images = new Map(),
    fingers = new Map()
  let w,
    h,
    inset,
    cx,
    cy,
    minZoom,
    z,
    home = true,
    drag = false,
    first,
    paint,
    task
  function draw() {
    $('plus').disabled = z >= maxZoom
    $('minus').disabled = z <= minZoom
    render({ screen, w, h, z })
  }
  const scale = () => 256 * 2 ** z
  const screen = (coord) => {
    const [x, y] = project(coord)
    return [w / 2 + (x - cx) * scale(), h / 2 + (y - cy) * scale()]
  }
  const all = Object.values(stops)
  function bounds(coords) {
    const projected = coords.map(project)
    const xs = projected.map(p => p[0]), ys = projected.map(p => p[1])
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) }
  }
  const limits = bounds(all)
  function check() {
    err.hidden = ![...images.values()].some((a) => a.failed)
  }
  function layout(load = true) {
    if (!w || !h || !cx) return
    const current = new Set(),
      // TIGERweb Hydro tiles end at 15 here. Scale them at higher zooms.
      level = Math.min(15, Math.floor(z + 0.25)),
      n = 2 ** level,
      span = scale() / n
    if (load)
      for (let i = Math.floor(cx * n - w / 2 / span); i < cx * n + w / 2 / span; i++) {
        for (let j = Math.floor(cy * n - h / 2 / span); j < cy * n + h / 2 / span; j++) {
          const key = [level, i, j].join('/')
          current.add(key)
          if (images.has(key)) continue
          const img = new Image(),
            item = { img, i, j, n }
          img.alt = ''
          img.draggable = false
          img.decoding = 'async'
          images.set(key, item)
          img.onerror = () => {
            item.failed = true
            img.hidden = true
            check()
          }
          img.src = `https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Hydro/MapServer/tile/${level}/${j}/${i}`
          tiles.append(img)
        }
      }
    for (const [key, { img, i, j, n: m }] of images) {
      if (load && !current.has(key)) {
        img.remove()
        images.delete(key)
        continue
      }
      const s = scale() / m,
        x = (i - cx * m) * s + w / 2,
        y = (j - cy * m) * s + h / 2
      img.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + (s + 0.35) / 256 + ')'
    }
    check()
    draw()
  }
  function fitZoom(box) {
    const width = Math.max(1, w - inset.left - inset.right)
    const height = Math.max(h * 0.43, h - inset.top - inset.bottom)
    const pixels = Math.min(
      width / (box.right - box.left || 1e-6),
      height / (box.bottom - box.top || 1e-6)
    )
    return clamp(Math.log2(pixels / 256), 10, 15.5)
  }
  function fit(coords = all) {
    home = coords === all
    const box = home ? limits : bounds(coords)
    const { left, right, top, bottom } = inset
    z = home ? minZoom : Math.max(minZoom, fitZoom(box))
    cx = (box.left + box.right) / 2 + (right - left) / 2 / scale()
    cy = (box.top + box.bottom) / 2 + (bottom - top) / 2 / scale()
    layout()
  }
  const east = () =>
    fit(
      Object.keys(stops)
        .filter((k) => !['NWK', 'HAR'].includes(k))
        .map((k) => stops[k])
    )
  function resize() {
    w = svg.clientWidth
    h = svg.clientHeight
    if (!w || !h) return
    svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h)
    inset = w <= 760
      ? { left: 42, right: 57, top: 85, bottom: 121 }
      : { left: 87, right: 114, top: Math.min(230, h * 0.25), bottom: 94 }
    minZoom = Math.floor(fitZoom(limits))
    if (home) fit()
    else {
      z = Math.max(z, minZoom)
      layout()
    }
  }
  function move(delta, px = w / 2, py = h / 2, dx = 0, dy = 0) {
    const old = scale()
    z = clamp(z + delta, minZoom, maxZoom)
    home = false
    const u = scale()
    cx = clamp(
      cx + (px - w / 2) / old - (px - w / 2 + dx) / u,
      limits.left - (w * 0.28) / u,
      limits.right + (w * 0.28) / u
    )
    cy = clamp(
      cy + (py - h / 2) / old - (py - h / 2 + dy) / u,
      limits.top - (h * 0.28) / u,
      limits.bottom + (h * 0.28) / u
    )
    if (!paint)
      paint = requestAnimationFrame(() => {
        paint = null
        layout(false)
      })
    clearTimeout(task)
    task = setTimeout(() => layout(), 140)
  }
  const local = (e) => {
    const r = svg.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      move(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -170, 170) * 0.0045, ...local(e))
    },
    { passive: false }
  )
  svg.onpointerdown = (e) => {
    if (e.button !== 0) return
    if (!fingers.size) {
      drag = false
      first = local(e)
    }
    fingers.set(e.pointerId, local(e))
    if (fingers.size > 1) drag = true
  }
  svg.onpointermove = (e) => {
    const p = local(e),
      q = fingers.get(e.pointerId)
    if (!q || (!drag && dist(first, p) < 5)) return
    drag = true
    svg.setPointerCapture(e.pointerId)
    const other = [...fingers].find(([id]) => id !== e.pointerId)?.[1]
    if (other)
      move(
        Math.log2(Math.max(0.1, dist(p, other)) / Math.max(0.1, dist(q, other))),
        (other[0] + q[0]) / 2,
        (other[1] + q[1]) / 2,
        (p[0] - q[0]) / 2,
        (p[1] - q[1]) / 2
      )
    else move(0, 0, 0, p[0] - q[0], p[1] - q[1])
    fingers.set(e.pointerId, p)
  }
  for (const type of ['pointerup', 'pointercancel', 'pointerleave'])
    svg.addEventListener(type, (e) => {
      if (type !== 'pointerleave' || !svg.hasPointerCapture(e.pointerId)) fingers.delete(e.pointerId)
    })
  svg.addEventListener(
    'click',
    (e) => {
      if (drag && e.detail) {
        e.stopImmediatePropagation()
        e.preventDefault()
      }
    },
    true
  )
  svg.ondblclick = (e) => {
    if (!e.target.closest('[data-stop],[data-run]')) move(0.75, ...local(e))
  }
  $('fit').onclick = () => fit()
  $('plus').onclick = () => move(0.8)
  $('minus').onclick = () => move(-0.8)
  $('east').onclick = east
  err.querySelector('button').onclick = () => {
    for (const [id, r] of images)
      if (r.failed) {
        r.img.remove()
        images.delete(id)
      }
    layout()
  }
  new ResizeObserver(resize).observe(svg)
  resize()
  return { fit, draw, touch: () => fingers.size }
}

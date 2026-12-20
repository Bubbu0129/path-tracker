import { names, services, heading } from './rail.js'
import { timer, serves } from './time.js'
import { $, clamp, icon } from './ui.js'
import { railPlan } from './track.js'

const T = ([x, y]) => 'translate(' + x + ' ' + y + ')',
  path = (p) => p.map(([x, y], i) => (i ? 'L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2)).join('')
// Keep the same SVG element across ticks, including keyboard focus and hover.
function patch(parent, id, html, props) {
  let el = $(parent + '-' + id)
  if (!el) {
    el = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    el.id = parent + '-' + id
    $(parent).append(el)
  }
  for (const [k, v] of Object.entries(props)) if (el.getAttribute(k) !== String(v)) el.setAttribute(k, v)
  if (el.html !== html) {
    el.innerHTML = html
    el.html = html
  }
}
function paint(d, line, width, ghost = false) {
  const stroke = (color, dash = false) => `<path d="${d}" stroke="${color}" stroke-width="${width}"
   stroke-linejoin="round" fill="none" ${dash ? 'stroke-dasharray="9 9"' : 'stroke-linecap="round"'}/>`
  if (ghost) return stroke('white')
  return line === 'via' ? stroke(services.orange.color) + stroke(services.blue.color, true) : stroke(services[line].color)
}
const dirs = {
  N: [0, -1],
  NE: [1, -1],
  E: [1, 0],
  SE: [1, 1],
  S: [0, 1],
  SW: [-1, 1],
  W: [-1, 0],
  NW: [-1, -1],
}
const pref = {
  NWK: 'S SE SW',
  HAR: 'N NE E',
  JSQ: 'N SW NW',
  GRV: 'SW S W',
  EXP: 'SE E S',
  NEW: 'W NW E',
  HOB: 'N NW W',
  WTC: 'E SE NE',
  CHR: 'S SW W',
  '09S': 'SE E S',
  '14S': 'E NE W',
  '23S': 'E W NW',
  '33S': 'N NW E',
}
const ctx = document.createElement('canvas').getContext('2d')
// Try the preferred sides of each station first, penalizing overlaps and clipped labels.
function place(s, x, y, boxes, samples, view, eta, solid) {
  const { w, h, z } = view,
    small = w < 720,
    f = small ? 12.8 : z >= 14 ? 16 : 14.6
  let text = names[s]
  if (z < 11.9) text = s === 'JSQ' || s === 'WTC' ? s : text.split(' ')[0]
  else if (small) text = s === 'WTC' ? s : text.replace('Street', 'St').replace('Place', 'Pl')
  const words = small && text.length > 10 ? text.split(' ') : [text]
  ctx.font = '720 ' + f + 'px system-ui, sans-serif'
  const W = Math.max(...words.map((t) => ctx.measureText(t).width), eta ? eta.length * 8.1 + 12 : 0) + 4,
    H = f * 1.15 * words.length + (eta ? 24 : 0)
  let best = Infinity,
    pick
  const choices = [...new Set([...pref[s].split(' '), ...Object.keys(dirs)])]
  for (const gap of [14, 25, 42, 62, 83])
    for (const [k, key] of choices.entries()) {
      const [dx, dy] = dirs[key],
        g = dx && dy ? gap * 0.72 : gap
      const xx = x + dx * (g + W / 2),
        yy = y + dy * (g + H / 2),
        inside = x > 0 && x < w && y > 0 && y < h
      const a = inside ? clamp(xx, W / 2 + 5, w - W / 2 - 5) : xx,
        b = inside ? clamp(yy, H / 2 + 5, h - H / 2 - 22) : yy
      const box = [a - W / 2, b - H / 2, a + W / 2, b + H / 2]
      let cost = gap + k * 7 + (Math.abs(a - xx) + Math.abs(b - yy) > 2 ? 99 : 0)
      if (cost >= best) continue
      for (const q of boxes)
        if (q[2] + 3 > box[0] && q[0] - 3 < box[2] && q[3] + 3 > box[1] && q[1] - 3 < box[3]) cost += 250
      if (
        cost < best &&
        samples.some(([u, v]) => u > box[0] - 2 && u < box[2] + 2 && v > box[1] - 3 && v < box[3] + 3)
      )
        cost += 75
      if (cost < best) {
        best = cost
        pick = { a, b, box, dx, dy }
      }
    }
  const { a, b, box, dx, dy } = pick
  boxes.push(box)
  const u = clamp(x, box[0], box[2]),
    v = clamp(y, box[1], box[3])
  const leader =
    Math.hypot(x - u, y - v) > 19
      ? `<path d="${path([
          [x + dx * 7, y + dy * 7],
          [u, v],
        ])}" stroke="#6d8098" pointer-events="none"/>`
      : ''
  const spans = words
    .map((word, i) => `<tspan x="${a}" y="${box[1] + f * (0.86 + i * 1.15)}">${word}</tspan>`)
    .join('')
  const label = `${leader}<text class="name" font-size="${f}" text-anchor="middle">${spans}</text>`
  if (!eta) return label
  const tw = Math.max(36, eta.length * 8.1 + 12)
  return `${label}<g transform="${T([a, box[3] - 11])}">
   <rect x="${-tw / 2}" width="${tw}" y="-10.5" height="21" rx="6"
     fill="${solid ? '#142e4b' : 'white'}" stroke="${solid ? 'white' : '#56667c'}"/>
   <text text-anchor="middle" font-size="12.8" y="4.4" font-weight="720"
     fill="${solid ? 'white' : '#17304a'}">${eta}</text>
 </g>`
}

// At overview scale the two tubes can be less than a pixel apart.
// Taper the extra screen gap at the shores and remove it when zoomed in.
function riverGap(pair, z, minPixels) {
  if (!pair) return 0
  const distance = pair.gap * 256 * 2 ** z
  return Math.sign(distance) * pair.taper * Math.max(0, minPixels - Math.abs(distance)) / 2
}

// The camera and service mix change less often than the trains.
let background = {}
function rails(view, net, width, shown, dim) {
  const { screen, z } = view
  const key = [screen(net.points.JSQ), z, width, shown].join('|')
  if (background.key !== key) {
    const samples = [], positions = {}
    const layers = railPlan(net.lines, shown).map(({ line, key, lanes }) => {
      const coords = net.lines[key]
      const pts = coords.map(screen)
      const pixels = coords.map((point, i) => {
        const [x, y] = pts[i], a = pts[i - 1] ?? pts[i], b = pts[i + 1] ?? pts[i]
        const dx = b[0] - a[0], dy = b[1] - a[1]
        const k = (lanes[i].offset * width * 1.04) / (Math.hypot(dx, dy) || 1)
        const gap = riverGap(net.crossings.get(point), z, lanes[i].count * width + 3)
        return [x - dy * k, y + dx * k + gap]
      })
      positions[key] = pixels
      samples.push(...pixels)
      return { d: path(pixels), ink: line }
    })
    const outline = layers.map(({ d, ink }) => paint(d, ink, width + 2.6, true)).join('')
    const tracks = layers.map(({ d, ink }) => paint(d, ink, width)).join('')
    background = { key, samples, positions, html: outline + tracks }
  }
  patch('rails', 'ink', background.html, { opacity: dim ? 0.15 : 1 })
  return background
}

// Show all moving trains and one future departure for each origin and destination.
function chooseMarkers(runs, active) {
  const markers = [],
    first = new Map()
  for (const r of runs) {
    if (!r.pos.queued) markers.push(r)
    else {
      const key = r.route.key + r.end,
        prev = first.get(key)
      if (!prev || active === r || (prev !== active && prev.times[0] > r.times[0])) first.set(key, r)
    }
  }
  markers.push(...first.values())

  return markers
}

// Separate colliding symbols without moving the underlying position.
function markerPoint(pt, angle, origin, placed, scale, { w, h }) {
  let [x, y] = pt
  if (origin) {
    const shift = {
      JSQ: [-0.7, 0.75],
      WTC: [0, 1],
      NWK: [-0.93, 0.48],
      HOB: [1, -0.2],
      '33S': [0.96, -0.34],
    }[origin] || [1, 0]
    x += shift[0] * 33 * scale
    y += shift[1] * 33 * scale
  }
  const gap = 34 * scale,
    free = (u, v) => placed.every((p) => Math.hypot(p[0] - u, p[1] - v) > gap * 0.95)
  if (!free(x, y)) {
    outer: for (const m of [1, 1.55, 2.2])
      for (const d of [1.57, -1.57, 0, 3.14, 0.785, -0.785, 2.36, -2.36]) {
        const u = x + Math.cos(angle + d) * gap * m,
          v = y + Math.sin(angle + d) * gap * m
        if (free(u, v) && u > 12 && u < w - 12 && v > 12 && v < h - 12) {
          x = u
          y = v
          break outer
        }
      }
  }

  return [x, y]
}

function markerSvg(line, angle, point, [x, y], size, queued, lit) {
  const ink = services[line].color
  const color = line === 'via' ? 'url(#via)' : ink
  const tip = line === 'via' ? (Math.cos(angle) > 0.01 ? services.orange.color : services.blue.color) : color
  const rotate = `rotate(${(angle * 180) / Math.PI})`
  const leader =
    Math.hypot(x - point[0], y - point[1]) > 12 * size
      ? `<path d="${path([point, [x, y]])}" stroke="${ink}" stroke-width="2.6"
      ${queued ? 'stroke-dasharray="3 2"' : ''} pointer-events="none"/>`
      : ''
  const ring = lit ? `<circle r="22" fill="none" stroke="${color}" stroke-width="2.5" opacity=".6"/>` : ''
  const arrow = queued
    ? ''
    : `<path transform="${rotate}" d="M9 -9 L23 0 L9 9Z"
   stroke="white" stroke-width="4" stroke-linejoin="round" fill="${color}"/>`
  const center = queued
    ? '<circle r="11.7" fill="white"/>'
    : `<path transform="${rotate}" d="M10 -7 L23 0 L10 7Z" fill="${tip}"/>`
  return `${leader}<g transform="${T([x, y])} scale(${size})">
   <circle r="22" fill="transparent"/>${ring}${arrow}
   <circle r="16.6" fill="white"/><circle r="14.1" fill="${color}"/>${center}
   <g transform="translate(-10 -10)" color="${queued ? ink : 'white'}">${icon('train')}</g>
 </g>`
}

export function draw(view, net, { runs, t, active, pin, shown, station, visible, clock }) {
  const { screen, w, h, z } = view,
    scale = w < 720 ? 0.82 : 1,
    width = w < 720 ? 3.4 : clamp(3.9 + (z - 13) * 0.38, 3.6, 6)
  const points = Object.fromEntries(Object.entries(net.points).map(([s, coord]) => [s, screen(coord)]))
  const { samples, positions } = rails(view, net, width, shown, active)
  let highlight = ''
  const future = new Map()
  const markers = chooseMarkers(runs, active)
  const placed = [],
    boxes = Object.values(points).map(([x, y]) => [x - 9, y - 9, x + 9, y + 9])
  for (const r of markers) {
    const lit = active === r, pos = r.pos
    const track = net.trace(r, pos, positions[r.route.key])
    const { a, b, point: pt } = track
    const angle = Math.atan2(b[1] - a[1], b[0] - a[0]),
      l = r.route.line,
      stops = r.route.stops
    if (lit) {
      const d = path(track.rest)
      highlight = paint(d, l, width + 6, true) + paint(d, l, width + 1.8)
      for (let i = pos.next; i <= r.end; i++) if (serves(r, i)) future.set(stops[i], i)
    }

    const [x, y] = markerPoint(pt, angle, pos.queued ? stops[0] : null, placed, scale, view)
    placed.push([x, y])
    const pad = 17 * scale
    boxes.push([x - pad, y - pad, x + pad, y + pad])
    const size = scale * (lit ? 1.12 : 1) * (pos.queued ? 0.87 : 1)
    const shape = markerSvg(l, angle, pt, [x, y], size, pos.queued, lit)
    patch('trains', r.id, shape, {
      'data-run': r.id,
      role: 'button',
      tabindex: 0,
      'aria-label':
        (pos.queued ? 'Upcoming ' : '') +
        'Train to ' +
        heading(r) +
        ', ' +
        names[stops[pos.next]] +
        ' ' +
        timer(r, pos.next, t, clock),
      'aria-pressed': pin === r.id,
      opacity: active && !lit ? 0.18 : 1,
    })
  }
  for (const el of [...$('trains').children])
    if (!markers.some((r) => r.id === Number(el.dataset.run))) el.remove()
  patch('trace', 'route', highlight, {})
  for (const s of Object.keys(points).sort((a, b) => Number(future.has(b)) - Number(future.has(a)))) {
    const p = points[s],
      i = future.get(s),
      dim = active ? !future.has(s) : !visible.has(s)
    const ends = [...net.platforms[s].values()].map(coord => {
      const [x, y] = screen(coord)
      return [x - p[0], y - p[1]]
    })
    const spread = ends.some(([x, y]) => Math.hypot(x, y) > 6)
    const shape =
      '<circle r="14" fill="transparent"/>' +
      (station === s ? '<circle r="16" fill="#2556da" fill-opacity=".17" stroke="#2254cd"/>' : '') +
      (spread
        ? `<g stroke-linecap="round" fill="none"><path d="${path(ends)}" stroke="#132e49" stroke-width="9"/>
           <path d="${path(ends)}" stroke="white" stroke-width="4.5"/></g>`
        : `<circle r="${w < 720 ? 4.5 : 5.9}" fill="white" stroke="#132e49" stroke-width="2.6"/>`)
    patch('stops', s, shape, {
      transform: T(p),
      'data-stop': s,
      role: 'button',
      tabindex: 0,
      'aria-label': names[s] + ' departures',
      opacity: dim ? 0.32 : 1,
    })
    patch(
      'labels',
      s,
      place(
        s,
        ...p,
        boxes,
        samples,
        view,
        i != null ? timer(active, i, t, clock, true) : '',
        active?.reports[i]
      ),
      { 'data-stop': s, opacity: dim ? 0.28 : 1 }
    )
  }
}

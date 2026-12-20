import { routes } from './rail.js'
const rad = Math.PI / 180
export const project = ([x, y]) => [(x + 180) / 360, 0.5 - Math.asinh(Math.tan(y * rad)) / (2 * Math.PI)]
// Great-circle distance between consecutive GeoJSON vertices, in meters.
export function meters([x, y], [u, v]) {
  return (
    12742017.6 *
    Math.asin(
      Math.sqrt(
        Math.sin(((v - y) * rad) / 2) ** 2 +
          Math.cos(y * rad) * Math.cos(v * rad) * Math.sin(((x - u) * rad) / 2) ** 2
      )
    )
  )
}
export function segment(p) {
  const d = [0] // cumulative distance, one entry per vertex
  for (let i = 1; i < p.length; i++) d.push(d[i - 1] + meters(p[i - 1], p[i]))
  return { p, d, len: d.at(-1) }
}
// Measure on the real track, then interpolate on either the geographic or screen coordinates.
export function split({ p, d, len }, f, coords = p, start = 0, end = coords.length - 1) {
  const target = len * f
  let i = 1
  while (i < p.length - 1 && d[i] < target) i++
  const a = coords[start + i - 1],
    b = coords[start + i],
    q = (target - d[i - 1]) / (d[i] - d[i - 1] || 1)
  const point = a.map((v, j) => v + (b[j] - v) * q)
  return {
    a, b, point, target,
    // Only a selected train needs the remaining path.
    get rest() { return [point, ...coords.slice(start + i, end + 1)] },
  }
}

// Normal operating directions. The feed does not report single-tracking.
const tubes = { EXPWTC: 'F', WTCEXP: 'E', HOBCHR: 'B', NEWCHR: 'B', CHRHOB: 'A', CHRNEW: 'A' }

// Match each river vertex with the opposite tube at the same longitude.
// The renderer can then make a small gap without changing the measured tracks.
function pairTubes(crossings, edge, other) {
  const shore = edge.tube === 'A' || edge.tube === 'B' ? -74.0107 : -74.0141
  for (const point of edge.p) {
    const [x, y] = point
    if (y > 40.732 || x <= -74.0322 || x >= shore) continue // exclude the Hoboken turn and land
    const i = other.findIndex(([u, v], j) =>
      j > 0 && v < 40.732 && (u - x) * (other[j - 1][0] - x) <= 0 && u !== other[j - 1][0])
    if (i < 1) continue
    const [a, b] = other[i - 1], [u, v] = other[i]
    const lat = b + (v - b) * (x - a) / (u - a)
    const gap = project(point)[1] - project([x, lat])[1]
    const taper = Math.min(1, (x + 74.0322) / 0.0025, (shore - x) / 0.0025)
    crossings.set(point, { gap, taper })
  }
}

export function network(data) {
  const platforms = {}, edges = {}, lines = {}, indices = {}, crossings = new Map()
  for (const { properties, geometry } of data.features) {
    const { key, stop_indices: ix } = properties
    const { line, stops } = routes.find(r => r.key === key)
    const p = geometry.coordinates.slice()
    lines[key] = p
    indices[key] = ix
    stops.forEach((s, i) => {
      // Different services can use the same platform, or the opposite end of a station.
      platforms[s] ??= new Map()
      const nodes = platforms[s], node = p[ix[i]].join()
      // The special service switches between two relations at the same OSM node.
      if (nodes.has(node)) p[ix[i]] = nodes.get(node)
      else nodes.set(node, p[ix[i]])
      if (!i) return
      const pair = stops[i - 1] + s
      const part = p.slice(ix[i - 1], ix[i] + 1)
      const tube = tubes[pair]
      const edge = { ...segment(part), tube }
      edges[line + pair] = edge
      const back = edges[line + s + stops[i - 1]]
      if (tube && back) {
        pairTubes(crossings, edge, back.p)
        pairTubes(crossings, back, edge.p)
      }
    })
  }
  function leg(r, i) {
    const pair = r.stops[i] + r.stops[i + 1]
    // The through service changes from the WTC branch to the uptown branch at Newport.
    if (r.line === 'special') return edges['orange' + pair] ?? edges['green' + pair]
    return edges[r.line + pair]
  }
  // Only WTC–33rd needs a line assembled from two routes.
  for (const r of routes) {
    if (lines[r.key]) continue
    const legs = r.stops.slice(1).map((_, i) => leg(r, i))
    if (legs.some((e) => !e)) throw Error('Missing track for ' + r.key)
    const points = [legs[0].p[0]], stops = [0]
    for (const { p } of legs) {
      points.push(...p.slice(1))
      stops.push(points.length - 1)
    }
    lines[r.key] = points
    indices[r.key] = stops
  }
  const points = {}
  for (const [s, nodes] of Object.entries(platforms)) {
    const coords = [...nodes.values()]
    points[s] = [0, 1].map(j => coords.reduce((sum, p) => sum + p[j], 0) / coords.length)
  }
  function trace({ route, end }, pos, coords = lines[route.key]) {
    const stops = indices[route.key]
    return split(leg(route, pos.leg), pos.f, coords, stops[pos.leg], stops[end])
  }
  return { points, platforms, lines, crossings, leg, trace }
}

// Keep a service's two tracks together in the line picker. Count each color
// once at a shared vertex, including the out-and-back section at Hoboken.
export function railPlan(lines, shown) {
  const shared = new Map()
  const paths = routes.filter(r => shown.includes(r.line))
  for (const { line, key } of paths) {
    for (const point of lines[key]) {
      const id = point.join()
      if (!shared.has(id)) shared.set(id, { sign: key.endsWith('+') ? 1 : -1, colors: new Set() })
      shared.get(id).colors.add(line)
    }
  }
  return paths.map(({ line, key }) => {
    const lanes = lines[key].map((point) => {
      const { sign, colors } = shared.get(point.join())
      const slot = [...colors].indexOf(line) - (colors.size - 1) / 2
      return { offset: slot * sign, count: colors.size }
    })
    return { line, key, lanes }
  })
}

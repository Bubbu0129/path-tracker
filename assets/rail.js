export const names = {
  NWK: 'Newark',
  HAR: 'Harrison',
  JSQ: 'Journal Square',
  GRV: 'Grove Street',
  EXP: 'Exchange Place',
  NEW: 'Newport',
  HOB: 'Hoboken',
  WTC: 'World Trade Center',
  CHR: 'Christopher Street',
  '09S': '9th Street',
  '14S': '14th Street',
  '23S': '23rd Street',
  '33S': '33rd Street',
}
export const services = {
  red:     { name: 'Newark – WTC', color: '#e53735' },
  orange:  { name: 'Journal Square – 33rd St', color: '#f49204' },
  blue:    { name: 'Hoboken – 33rd St', color: '#187be2' },
  green:   { name: 'Hoboken – WTC', color: '#00925e' },
  via:     { name: 'JSQ – 33rd St via Hoboken', color: '#1566cc' },
  special: { name: 'WTC – 33rd St', color: '#007b73' },
}
export const routes = []
function both(line, ids, a, b) {
  const stops = ids.split(' ')
  routes.push(
    { line, stops, offsets: a, key: line + '+' },
    { line, stops: [...stops].reverse(), offsets: b, key: line + '-' }
  )
}
// PathWidgetXplat 8996b82, TrainBackfillHelper.LineIdToCheckpointsFaster. Seconds.
both('red', 'NWK HAR JSQ GRV EXP WTC', [0, 102, 763, 1050, 1230, 1434], [0, 204, 387, 687, 1353, 1455])
both(
  'orange',
  'JSQ GRV NEW CHR 09S 14S 23S 33S',
  [0, 277, 517, 913, 1033, 1094, 1214, 1316],
  [0, 102, 211, 271, 391, 991, 1231, 1508]
)
// PATH weekday timetable, Nov 16, 2026. HOB–CHR is 8 min out, 10 back.
// Via-Hoboken departures include the turn at HOB (9 and 13 min between reports).
both('blue', 'HOB CHR 09S 14S 23S 33S', [0, 480, 600, 661, 781, 883], [0, 102, 211, 271, 391, 991])
both('green', 'HOB NEW EXP WTC', [0, 222, 522, 744], [0, 222, 518, 740])
both(
  'via',
  'JSQ GRV NEW HOB CHR 09S 14S 23S 33S',
  [0, 277, 517, 1015, 1555, 1675, 1736, 1856, 1958],
  [0, 102, 211, 271, 391, 1171, 1393, 1633, 1910]
)
both(
  'special',
  'WTC EXP NEW CHR 09S 14S 23S 33S',
  [0, 222, 518, 913, 1033, 1094, 1214, 1316],
  [0, 102, 211, 271, 391, 991, 1291, 1513]
)

export const heading = (r) => names[r.route.stops[r.end]] + (r.route.line === 'via' ? ' via Hoboken' : '')
const palette = { D93A30: 'red', FF9900: 'orange', '4D92FB': 'blue', '65C100': 'green' }
const uptown = ['CHR', '09S', '14S', '23S', '33S']
export const dwell = 8
let nextId = 0

function routeFor({ stop, target, color }, throughWtc) {
  const paint = String(color).toUpperCase().replace(/[# ]/g, '').split(',')
  let line = palette[paint[0]]
  if (color === 'via' || (paint.includes('FF9900') && paint.includes('4D92FB'))) line = 'via'
  // A temporary WTC–33rd service can share green's color and its initial stops.
  const fromWtc = target === '33S' && (['WTC', 'EXP'].includes(stop) || line === 'green')
  const toWtc =
    target === 'WTC' &&
    (uptown.includes(stop) || (line === 'green' && throughWtc && ['NEW', 'EXP'].includes(stop)))
  if (fromWtc || toWtc) line = 'special'
  const choices = routes.filter(
    ({ stops }) => stops.includes(stop) && stops.indexOf(target) > stops.indexOf(stop)
  )
  const regular = choices.filter((r) => r.line !== 'via' && r.line !== 'special')
  return choices.find((r) => r.line === line) ?? (regular.length === 1 ? regular[0] : null)
}

function groupReports(reports, now) {
  const groups = new Map()
  const wtc = reports.filter((r) => r.target === 'WTC').map((r) => r.stop)
  const throughWtc = !wtc.includes('HOB') && wtc.some((s) => uptown.includes(s))
  for (const row of reports) {
    const route = routeFor(row, throughWtc)
    if (!route || row.time < now - 150) continue
    const index = route.stops.indexOf(row.stop)
    const end = route.stops.indexOf(row.target)
    const key = route.key + row.target
    if (!groups.has(key)) groups.set(key, { route, end, at: route.stops.map(() => []) })
    groups.get(key).at[index].push(row)
  }
  return groups.values()
}

// Consume each forecast at most once. Equal errors favor the earlier train.
function takeMatch(rows, expected, after, tolerance) {
  let best = -1
  for (const [i, row] of rows.entries()) {
    const error = Math.abs(row.time - expected)
    if (row.time > after && error <= tolerance && (best === -1 || error < tolerance)) {
      best = i
      tolerance = error
    }
  }
  return best < 0 ? null : rows.splice(best, 1)[0]
}

function matchGroup({ route, end, at }, now, tolerance) {
  const runs = []
  const { offsets } = route
  for (const rows of at) rows.sort((a, b) => a.time - b.time)
  for (let i = 0; i < end; i++) {
    for (const seed of at[i]) {
      const reports = { [i]: seed }
      const times = offsets.slice(0, end + 1).map((dt) => seed.time + dt - offsets[i])
      let last = i
      for (let j = i + 1; j < end; j++) {
        const duration = offsets[j] - offsets[last]
        const match = takeMatch(at[j], times[last] + duration, times[last], tolerance)
        if (!match) continue
        // Interpolate gaps using the usual share of the time between two reports.
        for (let k = last + 1; k < j; k++) {
          const share = (offsets[k] - offsets[last]) / duration
          times[k] = times[last] + (match.time - times[last]) * share
        }
        reports[j] = match
        times[j] = match.time
        last = j
      }
      for (let k = last + 1; k <= end; k++) times[k] = times[last] + offsets[k] - offsets[last]
      if (times[end] >= now - dwell) {
        const delayed = Object.values(reports).some((r) => r.delayed)
        runs.push({ id: ++nextId, route, end, times, reports, seen: now, delayed })
      }
    }
  }
  return runs
}

// RidePATH has no train IDs. Keep a selection across polls by pairing the closest runs first.
function reconcile(runs, previous, now, tolerance) {
  const pairs = [],
    used = new Set()
  for (const old of previous) {
    for (const run of runs) {
      if (old.route !== run.route || old.end !== run.end) continue
      const shared = Object.keys(run.reports).filter((i) => old.reports[i])
      const indices = shared.length ? shared : [0, run.end]
      const gap = Math.min(...indices.map((i) => Math.abs(run.times[i] - old.times[i])))
      if (gap <= Math.min(tolerance, 180)) pairs.push({ old, run, gap })
    }
  }
  for (const { old, run } of pairs.sort((a, b) => a.gap - b.gap)) {
    if (used.has(old) || used.has(run)) continue
    used.add(old)
    used.add(run)
    run.id = old.id
  }
  for (const old of previous) {
    const { times, end, seen } = old
    if (used.has(old) || times[0] > now || times[end] < now - dwell) continue
    // Terminals rarely announce inbound trains. Finish the last leg as inferred.
    const onFinalLeg = times[end - 1] <= now + 15 && now - seen <= times[end] - times[end - 1] + 60
    if (now - seen <= 45 || onFinalLeg) runs.push({ ...old, reports: {}, carried: true })
  }
  return runs
}

export function reconstruct(reports, now, tolerance = 120, previous = []) {
  const groups = groupReports(reports, now)
  const runs = Array.from(groups, (g) => matchGroup(g, now, tolerance)).flat()
  return reconcile(runs, previous, now, tolerance)
}

// Determine service before applying user filters or collapsing queued markers.
export function lineStatus(fleet, now, overrides = new Map()) {
  const current = fleet.filter((r) => r.times[r.end] >= now - dwell)
  const running = new Set(current.map((r) => r.route.line))
  const lines = Object.keys(services).filter((l) => l !== 'special' || running.has(l))
  // A manual choice applies only to that line. Others follow the latest reports.
  const shown = lines.filter((l) => overrides.get(l) ?? running.has(l))
  const visible = new Set(routes.filter((r) => shown.includes(r.line)).flatMap((r) => r.stops))
  const runs = current
    .filter(r => shown.includes(r.route.line))
    .map(r => ({ ...r, pos: locate(r, now) }))
  return { runs, running, lines, shown, visible }
}

export function locate({ times, end }, now) {
  let next = 0
  while (next < end && times[next] < now - dwell) next++
  const leg = Math.max(0, next - 1)
  const at = next === 0 || Math.abs(times[next] - now) <= dwell
  const f = next === 0 ? 0 : at ? 1 : (now - times[leg]) / (times[next] - times[leg])
  return { next, leg, at, queued: times[0] > now + 90, f }
}

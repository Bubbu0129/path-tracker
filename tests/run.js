import { reconstruct, locate, routes, lineStatus } from '../assets/rail.js'
import { timer, clockTime, serves } from '../assets/time.js'
import { network, segment, split, meters, railPlan } from '../assets/track.js'
import { normalize, watch, feed, time } from '../assets/feed.js'
import { runInNewContext } from 'node:vm'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
const net = network(JSON.parse(readFileSync('assets/path-routes.geojson')))
const t = Date.parse('2026-12-19T16:00:00-05:00') / 1e3
const paint = {
  red: 'D93A30',
  orange: 'FF9900',
  blue: '4D92FB',
  green: '65C100',
  via: '4D92FB,FF9900',
  special: '65C100',
}
function sheet(rows) {
  return rows.map(([stop, dt, target = '33S', line = 'orange']) => ({
    stop,
    time: t + dt,
    target,
    color: paint[line],
  }))
}
test('all stops, services and directions', () => {
  assert.equal(Object.keys(net.points).length, 13)
  assert.equal(routes.length, 12)
  for (const r of routes) {
    const rows = r.stops.slice(0, -1).map((s, i) => [s, r.offsets[i] + 10, r.stops.at(-1), r.line])
    const runs = reconstruct(sheet(rows), t, 30)
    assert.equal(runs.length, 1, r.key)
    assert.equal(runs[0].route.key, r.key)
    for (let i = 0; i < r.stops.length - 1; i++) {
      const p = locate(runs[0], t + 10 + (r.offsets[i] + r.offsets[i + 1]) / 2)
      assert.equal(p.f, 0.5)
      const { point, rest } = net.trace(runs[0], p)
      assert.deepEqual(rest[0], point)
      assert.deepEqual(rest.at(-1), net.leg(r, r.stops.length - 2).p.at(-1))
      const scale = ([x, y]) => [x * 2, y * 4]
      const screen = net.trace(runs[0], p, net.lines[r.key].map(scale))
      assert.deepEqual(screen.rest, rest.map(scale))
    }
  }
})
test('one minute to Grove Street is 217/277 from JSQ', () => {
  const a = reconstruct(
    sheet([
      ['GRV', 60, '33S', 'orange'],
      ['NEW', 300],
    ]),
    t
  )
  assert.equal(a.length, 1)
  assert.equal(locate(a[0], t).f, 217 / 277)
  assert.ok(locate(a[0], t + 60).at)
  assert.equal(timer(a[0], 2, t), '5 min')
  assert.equal(a[0].times[3] - t, 696)
  assert.ok(timer(a[0], 3, t).startsWith('~'))
})
test('14th Street inference across missing stops', () => {
  const [r] = reconstruct(
    sheet([
      ['14S', 180, 'JSQ'],
      ['NEW', 960, 'JSQ'],
    ]),
    t
  )
  assert.deepEqual(
    [2, 3, 4, 5].map((i) => timer(r, i, t)),
    ['3 min', '~4 min', '~6 min', '16 min']
  )
})
test('closest unused departure, exact threshold, unmatched seed', () => {
  const a = reconstruct(
    sheet([
      ['JSQ', 20],
      ['GRV', 320],
      ['GRV', 299],
      ['NEW', 659],
    ]),
    t
  )
  assert.equal(a.length, 2)
  assert.equal(a[0].reports[1].time, t + 299)
  assert.equal(a[0].reports[2].time, t + 659)
  assert.equal(a[1].reports[1].time, t + 320)
  assert.equal(
    reconstruct(
      sheet([
        ['JSQ', 20],
        ['GRV', 418],
      ]),
      t
    ).length,
    2
  )
})
test('shared terminals, opposite directions, short turns', () => {
  const runs = reconstruct(
    sheet([
      ['GRV', 100, 'WTC', 'red'],
      ['EXP', 280, 'WTC', 'green'],
      ['EXP', 150, 'JSQ', 'red'],
      ['NEW', 40, '33S', 'via'],
      ['GRV', 40],
    ]),
    t
  )
  assert.equal(runs.length, 5)
  const short = lineStatus(runs, t).runs.find(r => r.route.key === 'red-')
  assert.equal(short.end, 3)
  assert.deepEqual(net.trace(short, short.pos).rest.at(-1), net.leg(short.route, 2).p.at(-1))
})
test('terminal leg continues from previous live report until arrival', () => {
  const a = reconstruct(sheet([['23S', 20]]), t),
    b = reconstruct(sheet([]), t + 30, 120, a)
  assert.ok(b[0].carried)
  assert.equal(timer(b[0], b[0].end, t + 30), '~2 min')
  assert.equal(reconstruct(sheet([]), t + 180, 120, b).length, 0)
})
test('stable identity through a missing announcement', () => {
  const a = reconstruct(
    sheet([
      ['JSQ', 2],
      ['GRV', 278],
      ['NEW', 520],
    ]),
    t
  )
  const b = reconstruct(
    sheet([
      ['GRV', 267],
      ['NEW', 519],
    ]),
    t + 30,
    120,
    a
  )
  assert.equal(b.length, 1)
  assert.equal(b[0].id, a[0].id)
})
test('both weekday samples cover 13 stations and match each forecast once', () => {
  const samples = JSON.parse(readFileSync('assets/demo.json'))
  assert.deepEqual(samples.map(s => clockTime(s.fetched)), ['09:05', '09:18'])
  for (const { reports, fetched } of samples) {
    assert.equal(reports.length, 54)
    assert.equal(new Set(reports.map(r => r.stop)).size, 13)
    const runs = reconstruct(reports, fetched)
    assert.deepEqual(lineStatus(runs, fetched).running, new Set(['red', 'orange', 'green', 'blue']))
    assert.equal(
      runs.reduce((n, r) => n + Object.keys(r.reports).length, 0),
      reports.length
    )
    assert.equal(new Set(runs.map((r) => r.id)).size, runs.length)
    assert.ok(runs.every((r) => r.times.every((v, i) => !i || v > r.times[i - 1])))
  }
})
test('distance is measured along each direction’s own geometry', () => {
  const s = segment([
    [0, 0],
    [0.001, 0],
    [0.01, 0],
    [0.01, 0.01],
  ])
  assert.ok(Math.abs(split(s, 0.75).point[1] - 0.005) < 1e-9)
  for (const r of routes)
    for (let i = 0; i < r.stops.length - 1; i++) {
      const e = net.leg(r, i)
      assert.ok(e.len > 0)
      assert.ok(e.p.every(p => net.lines[r.key].includes(p)))
      if (i) assert.equal(net.leg(r, i - 1).p.at(-1), e.p[0])
      for (const f of [0, 0.2, 0.49, 0.727, 1]) {
        const p = split(e, f)
        assert.ok(Math.abs(p.target + segment(p.rest).len - e.len) < 0.01)
      }
    }
})

test('both river crossings follow the correct side for every service, including WTC–33rd', () => {
  // At a common longitude, all services going the same way share the same tube.
  const at = { A: [], B: [], E: [], F: [] }
  const expected = {
    red: ['F', 'E'], green: ['F', 'E'], blue: ['B', 'A'],
    orange: ['B', 'A'], via: ['B', 'A'], special: ['EB', 'AF'],
  }
  for (const route of routes) {
    let sequence = ''
    for (let i = 0; i < route.stops.length - 1; i++) {
      const { p, tube } = net.leg(route, i)
      if (!tube) continue
      sequence += tube
      const pairs = p.filter(point => net.crossings.has(point))
      assert.ok(pairs.length > 0)
      assert.ok(pairs.every(point => (net.crossings.get(point).gap > 0) === (tube === 'F' || tube === 'B')))
      assert.ok(!net.crossings.has(p[0]) && !net.crossings.has(p.at(-1)))
      const x = -74.023
      const j = p.findIndex(([u], j) => j && (u - x) * (p[j - 1][0] - x) < 0)
      assert.ok(j > 0)
      const [u, v] = p[j - 1], [a, b] = p[j]
      assert.equal(a > u, tube === 'F' || tube === 'B')
      at[tube].push([x, v + (b - v) * (x - u) / (a - u)])
    }
    assert.equal(sequence, expected[route.line][route.key.endsWith('+') ? 0 : 1])
  }
  for (const positions of Object.values(at))
    assert.ok(positions.every(p => meters(p, positions[0]) < 1))
  for (const [north, south] of [[at.A[0], at.B[0]], [at.E[0], at.F[0]]]) {
    assert.ok(north[1] > south[1])
    assert.ok(meters(north, south) > 15)
  }
})

test('Hoboken stub is continuous through both reversals and timing is directional', () => {
  for (const [dir, directMin, viaMin] of [['+', 8, 9], ['-', 10, 13]]) {
    const get = line => routes.find(r => r.key === line + dir)
    const via = get('via')
    const i = via.stops.indexOf('HOB')
    const enter = net.leg(via, i - 1), exit = net.leg(via, i)
    const direct = get('orange')
    assert.ok(enter.len + exit.len > net.leg(direct, direct.stops.indexOf(dir === '+' ? 'NEW' : 'CHR')).len + 1000)
    assert.deepEqual(enter.p.at(-1), exit.p[0])
    assert.deepEqual(enter.p.at(-2), exit.p[1])
    for (const [r, minutes] of [[get('blue'), directMin], [via, viaMin]]) {
      const k = r.stops.indexOf(dir === '+' ? 'HOB' : 'CHR')
      assert.equal(r.offsets[k + 1] - r.offsets[k], minutes * 60)
    }
  }
})

test('automatic visibility follows active and upcoming trains in either direction', () => {
  const fleet = reconstruct(sheet([['JSQ', 900, '33S', 'via'], ['WTC', 2400, 'NWK', 'red']]), t)
  const { shown } = lineStatus(fleet, t)
  assert.deepEqual(shown, ['red', 'via'])
  assert.deepEqual(railPlan(net.lines, shown).map(item => item.key), ['red+', 'red-', 'via+', 'via-'])
  assert.deepEqual(lineStatus(fleet, t+6000).shown, [])
  const choices = new Map([['via', false], ['orange', true]])
  assert.deepEqual(lineStatus(fleet, t, choices).shown, ['red', 'orange'])
  choices.clear()
  assert.deepEqual(lineStatus(fleet, t, choices).shown, shown)
})
test('switching to clock time preserves exact forecast, inferred prefix and New York midnight', () => {
  const time = Date.parse('2026-12-20T04:59:59Z') / 1000
  const r = { times: [time, time + 61], reports: { 0: {} } }
  assert.equal(timer(r, 0, time - 10), '10s')
  assert.equal(timer(r, 0, time, true), '23:59')
  assert.equal(timer(r, 1, time, true, true), '~00:01')
  assert.equal(timer(r, 1, time + 60, true), '~00:01')
  assert.equal(timer(r, 1, time, false, true), '~2m')
  assert.equal(clockTime(Date.parse('2026-07-01T15:45Z') / 1000), '11:45')
  assert.equal(clockTime(Date.parse('2026-03-08T07:00Z') / 1000), '03:00')
})
test('a fresh overnight announcement overrides a normally skipped stop', () => {
  const r = { times: [Date.parse('2026-12-20T07:00Z') / 1000], route: { stops: ['09S'] }, reports: {} }
  assert.equal(serves(r, 0), false)
  r.reports[0] = {}
  assert.ok(serves(r, 0))
})

function ridepath(age = 50) {
  const msg = {
    target: '33S', lineColor: 'FF9900', secondsToArrival: '110',
    lastUpdated: new Date((t - age) * 1000).toISOString(),
  }
  return { results: [{ consideredStation: 'GRV', destinations: [{ messages: [msg] }] }] }
}

test('RidePATH uses the message timestamp and rejects stale, future and empty feeds', () => {
  const { reports } = normalize(ridepath(), t)
  assert.equal(reports[0].time, t + 60)
  assert.equal(locate(reconstruct(reports, t)[0], t).f, 217 / 277)
  for (const data of [ridepath(211), ridepath(-46), { results: [] }])
    assert.throws(() => normalize(data, t))
})

test('static demo, late userscript, live, stale fallback and recovery', async (ctx) => {
  let now = t, tick
  globalThis.document = new EventTarget()
  ctx.after(() => delete globalThis.document)
  ctx.mock.method(Date, 'now', () => now * 1000)
  ctx.mock.method(console, 'warn', () => {})
  ctx.mock.method(globalThis, 'setInterval', fn => { tick = fn })
  const files = ctx.mock.method(globalThis, 'fetch', async url => {
    assert.equal(url, './assets/demo.json')
    return new Response(readFileSync('assets/demo.json'))
  })
  const settle = () => new Promise(resolve => setImmediate(resolve))
  watch(time)
  await settle()
  assert.equal(feed.mode, 'demo')
  assert.equal(clockTime(time()), '09:05')
  now += 751
  tick()
  assert.equal(clockTime(feed.snapshot.fetched), '09:18')
  now = t + 1051
  tick()
  assert.equal(clockTime(feed.snapshot.fetched), '09:05')
  now = t
  const calls = []
  const GM = { async xmlHttpRequest(opts) {
    calls.push(opts)
    return { status: 200, responseText: JSON.stringify(ridepath(now === t + 15 ? 250 : 0)) }
  } }
  runInNewContext(readFileSync('path-live.user.js', 'utf8'), {
    GM, document, Event, CustomEvent, performance: { now: Date.now }, setTimeout, clearTimeout,
  })
  await settle()
  assert.equal(feed.mode, 'live')
  assert.equal(calls[0].url, 'https://www.panynj.gov/bin/portauthority/ridepath.json')
  assert.equal(calls[0].anonymous, true)
  assert.equal(calls[0].redirect, 'error')
  now += 15
  tick()
  await settle()
  assert.equal(feed.mode, 'demo')
  assert.equal(files.mock.callCount(), 1)
  document.hidden = true
  now += 15
  tick()
  assert.equal(calls.length, 2)
  document.hidden = false
  document.onvisibilitychange()
  await settle()
  assert.equal(feed.mode, 'live')
})

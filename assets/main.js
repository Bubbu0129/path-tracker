import { names, services, reconstruct, heading, lineStatus } from './rail.js'
import { network } from './track.js'
import { clockTime, serves, timer } from './time.js'
import { camera } from './camera.js'
import { draw } from './draw.js'
import { $, icon } from './ui.js'
import { feed, time, setIntervalSeconds, watch } from './feed.js'

const svg = $('map')
const overrides = new Map()
const key = 'path-tracker:time-mode'
let net,
  map,
  state,
  sheet,
  source,
  clock = false,
  epsilon = 120,
  fleet = []
let pin = null,
  hover = null,
  station = null,
  board = false,
  expanded = false
const close = '<button data-clear aria-label="Close panel">' + icon('x', 18) + '</button>'
const showAll = '<button class="link" data-all>Show all lines</button>'

function clear() {
  pin = hover = station = null
  board = expanded = false
}

function setClock(useClock, save = true) {
  clock = useClock
  const mode = clock ? 'clock' : 'countdown'
  document.querySelector('main').classList.toggle('clock', clock)
  for (const b of document.querySelectorAll('[data-time]'))
    b.setAttribute('aria-pressed', b.dataset.time === mode)
  for (const sample of document.querySelectorAll('[data-example]')) {
    sample.textContent = (sample.classList.contains('open') ? '~' : '') + (clock ? '06:04' : '5m')
  }
  if (save) {
    try {
      localStorage.setItem(key, mode)
    } catch {
      /* Storage is optional. */
    }
    render()
  }
}

function updateFleet() {
  const snapshot = feed.snapshot
  if (snapshot === sheet && feed.mode === source) return
  const keep =
    feed.mode === source &&
    snapshot &&
    sheet &&
    snapshot.fetched >= sheet.fetched &&
    snapshot.fetched - sheet.fetched <= 110
  if (!keep) {
    pin = hover = null
    expanded = false
  }
  fleet = snapshot ? reconstruct(snapshot.reports, snapshot.fetched, epsilon, keep ? fleet : []) : []
  sheet = snapshot
  source = feed.mode
}

function select(id, focus = false) {
  const prev = pin
  clear()
  if (prev !== id) pin = id
  render()
  const run = state.active
  if (focus && run) map.fit(net.trace(run, run.pos).rest)
}
function put(el, html) {
  if (el.html === html) return
  const scroll = el.querySelector('.list')?.scrollTop || 0
  const key = el.contains(document.activeElement) ? document.activeElement.dataset.run : null
  el.innerHTML = html
  el.html = html
  if (scroll) el.querySelector('.list').scrollTop = scroll
  if (key) el.querySelector('[data-run="' + key + '"]')?.focus({ preventScroll: true })
}

function tag(run, i, t) {
  const reported = !!run.reports[i]
  const label = reported ? 'Reported' : 'Inferred'
  return `<time class="${reported ? '' : 'open'}" title="${label} · ${clockTime(run.times[i])} ET">${timer(run, i, t, clock)}</time>`
}

function details(r, t) {
  const { pos: p, route: { stops, line } } = r
  const { len, tube } = net.leg(r.route, p.leg)
  const km = len / 1000
  const crossing = tube && !p.at
    ? `<p>Usual crossing · Tunnel ${tube} ${tube === 'A' || tube === 'E' ? 'westbound' : 'eastbound'}</p>`
    : ''
  const location = p.queued
    ? 'Departs from ' + names[stops[0]]
    : p.at
      ? 'At ' + names[stops[p.next]]
      : names[stops[p.leg]] + ' to ' + names[stops[p.next]]
  const el = $('detail')
  el.className = (pin ? 'pin' : 'hover') + (expanded ? ' expand' : '')
  el.style.setProperty('--color', services[line].color)
  const pct = Math.round(p.f * 100)
  const progress = p.at
    ? ''
    : `<div class="progress"><span><b style="width:${pct}%"></b></span>
    ${pct}% · ${(p.f * km).toFixed(2)} / ${km.toFixed(2)} km</div>`
  let rows = ''
  for (let i = p.next; i <= r.end; i++)
    if (serves(r, i)) {
      rows += `<div class="stop"><i></i>${names[stops[i]]}${tag(r, i, t)}</div>`
    }
  const toggle = `<button class="expand" aria-label="Toggle stops" aria-expanded="${expanded}">${icon(expanded ? 'down' : 'up', 18)}</button>`
  put(
    el,
    `<div class="title">
      <span class="badge ${line}">${icon('train', 22)}</span>
      <div><h2>To ${names[stops[r.end]]}${line === 'via' ? ' <small>via Hoboken</small>' : ''}</h2>
      <p>${r.delayed ? 'Delayed · ' : ''}${location}</p></div>
      ${pin ? toggle + close : ''}
    </div>${crossing}${progress}
    <div class="list">${rows}${r.carried ? '<p>Continuing from the previous report.</p>' : ''}</div>`
  )
}

function departures(runs, t) {
  const rows = runs
    .map((r) => ({ r, i: station ? r.route.stops.indexOf(station) : r.pos.next }))
    .filter(({ r, i }) => !station || (i >= r.pos.next && i < r.end && serves(r, i)))
    .sort((a, b) => a.r.times[a.i] - b.r.times[b.i])
  const html = rows
    .map(({ r, i }) => {
      const line = r.route.line
      let info = (r.pos.queued ? 'From ' : 'Next · ') + names[r.route.stops[i]]
      if (station) info = r.delayed ? 'Delayed' : r.reports[i] ? 'Reported' : 'Inferred'
      return `<button class="departure" data-run="${r.id}">
      <i class="${line}" style="--color:${services[line].color}"></i>
      <span>${heading(r)}<small>${info}</small></span>${tag(r, i, t)}</button>`
    })
    .join('')
  put(
    $('board'),
    `<div class="head"><h2>${station ? names[station] : 'All trains'}</h2>${close}</div>
    <p>${station ? 'Upcoming departures' : 'Next stops and departures'}</p>
    <div class="list">${html || '<p>No upcoming departures on the visible lines.</p>'}</div>`
  )
}

function lineList({ lines, running, shown }) {
  const rows = lines
    .map((line) => {
      const { name, color } = services[line]
      const show = shown.includes(line)
      const idle = !running.has(line)
      const title = name + (!sheet ? '' : idle ? ' · Inactive' : ' · Active or upcoming')
      return `<button class="route" data-line="${line}" title="${title}"
      aria-label="${title}" aria-pressed="${show}">
      <span class="swatch ${line}" style="--color:${color}"></span>
      ${name}${icon(show ? 'eye' : 'hidden', 17)}</button>`
    })
    .join('')
  const reset = overrides.size ? '<button class="link" data-auto>Hide inactive lines</button>' : ''
  put($('rows'), rows + (shown.length < lines.length ? showAll : '') + reset)
}

function status(t) {
  const { mode, busy, connected } = feed
  $('status').className = mode
  $('status').textContent = { live: 'Live', connecting: 'Syncing', demo: 'Demo', failed: 'Offline' }[mode]
  const age = sheet ? Math.max(0, Math.floor(t - sheet.newest)) : 0
  const stamp = clockTime(t) + ' ET'
  $('sync').textContent =
    mode === 'live'
      ? 'Reports ' + (age < 2 ? 'just now' : age + 's ago')
      : mode === 'demo'
        ? 'Jan 22, 2024 · ' + stamp
        : mode === 'failed'
          ? 'Offline'
          : 'Loading reports'
  $('enable').hidden = connected
  $('refresh').hidden = !connected
  $('notice').hidden = !(connected && mode === 'demo') && mode !== 'failed'
  if (!$('notice').hidden) {
    $('notice').firstElementChild.textContent =
      mode === 'demo'
        ? 'RidePATH unavailable · Demo' + (innerWidth <= 1000 ? ' · ' + stamp : '')
        : connected ? 'Departures unavailable' : 'Demo unavailable'
  }
  $('refresh').disabled = $('retry').disabled = busy
}

function render() {
  const t = time()
  updateFleet()
  const service = lineStatus(fleet, t, overrides)
  const { runs, visible } = service
  const active = runs.find((r) => r.id === (pin || hover))
  if (!active) {
    pin = hover = null
    expanded = false
  }
  state = { ...service, t, active, station, pin, clock }
  status(t)
  $('count').querySelector('b').textContent =
    source === 'connecting' ? 'Loading…' : runs.filter((r) => !r.pos.queued).length + ' active'
  document.querySelector('main').classList.toggle('selected', !!active)
  $('filter').hidden = !!(active || station || board)
  $('detail').hidden = !active
  $('board').hidden = !(station || board) || !!active
  if (active) details(active, t)
  if (!$('board').hidden) departures(runs, t)
  if (!$('filter').hidden) lineList(service)
  $('error').hidden = !sheet || visible.size > 0
  if (!$('error').hidden) {
    const reason = service.running.size ? 'All lines are hidden' : 'No active or upcoming trains'
    put($('error'), reason + '<br>' + showAll)
  }
  map?.draw()
}
const compact = () => matchMedia('(max-width:760px),(max-height:610px)').matches
function activate(el) {
  const s = el.closest('[data-stop]')?.dataset.stop,
    r = el.closest('[data-run]')?.dataset.run
  if (r) select(+r)
  else {
    const prev = station
    clear()
    if (s && s !== prev) station = s
    if (!s) $('filter').classList.toggle('fold', compact())
    render()
  }
}
function events() {
  svg.onclick = (e) => activate(e.target)
  svg.onkeydown = (e) => {
    if (['Enter', ' '].includes(e.key)) {
      e.preventDefault()
      activate(e.target)
    }
  }
  svg.onpointerover = (e) => {
    const el = e.target.closest('[data-run]')
    if (
      !el ||
      pin ||
      board ||
      station ||
      map.touch() ||
      e.pointerType === 'touch' ||
      hover === +el.dataset.run
    )
      return
    hover = +el.dataset.run
    render()
  }
  svg.onpointerout = (e) => {
    const el = e.target.closest('[data-run]')
    if (
      !el ||
      pin ||
      !hover ||
      e.pointerType === 'touch' ||
      el.contains(e.relatedTarget) ||
      (e.relatedTarget == null && !e.target.isConnected)
    )
      return
    hover = null
    render()
  }
  svg.addEventListener('focusin', (e) => {
    if (!pin && e.target.dataset.run && e.target.matches(':focus-visible')) {
      hover = +e.target.dataset.run
      render()
    }
  })
  function unhover() {
    if (!pin && hover) {
      hover = null
      render()
    }
  }
  svg.onpointerleave = unhover
  svg.addEventListener('focusout', unhover)
  $('time-mode').onclick = (e) => {
    const button = e.target.closest('[data-time]')
    if (button) setClock(button.dataset.time === 'clock')
  }
  $('fold').onclick = () => $('filter').classList.toggle('fold')
  $('count').onclick = () => {
    const prev = board
    clear()
    board = !prev
    render()
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (b?.hasAttribute('data-clear')) {
      clear()
      render()
    } else if (e.target.closest('.title')) {
      expanded = !expanded
      render()
    } else if (b?.dataset.run) select(+b.dataset.run, true)
    else if (b?.dataset.line) {
      const l = b.dataset.line
      const show = !state.shown.includes(l)
      if (show === state.running.has(l)) overrides.delete(l)
      else overrides.set(l, show)
      render()
    } else if (b?.hasAttribute('data-all')) {
      state.lines.forEach((line) => overrides.set(line, true))
      render()
    } else if (b?.hasAttribute('data-auto')) {
      overrides.clear()
      render()
    } else if (b?.hasAttribute('data-close')) b.closest('dialog').close()
    else if (e.target.nodeName === 'DIALOG') e.target.close()
    else if (b?.dataset.sec) changeInterval(+b.dataset.sec)
  })
  document.onkeydown = (e) => {
    if (e.key === 'Escape' && !document.querySelector('dialog[open]')) {
      clear()
      render()
    }
  }
  $('settings').onclick = () => $('config').showModal()
  $('help').onclick = () => $('guide').showModal()
  $('enable').onclick = () => $('setup').showModal()
  $('reload').onclick = () => location.reload()
  $('epsilon').oninput = () => {
    epsilon = +$('epsilon').value
    $('value').textContent = '±' + epsilon + ' s'
    clear()
    sheet = null // Rebuild from the current snapshot using the new tolerance.
    render()
  }
  $('reset').onclick = () => {
    changeInterval(15)
    $('epsilon').value = 120
    $('epsilon').oninput()
    setClock(false)
  }
}
function changeInterval(s) {
  setIntervalSeconds(s)
  document.querySelectorAll('[data-sec]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.sec === s))
}

async function start() {
  const owner = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i)?.[1]
  if (owner) {
    const project = location.pathname.split('/')[1]
    const repo = !project || project === 'index.html' ? location.hostname : project
    $('github').href = `https://github.com/${owner}/${repo}`
    $('github').hidden = false
  }
  for (const el of document.querySelectorAll('[data-icon]'))
    el.innerHTML = icon(el.dataset.icon, el.closest('.legend,.example') ? 17 : 20)
  let preferClock = false
  try {
    preferClock = localStorage.getItem(key) === 'clock'
  } catch {
    /* Stay on Countdown. */
  }
  setClock(preferClock, false)
  net = network(await fetch('./assets/path-routes.geojson').then((r) => r.json()))
  $('filter').classList.toggle('fold', compact())
  render()
  map = camera(net.points, (v) => draw(v, net, state))
  events()
  $('refresh').onclick = $('retry').onclick = watch(render)
}
start().catch((e) => {
  console.error(e)
  $('error').hidden = false
  $('error').textContent = 'Unable to load the map. Reload to retry.'
})

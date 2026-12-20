const now = () => Date.now() / 1000
const maxAge = 210
let frames, base, nextPoll = 0
export const feed = { mode: 'connecting', connected: false, interval: 15, busy: false, snapshot: null }

// Each station's countdown starts at that message's lastUpdated time.
export function normalize({ results }, fetched = now()) {
  const reports = []
  let newest = -Infinity
  for (const { consideredStation: stop, destinations } of results) {
    for (const { messages } of destinations) {
      for (const { target, lineColor, secondsToArrival, lastUpdated, headSign, arrivalTimeMessage } of messages) {
        const updated = Date.parse(lastUpdated) / 1000
        const seconds = Number(secondsToArrival)
        if (!(updated >= fetched - 300 && updated <= fetched + 45 && seconds >= 0 && seconds <= 10800))
          continue
        const color = /via\s+hob/i.test(headSign) ? 'via' : lineColor
        const report = { stop, target, color, updated, time: updated + seconds }
        if (/delay/i.test(arrivalTimeMessage)) report.delayed = true
        reports.push(report)
        newest = Math.max(newest, updated)
      }
    }
  }
  if (fetched - newest > maxAge) throw Error('Stale or empty RidePATH feed')
  return { fetched, newest, reports }
}

// Only the separately installed userscript can make the cross-origin request.
async function live() {
  const text = await new Promise((resolve) => {
    function finish(event) {
      clearTimeout(timeout)
      document.removeEventListener('path:response', finish)
      resolve(event?.detail)
    }
    const timeout = setTimeout(finish, 12000)
    document.addEventListener('path:response', finish)
    document.dispatchEvent(new Event('path:request'))
  })
  if (!text) throw Error('No RidePATH response')
  const result = normalize(JSON.parse(text))
  if (feed.mode !== 'live' || result.newest >= feed.snapshot.newest) feed.snapshot = result
  feed.mode = 'live'
}

async function demo() {
  if (!frames) {
    const response = await fetch('./assets/demo.json', { signal: AbortSignal.timeout(12000) })
    if (!response.ok) throw Error('Demo unavailable')
    const data = await response.json()
    if (!Array.isArray(data) || !data.length) throw Error('Empty demo')
    frames = data
  }
  if (feed.mode !== 'demo') base = now()
  feed.mode = 'demo'
}

export function time() {
  if (feed.mode !== 'demo') return now()
  const start = frames[0].fetched
  // Keep the original interval, then run the last forecast for five minutes.
  const duration = frames.at(-1).fetched - start + 300
  const t = start + (Math.max(0, now() - base) % duration)
  feed.snapshot = frames.findLast((frame) => frame.fetched <= t)
  return t
}

export function setIntervalSeconds(seconds) {
  feed.interval = seconds
  nextPoll = feed.connected ? now() + seconds : Infinity
}

export function watch(render) {
  async function refresh() {
    if (feed.busy || document.hidden) return
    feed.busy = true
    setIntervalSeconds(feed.interval)
    render()
    try {
      if (feed.connected) {
        try {
          return await live()
        } catch (error) {
          console.warn('Could not refresh departures', error.message)
        }
      }
      await demo()
    } catch {
      feed.mode = 'failed'
      feed.snapshot = null
    } finally {
      feed.busy = false
      render()
    }
  }

  function tick() {
    if (document.hidden) return
    if (feed.mode === 'live' && now() - feed.snapshot.newest > maxAge) {
      feed.mode = 'connecting'
      feed.snapshot = null
      nextPoll = 0
    }
    if (now() >= nextPoll && !feed.busy) void refresh()
    else render()
  }

  // Either side can load first. The probe never triggers a network request on its own.
  document.addEventListener('path:ready', () => {
    if (feed.connected) return
    feed.connected = true
    nextPoll = 0
    tick()
  })
  document.dispatchEvent(new Event('path:probe'))
  document.onvisibilitychange = () => {
    if (feed.connected || feed.mode !== 'demo') nextPoll = 0
    tick()
  }
  setInterval(tick, 1000)
  tick()
  return refresh
}

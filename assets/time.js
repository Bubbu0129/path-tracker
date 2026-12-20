import { dwell } from './rail.js'

// Forecasts and the demo use Unix seconds. Never depend on the viewer's time zone.
const eastern = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
})
export const clockTime = (seconds) => eastern.format(seconds * 1000)

export function serves(run, i) {
  if (run.reports[i] || !['09S', '23S'].includes(run.route.stops[i])) return true
  return clockTime(run.times[i]) >= '05:00'
}

export function timer(run, i, now, clock = false, compact = false) {
  const prefix = run.reports[i] ? '' : '~'
  if (clock) return prefix + clockTime(run.times[i])
  const seconds = run.times[i] - now
  if (seconds <= dwell) return prefix + 'Due'
  if (seconds < 60) return prefix + Math.ceil(seconds) + 's'
  return prefix + Math.ceil(seconds / 60) + (compact ? 'm' : ' min')
}

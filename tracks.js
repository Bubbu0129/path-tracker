// Manual refresh: node tracks.js (Overpass) or node tracks.js --osm (direct OSM).
// Normal builds and page loads use the checked-in GeoJSON.
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { names, routes } from './assets/rail.js'

// The WTC–33rd service reuses parts of the green and orange routes.
const ids = {
  'red+': 1468867, 'orange+': 1468832, 'blue+': 7943884, 'green+': 1468847, 'via+': 11100812,
  'red-': 7943864, 'orange-': 7943925, 'blue-': 1468831, 'green-': 7943872, 'via-': 11100811,
}

const data = `[out:json][timeout:25];rel(id:${Object.values(ids)});(._;>;);out;`
const urls = process.argv.includes('--osm')
  ? Object.values(ids).map(id => `https://api.openstreetmap.org/api/0.6/relation/${id}/full.json`)
  : ['https://overpass-api.de/api/interpreter?' + new URLSearchParams({ data })]

const osm = { node: new Map(), way: new Map(), relation: new Map() }
for (const url of urls) {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'PATHTrainTracker/1.0 (manual route refresh)' },
    signal: AbortSignal.timeout(35000),
  })
  if (!response.ok) throw Error(new URL(url).host + ' returned ' + response.status)
  const { elements, remark } = await response.json()
  if (remark) throw Error(remark)
  for (const element of elements) osm[element.type].set(element.id, element)
}

const features = Object.entries(ids).map(([key, id]) => {
  const { stops } = routes.find(r => r.key === key)
  const { members } = osm.relation.get(id)
  const stations = members.filter(m => m.role === 'stop').map(m => m.ref)
  assert.equal(stations.length, stops.length, key + ' stop count')
  const path = [stations[0]]
  // Keep member order, including the repeated track when reversing at Hoboken.
  for (const { type, ref, role } of members) {
    if (type !== 'way' || role === 'platform') continue
    const { nodes } = osm.way.get(ref)
    const part = nodes[0] === path.at(-1) ? nodes : nodes.toReversed()
    assert.equal(part[0], path.at(-1), key + ' disconnected way ' + ref)
    path.push(...part.slice(1))
  }
  let last = -1
  const stop_indices = stations.map((node, i) => {
    const name = names[stops[i]]
    assert.ok(osm.node.get(node).tags.name.startsWith(name), key + ' expected ' + name)
    last = path.indexOf(node, last + 1)
    assert.ok(last >= 0, key + ' missing or out of order ' + name)
    return last
  })
  assert.equal(last, path.length - 1, key + ' end of track')
  const coordinates = path.map(n => {
    const { lon, lat } = osm.node.get(n)
    assert.ok(Number.isFinite(lon) && Number.isFinite(lat), 'Bad coordinates for node ' + n)
    return [lon, lat]
  })
  return { type: 'Feature', id, properties: { key, stop_indices }, geometry: { type: 'LineString', coordinates } }
})

const tracks = {
  type: 'FeatureCollection',
  attribution: '© OpenStreetMap contributors',
  license: 'https://opendatacommons.org/licenses/odbl/1-0/',
  features,
}
writeFileSync('assets/path-routes.geojson', JSON.stringify(tracks) + '\n')

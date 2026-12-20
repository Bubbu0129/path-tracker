// ==UserScript==
// @name         PATH Train Tracker — Live departures
// @namespace    http://127.0.0.1:4173/
// @version      1.0.0
// @description  Read public RidePATH departures for this tracker while its tab is visible.
// @match        http://127.0.0.1:4173/*
// @run-at       document-start
// @noframes
// @grant        GM.xmlHttpRequest
// @connect      www.panynj.gov
// ==/UserScript==

(() => {
  'use strict'

  // The page can request a refresh. Only this script chooses the URL and headers.
  async function read() {
    const request = GM.xmlHttpRequest({
      method: 'GET',
      url: 'https://www.panynj.gov/bin/portauthority/ridepath.json',
      headers: { Accept: 'application/json' },
      anonymous: true,
      redirect: 'error',
      nocache: true,
    })
    const timeout = setTimeout(() => request.abort(), 9000)
    try {
      const { status, responseText } = await request
      return status === 200 ? responseText : ''
    } finally {
      clearTimeout(timeout)
    }
  }

  // Coalesce rapid clicks. String details cross Firefox's userscript boundary.
  let pending, last = -Infinity
  document.addEventListener('path:request', async () => {
    if (document.hidden) return
    if (performance.now() - last >= 5000) {
      last = performance.now()
      pending = read().catch(() => '')
    }
    const detail = await pending
    document.dispatchEvent(new CustomEvent('path:response', { detail }))
  })
  const ready = () => document.dispatchEvent(new Event('path:ready'))
  document.addEventListener('path:probe', ready)
  ready()
})()

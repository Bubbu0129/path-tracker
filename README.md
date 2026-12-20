# PATH Train Tracker

An interactive map of the 13 PATH stations in New York and New Jersey. Hover over a train or tap it to see its remaining route. Select a station for departures. Switch between countdowns and New York clock time.

**Demo** uses two archived [PathWidgetXplat samples](https://github.com/steviek/PathWidgetXplat/blob/8996b82e2aa2b32e18ef593f058141736688006d/composeApp/src/commonTest/kotlin/com/sixbynine/transit/path/api/impl/BackfillCalculationTest.kt#L1289-L2516) from January 22, 2024. **Go live** offers an optional Tampermonkey script that reads public [RidePATH departures](https://www.panynj.gov/bin/portauthority/ridepath.json) every 15 seconds while the tab is visible. If the feed becomes unavailable, the map returns to Demo.

## How it works

The tracker matches departure forecasts at successive stations using typical travel times. It estimates train positions along the track geometry. A solid time indicates a station report. A tilde marks an inferred time. Train positions and tunnel assignments are estimates.

## Local use

Use [Git](https://git-scm.com/downloads) to clone the repository, then serve its root with any static HTTP server. The local userscript targets `http://127.0.0.1:4173/`. On GitHub Pages the script is scoped to the published site automatically. The tracker runs in the browser with no package installation or application server.

## Sources

[PATH schedules](https://www.panynj.gov/path/en/schedules-maps.html) · [Travel times](https://github.com/steviek/PathWidgetXplat/blob/8996b82e2aa2b32e18ef593f058141736688006d/api/src/commonMain/kotlin/com/sixbynine/transit/path/api/impl/TrainBackfillHelper.kt) · [Census waterways](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Hydro/MapServer)

Track geometry © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the [Open Database License](https://opendatacommons.org/licenses/odbl/1-0/).

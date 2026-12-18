/* B2F map: MapLibre GL vector map on CARTO's Positron basemap, with OpenStreetMap
   building footprints styled like CARTO's "World buildings" example (teal fill, orange outline)
   and a tilted view. Used by the location navigator and the admin. */
(function () {
  const TEAL = "rgb(18,147,154)", ORANGE = "rgb(241,92,23)";
  const STYLE = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";
  let cfgPromise = null;
  const config = () => (cfgPromise ||= fetch("/api/config").then((r) => r.json()).catch(() => ({})));

  // Restyle the basemap's own building layer to match the example.
  function dressBuildings(map) {
    const style = map.getStyle(); if (!style) return;
    const firstLabel = style.layers.find((l) => l.type === "symbol")?.id;
    if (map.getLayer("building-top")) map.removeLayer("building-top");
    if (map.getLayer("building")) {
      map.setLayerZoomRange("building", 12, 24);
      map.setPaintProperty("building", "fill-color", TEAL);
      map.setPaintProperty("building", "fill-opacity", ["interpolate", ["linear"], ["zoom"], 12, 0.55, 15, 0.9]);
    }
    const src = map.getLayer("building") ? map.getLayer("building").source : Object.keys(style.sources)[0];
    if (!map.getLayer("b2f-building-outline") && src) {
      map.addLayer({
        id: "b2f-building-outline", type: "line", source: src, "source-layer": "buildings", minzoom: 12,
        paint: { "line-color": ORANGE, "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.3, 15, 1, 18, 2] },
      }, firstLabel);
    }
  }

  async function create(container, opts = {}) {
    const cfg = await config();
    const map = new maplibregl.Map({
      container,
      style: STYLE + (cfg.mapKey ? "?key=" + encodeURIComponent(cfg.mapKey) : ""),
      center: opts.center || [-76.486, 44.2312],
      zoom: opts.zoom ?? 11,
      pitch: opts.pitch ?? 30,
      bearing: opts.bearing ?? 0,
      maxPitch: 70,
      attributionControl: { compact: true },
      cooperativeGestures: !!opts.cooperative,
    });
    if (opts.controls !== false) map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-left");
    map.on("style.load", () => dressBuildings(map));
    return map;
  }

  /** Waits until the map's style is ready for sources and layers. */
  const ready = (map) => new Promise((res) => (map.isStyleLoaded() ? res() : map.once("load", res)));

  window.B2FMap = { create, ready, TEAL, ORANGE, PIN: "#E8A33D", INK: "#0B0B0C" };
})();

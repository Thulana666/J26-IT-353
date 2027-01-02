"use client";

import { useEffect, useRef } from "react";
import "leaflet/dist/leaflet.css";

// The trip's whole GPS route on an OpenStreetMap map (Leaflet, no API key):
// the travelled path, the start and the latest (or final) position. The
// route comes from the trip report (flagged GPS jumps already left out).
// Opening the page loads map tiles from openstreetmap.org in the viewer's
// browser.
//
//   route:    [{ at, latitude, longitude }] oldest first, at least 2 points
//   finished: the trip is delivered (the last point is the final position)
export function RouteMap({ route, finished = false, height = 280 }) {
  const element = useRef(null);
  // One key per route, so an unchanged route is not redrawn on every refresh.
  const key = route.length ? `${route.length}:${route[0].at}:${route.at(-1).at}` : "";

  useEffect(() => {
    if (!element.current || route.length < 2) return undefined;
    let map = null;
    let cancelled = false;
    import("leaflet").then(({ default: L }) => {
      if (cancelled || !element.current) return;
      map = L.map(element.current, { scrollWheelZoom: false });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
      const points = route.map((p) => [p.latitude, p.longitude]);
      const path = L.polyline(points, { color: "var(--chart-2)", weight: 4, opacity: 0.85 }).addTo(map);
      const time = (at) => new Date(at).toLocaleString();
      L.circleMarker(points[0], { radius: 6, color: "#ffffff", weight: 2, fillColor: "var(--success)", fillOpacity: 1 })
        .bindTooltip(`Start · ${time(route[0].at)}`)
        .addTo(map);
      L.circleMarker(points.at(-1), { radius: 7, color: "#ffffff", weight: 2, fillColor: "var(--chart-3)", fillOpacity: 1 })
        .bindTooltip(`${finished ? "Final position" : "Latest position"} · ${time(route.at(-1).at)}`)
        .addTo(map);
      map.fitBounds(path.getBounds(), { padding: [24, 24] });
    });
    return () => {
      cancelled = true;
      map?.remove();
    };
    // `key` stands for `route` (a new array on every server render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, finished]);

  return (
    <div className="flex flex-col gap-1.5">
      <div ref={element} style={{ height }} className="z-0 w-full overflow-hidden rounded-lg border" role="img" aria-label="GPS route of the trip" />
      <p className="text-xs text-muted-foreground">
        <span className="font-medium text-success">●</span> start · <span className="font-medium text-chart-3">●</span>{" "}
        {finished ? "final" : "latest"} position · {route.length} GPS fix(es) shown
      </p>
    </div>
  );
}

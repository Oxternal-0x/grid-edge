import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  illinoisStation,
  historicalMiso,
} from "../../../packages/geo/src/index";
export default function MapView({ score }: { score: number | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!ref.current) return;
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: ref.current,
        style: {
          version: 8,
          sources: {
            osm: {
              type: "raster",
              tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
              tileSize: 256,
              attribution: "© OpenStreetMap contributors",
            },
          },
          layers: [
            {
              id: "base",
              type: "raster",
              source: "osm",
              paint: {
                "raster-saturation": -0.85,
                "raster-brightness-max": 0.55,
              },
            },
          ],
        },
        center: [-90, 40],
        zoom: 4,
      });
      map.addControl(new maplibregl.NavigationControl());
      map.on("load", () => {
        historicalMiso.install(map);
        illinoisStation.install(map);
        map.setPaintProperty(
          "miso-historical-fill",
          "fill-color",
          score === null ? "#8b9eaa" : score >= 60 ? "#e0ac76" : "#78d8bb",
        );
        map.on("click", "miso-historical-fill", () => {
          window.location.href = "/regions/miso";
        });
        const popup = new maplibregl.Popup({ closeButton: false });
        map.on("mouseenter", "miso-historical-fill", (e) => {
          map.getCanvas().style.cursor = "pointer";
          popup
            .setLngLat(e.lngLat)
            .setText(
              `Historical MISO footprint (2020). Regional Grid Stress: ${score === null ? "unavailable" : score.toFixed(1)} / 100, provisional. Current boundaries and local impacts unconfirmed.`,
            )
            .addTo(map);
        });
        map.on("mouseleave", "miso-historical-fill", () => {
          map.getCanvas().style.cursor = "";
          popup.remove();
        });
        map.on("click", "illinois-weather", () => {
          window.location.href = "/regions/miso";
        });
        map.on("mouseenter", "illinois-weather", () => {
          map.getCanvas().style.cursor = "pointer";
          new maplibregl.Popup()
            .setLngLat([-89.6779, 39.8441])
            .setText("Springfield weather sample. Click to inspect MISO.")
            .addTo(map);
        });
      });
      map.on("error", () =>
        setError(
          "Some map tiles could not load. Network access is required for the basemap.",
        ),
      );
    } catch {
      setError("Map requires WebGL support.");
    }
    return () => map?.remove();
  }, [score]);
  return (
    <>
      <div
        ref={ref}
        className="map"
        aria-label="Interactive Illinois and Midwest map"
      />
      {error && <p role="status">{error}</p>}
      <p className="muted">
        <span className="badge STALE">HISTORICAL GEOMETRY</span> MISO boundary:
        source 2020-06-24, validation 2021-05-28. Current footprint unverified.
        Regional score colors provide context only; no location-specific impact
        is inferred. State borders: OpenStreetMap. Springfield marker: NWS
        weather sample.
      </p>
    </>
  );
}

import type { Map } from "maplibre-gl";
export interface MapLayer {
  id: string;
  install(map: Map): void;
}
// A station marker is verified geography. No fabricated ISO territory polygon.
export const illinoisStation: MapLayer = {
  id: "illinois-weather",
  install(map) {
    map.addSource("stations", {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: {
              name: "Springfield / KSPI · Illinois weather sample",
            },
            geometry: { type: "Point", coordinates: [-89.6779, 39.8441] },
          },
        ],
      },
    });
    map.addLayer({
      id: "illinois-weather",
      type: "circle",
      source: "stations",
      paint: {
        "circle-radius": 8,
        "circle-color": "#78d8bb",
        "circle-stroke-color": "#fff",
        "circle-stroke-width": 2,
      },
    });
  },
};

export const historicalMiso: MapLayer = {
  id: "miso-historical",
  install(map) {
    map.addSource("miso-historical", {
      type: "geojson",
      data: "/geo/miso-historical.geojson",
      attribution:
        "ISO geography: ORNL / LANL / INL / NGA HSIP; PNNL publication; source 2020, validation 2021",
    });
    map.addLayer({
      id: "miso-historical-fill",
      type: "fill",
      source: "miso-historical",
      paint: { "fill-color": "#78d8bb", "fill-opacity": 0.13 },
    });
    map.addLayer({
      id: "miso-historical",
      type: "line",
      source: "miso-historical",
      paint: {
        "line-color": "#a2c7bc",
        "line-width": 1.5,
        "line-dasharray": [3, 2],
      },
    });
  },
};

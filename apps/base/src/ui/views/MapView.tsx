/**
 * [INPUT]: Bounded SQLite locations, bundled MapLibre styles and worker, and OpenFreeMap tiles.
 * [OUTPUT]: A map with location markers and a usable list when tiles are unavailable.
 * [POS]: Loads only when a map view is opened.
 * [PROTOCOL]: Update this header when making changes.
 */

import { useEffect, useRef, useState } from "react";
import {
  LngLatBounds,
  Map as MapLibre,
  Marker,
  NavigationControl,
  Popup,
  setWorkerCount,
  setWorkerUrl,
} from "maplibre-gl";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import mapStyles from "maplibre-gl/dist/maplibre-gl.css?inline";
import { MapPin, Pencil } from "lucide-react";
import { Button } from "../../components/controls/button";
import { locationValue, type BaseLocation, type BaseRow } from "../../core/model/base-values";
import { useResource } from "../../data/live";
import { mapRows } from "../../data/queries";
import { fieldText, ReadError, RecordFields, type ViewProps } from "./common";
import { useBaseText } from "../i18n/translate";

const mapStyle = "https://tiles.openfreemap.org/styles/positron";
let workerPrepared = false;

function prepareWorker() {
  if (workerPrepared) return;
  const asset = new URL(workerUrl, window.location.href);
  const script = new Blob([`importScripts(${JSON.stringify(asset.href)})`], {
    type: "text/javascript",
  });
  setWorkerCount(1);
  // The opaque frame needs a classic Blob worker to load the signed script.
  setWorkerUrl(URL.createObjectURL(script) + "#map.cjs");
  workerPrepared = true;
}

type Point = { row: BaseRow; location: BaseLocation; label: string };

function MapCanvas({ points, title }: { points: Point[]; title: string }) {
  const t = useBaseText();
  const viewport = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const fitted = useRef(false);
  useEffect(() => {
    const node = viewport.current;
    if (!node) return;
    let instance: MapLibre;
    try {
      prepareWorker();
      instance = new MapLibre({
        container: node,
        style: mapStyle,
        center: [0, 0],
        zoom: 2,
        attributionControl: { compact: false },
        validateStyle: false,
      });
    } catch {
      let active = true;
      queueMicrotask(() => {
        if (active) setUnavailable(true);
      });
      return () => {
        active = false;
      };
    }
    map.current = instance;
    instance.addControl(new NavigationControl({ showCompass: false }), "top-right");
    instance.on("error", () => setUnavailable(true));
    instance.on("sourcedata", (event) => {
      if (event.sourceDataType === "content" && event.isSourceLoaded) setUnavailable(false);
    });
    return () => {
      map.current = null;
      instance.remove();
    };
  }, []);

  useEffect(() => {
    const instance = map.current;
    if (!instance || !points.length) return;
    const bounds = new LngLatBounds();
    const markers = points.map(({ location, label }) => {
      const { lng, lat } = location;
      bounds.extend([lng, lat]);
      const marker = new Marker({ color: "#7054b3" })
        .setLngLat([lng, lat])
        .setPopup(new Popup({ closeButton: false, offset: 18 }).setText(label));
      marker.getElement().setAttribute("aria-label", label);
      return marker.addTo(instance);
    });
    if (!fitted.current) {
      instance.fitBounds(bounds, { padding: 40, maxZoom: 13, duration: 0 });
      fitted.current = true;
    }
    return () => {
      for (const marker of markers) marker.remove();
    };
  }, [points]);

  return (
    <>
      {unavailable ? (
        <p className="feedback map-network" role="status">
          {t("tilesUnavailable")}
        </p>
      ) : null}
      <div ref={viewport} className="base-map" role="region" aria-label={title} />
    </>
  );
}

export default function MapView({
  table,
  view,
  revision,
  writable,
  edit,
  mobile = false,
}: ViewProps<"map"> & { mobile?: boolean }) {
  const t = useBaseText();
  const { config } = view;
  const data = useResource(JSON.stringify([table.name, view.id, config]), revision, () =>
    mapRows(table, config),
  );
  const points = data?.data?.rows.flatMap((row): Point[] => {
    const location = locationValue(row.values[config.location]);
    if (!location) return [];
    return [
      {
        row,
        location,
        label: fieldText(table, row, config.title) || location.label || t("unnamed"),
      },
    ];
  });
  return (
    <div className="map-view" data-mobile={mobile ? "" : undefined}>
      <style>{mapStyles}</style>
      {data?.error ? <ReadError error={data.error} /> : null}
      {data?.data?.more ? (
        <p className="feedback" role="status">
          {t("mapLimit")}
        </p>
      ) : null}
      {points?.length ? (
        <>
          <MapCanvas points={points} title={view.name} />
          <ul className="map-list">
            {points.map(({ row, label, location }) => (
              <li key={row.id} className="location-card">
                <MapPin size={16} aria-hidden />
                <div>
                  <h3>{label}</h3>
                  <p>
                    {location.lat}, {location.lng}
                  </p>
                  <RecordFields table={table} row={row} fields={config.fields} />
                </div>
                {writable ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    type="button"
                    aria-label={t("editRow")}
                    onClick={() => edit(row)}
                  >
                    <Pencil size={14} />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : points ? (
        <p className="empty">{t("noCoordinates")}</p>
      ) : null}
    </div>
  );
}

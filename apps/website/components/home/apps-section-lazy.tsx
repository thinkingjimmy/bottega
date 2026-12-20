"use client";

/**
 * [INPUT]: Dynamically loads AppsSection on the client only when the home-apps feature flag is enabled.
 * [OUTPUT]: Exports LazyAppsSection without pulling hidden section JS or CSS into the initial homepage bundle.
 * [POS]: Client lazy boundary keeping the hidden AppsSection reversible without penalizing homepage load cost.
 * [PROTOCOL]: Update this header when making changes.
 */

import dynamic from "next/dynamic";

export const LazyAppsSection = dynamic(
  () => import("./apps-section").then((mod) => mod.AppsSection),
  { ssr: false },
);

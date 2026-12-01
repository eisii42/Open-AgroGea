import { useAppStore } from "@geolibre/core";
import type { MapController } from "@geolibre/map";
import type { GeoLibreAppAPI } from "@geolibre/plugins";
import type { IControl } from "maplibre-gl";
import type { RefObject } from "react";

/** Contenitore a griglia di controlli (la `ControlGrid` di maplibre-gl-components). */
interface ControlHost extends IControl {
  getControls(): IControl[];
  removeControl(control: IControl): void;
}

function isControlHost(control: IControl): control is ControlHost {
  const host = control as Partial<ControlHost>;
  return (
    typeof host.getControls === "function" &&
    typeof host.removeControl === "function"
  );
}

/** Il controllo "Spin globe": l'unico con start/stop della rotazione. */
function isSpinGlobeControl(control: IControl): boolean {
  const c = control as { startSpin?: unknown; stopSpin?: unknown };
  return typeof c.startSpin === "function" && typeof c.stopSpin === "function";
}

/**
 * Il controllo "Gaussian Splat" (maplibre-gl-splat): l'unico con `loadSplat`.
 *
 * Da maplibre-gl-components 0.32 non porta più in bundle la propria scena 3D:
 * importa `@dvt3d/maplibre-three-plugin`, che in field è lo stub di
 * `src/stubs/maplibre-three-plugin.ts`. Il suo `onAdd` crea subito una
 * `MapScene`, quindi lo stub lancia e l'INTERA griglia dei components non
 * viene montata (e con lei l'host del Measure).
 */
function isGaussianSplatControl(control: IControl): boolean {
  const c = control as { loadSplat?: unknown; getSplatIds?: unknown };
  return (
    typeof c.loadSplat === "function" && typeof c.getSplatIds === "function"
  );
}

/**
 * Il controllo "Layer Swipe" (maplibre-gl-swipe): l'unico con i due lati.
 *
 * Da maplibre-gl-swipe 0.14 il suo `onAdd` aggancia il cursore di confronto al
 * contenitore della MAPPA (non alla griglia) e lo lascia visibile anche da
 * inattivo, oltre a creare una seconda mappa di confronto: con la griglia
 * nascosta via CSS resterebbe una barra verticale orfana in mezzo alla mappa.
 */
function isSwipeControl(control: IControl): boolean {
  const c = control as { setLeftLayers?: unknown; setRightLayers?: unknown };
  return (
    typeof c.setLeftLayers === "function" &&
    typeof c.setRightLayers === "function"
  );
}

/** Controlli della griglia dei components che la mappa di campo non monta. */
const FIELD_EXCLUDED_CONTROLS: ReadonlyArray<(control: IControl) => boolean> = [
  isSpinGlobeControl,
  isGaussianSplatControl,
  isSwipeControl,
];

/**
 * Toglie dalla griglia dei components, PRIMA che venga montata, i controlli che
 * in field non servono e che al mount hanno effetti collaterali sulla mappa.
 *
 * Lo "Spin globe" avvia la rotazione del globo a OGNI doppio click sulla mappa
 * (scelta upstream: `_startSpinAfterDoubleClick`). La rotazione è un `jumpTo`
 * a ogni frame che sposta la longitudine verso ovest: interrompe lo zoom del
 * doppio click e trascina la vista fuori dall'azienda, senza fermarsi finché
 * non si tocca di nuovo la mappa. Nella mappa di campo (Mercatore fisso, niente
 * globo) non serve a nulla, quindi non lo si monta affatto: così non registra
 * nemmeno il listener `dblclick`. Per "Gaussian Splat" e "Layer Swipe" vedi i
 * rispettivi predicati.
 */
function withoutFieldExcludedControls(control: IControl): IControl {
  if (!isControlHost(control)) return control;
  for (const child of control.getControls()) {
    if (FIELD_EXCLUDED_CONTROLS.some((isExcluded) => isExcluded(child))) {
      control.removeControl(child);
    }
  }
  return control;
}

/**
 * Costruisce la `GeoLibreAppAPI` di field: la stessa interfaccia usata dal
 * desktop GeoLibre, così i plugin nativi (layer-control, components/measure,
 * geo-editor) girano invariati. I metodi delegano al `MapController` current
 * via ref, quindi l'istanza dell'API resta stabile per tutta la vita della
 * mappa (nessun re-render distruttivo al cambio dei pannelli).
 *
 * Condivisa tra `useFieldPlugins` (attivazione plugin) e i controlli mappa
 * (terrain/measure), che la ricostruiscono sullo stesso ref senza stato proprio.
 */
export function createFieldAppApi(
  mapControllerRef: RefObject<MapController | null>,
): GeoLibreAppAPI {
  const store = useAppStore.getState();
  return {
    setBasemap: (url) => store.setBasemapStyleUrl(url),
    addGeoJsonLayer: (name, data, sourcePath) => {
      store.addGeoJsonLayer(name, data, sourcePath);
    },
    getActiveBasemap: () => useAppStore.getState().basemapStyleUrl,
    onBasemapChange: (callback) =>
      useAppStore.subscribe((state, prev) => {
        if (state.basemapStyleUrl !== prev.basemapStyleUrl) {
          callback(state.basemapStyleUrl);
        }
      }),
    fitBounds: (bounds) => mapControllerRef.current?.fitBounds(bounds),
    getMap: () => mapControllerRef.current?.getMap() ?? null,
    addMapControl: (control, position) =>
      mapControllerRef.current?.addControl(
        withoutFieldExcludedControls(control),
        position,
      ) ?? false,
    removeMapControl: (control) =>
      mapControllerRef.current?.removeControl(control),
    setBuiltInMapControlVisible: (control, visible) =>
      mapControllerRef.current?.setBuiltInControlVisible(control, visible) ??
      false,
    getBuiltInMapControlPosition: (control) =>
      mapControllerRef.current?.getBuiltInControlPosition(control) ??
      "top-right",
    setBuiltInMapControlPosition: (control, position) =>
      mapControllerRef.current?.setBuiltInControlPosition(control, position) ??
      false,
  };
}

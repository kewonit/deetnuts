"use client";
import type { FeatureCollection, GeoJsonObject } from "geojson";
import type {
  LatLng,
  LatLngBounds,
  LeafletKeyboardEvent,
  Map as LeafletMap,
  Marker,
} from "leaflet";
import { avatarUrl } from "./study-client";
import type { StudySession } from "./use-study-sessions";

// Markers closer than this on screen merge into one avatar stack.
const CLUSTER_RADIUS = 38;
const PIN_SIZE = 40;

// States and territories that already have a place label, or whose name
// would not fit at their size.
const UNLABELLED_STATES = new Set([
  "Andaman & Nicobar",
  "Lakshadweep",
  "Delhi",
  "Chandigarh",
]);
const SMALL_STATE_KM2 = 3000;
const LARGE_STATE_KM2 = 30000;
// Names moved off their capital's label, still inside the state.
const STATE_LABEL_AT: Record<string, [number, number]> = {
  "Uttar Pradesh": [79.6, 27.6],
  Assam: [93.5, 26.45],
  Bihar: [86.3, 26.15],
  Kerala: [76.95, 9.3],
};

// Study hubs and state capitals, labelled once the map is zoomed past the
// country view.
const PLACES: [string, number, number][] = [
  ["Delhi", 28.6139, 77.209],
  ["Mumbai", 19.076, 72.8777],
  ["Kolkata", 22.5726, 88.3639],
  ["Chennai", 13.0827, 80.2707],
  ["Bengaluru", 12.9716, 77.5946],
  ["Hyderabad", 17.385, 78.4867],
  ["Ahmedabad", 23.0225, 72.5714],
  ["Pune", 18.5204, 73.8567],
  ["Jaipur", 26.9124, 75.7873],
  ["Kota", 25.2138, 75.8648],
  ["Lucknow", 26.8467, 80.9462],
  ["Patna", 25.5941, 85.1376],
  ["Bhopal", 23.2599, 77.4126],
  ["Chandigarh", 30.7333, 76.7794],
  ["Bhubaneswar", 20.2961, 85.8245],
  ["Guwahati", 26.1445, 91.7362],
  ["Kochi", 9.9312, 76.2673],
];

export interface MapView {
  zoom: number;
  minZoom: number;
  maxZoom: number;
}

export interface StudyMapCallbacks {
  onView(view: MapView): void;
}

export interface StudyMapEngine {
  setSessions(sessions: StudySession[], ownId: string | null): void;
  setPadding(
    topLeft: [number, number],
    bottomRight: [number, number],
    refit: boolean,
  ): void;
  setWheelZoom(enabled: boolean): void;
  focus(id: string, options?: { popup?: boolean }): void;
  zoomIn(): void;
  zoomOut(): void;
  showIndia(): void;
  showWorld(): void;
  destroy(): void;
}

export function studyMinutes(startedAt: string, now: number) {
  const minutes = Math.floor((now - Date.parse(startedAt)) / 60_000);
  return Number.isFinite(minutes) ? Math.max(0, minutes) : null;
}

export function formatStudyTime(minutes: number) {
  return minutes >= 60
    ? `${Math.floor(minutes / 60)} h ${minutes % 60} min`
    : `${minutes} min`;
}

export function describeSession(session: StudySession, own = false) {
  const parts = [
    session.exam_name ?? "Study session",
    session.subject,
    session.city,
  ].filter(Boolean);
  return own ? `You, ${parts.join(", ")}` : parts.join(", ");
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function avatar(seed: string, className: string, size: number) {
  const picture = element("img", className);
  picture.src = avatarUrl(seed);
  picture.alt = "";
  picture.width = size;
  picture.height = size;
  picture.decoding = "async";
  picture.referrerPolicy = "no-referrer";
  return picture;
}

// Built with DOM APIs and textContent only: session fields come from other
// visitors and must never be parsed as HTML.
function sessionCard(session: StudySession, own: boolean) {
  const card = element("div", "tk-popup");
  card.append(avatar(session.avatar_seed, "tk-popup-avatar", 40));
  const text = element("div", "tk-popup-text");
  text.append(element("strong", "", session.exam_name ?? "Study session"));
  const where = [session.subject, session.city, session.state].filter(Boolean);
  if (where.length) text.append(element("p", "", where.join(" · ")));
  const minutes = studyMinutes(session.started_at, Date.now());
  if (minutes !== null)
    text.append(
      element(
        "p",
        "tk-popup-time",
        `${own ? "You've been studying" : "Studying"} for ${formatStudyTime(minutes)}`,
      ),
    );
  card.append(text);
  return card;
}

function clusterCard(sessions: StudySession[]) {
  const list = element("ul", "tk-popup-list");
  for (const session of sessions) {
    const row = element("li", "");
    row.append(sessionCard(session, false));
    list.append(row);
  }
  return list;
}

async function loadGeoJson(path: string): Promise<GeoJsonObject> {
  const response = await fetch(path, { cache: "force-cache" });
  if (!response.ok) throw new Error("Could not load the map");
  return response.json();
}

interface Placed {
  session: StudySession;
  marker: Marker;
  own: boolean;
}

interface Cluster {
  marker: Marker;
  ids: string[];
}

export async function createStudyMapEngine(
  canvas: HTMLElement,
  callbacks: StudyMapCallbacks,
  signal: AbortSignal,
): Promise<StudyMapEngine> {
  const [L, outline, world, states] = await Promise.all([
    import("leaflet"),
    loadGeoJson("/exam-countdown/maps/india-outline.geojson"),
    loadGeoJson("/exam-countdown/maps/world-india-view.geojson"),
    loadGeoJson("/exam-countdown/maps/india-states.geojson"),
  ]);
  // A cancelled mount must not claim the container before the next one does.
  signal.throwIfAborted();
  const reducedMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const map: LeafletMap = L.map(canvas, {
    zoomControl: false,
    scrollWheelZoom: false,
    trackResize: false,
    zoomSnap: 0.25,
    maxZoom: 8,
    worldCopyJump: false,
    maxBounds: [
      [-60, -180],
      [85, 180],
    ],
    maxBoundsViscosity: 1,
    zoomAnimation: !reducedMotion,
    markerZoomAnimation: !reducedMotion,
    inertia: !reducedMotion,
  });
  // Neighbouring countries come from Natural Earth's India point of view, so
  // the world layer agrees with India's official boundary drawn on top.
  L.geoJSON(world, {
    interactive: false,
    style: { className: "tk-world-country", weight: 0.6 },
    attribution:
      'Countries: <a href="https://www.naturalearthdata.com/">Natural Earth</a>',
  }).addTo(map);
  const geography = L.geoJSON(outline, {
    interactive: false,
    style: { className: "tk-india-outline", weight: 1.25 },
    attribution:
      'India: <a href="https://github.com/datameet/maps/tree/master/Country">DataMeet</a> (CC0)',
  }).addTo(map);
  // State borders are only the lines two states share, so the coast and the
  // national boundary stay those of the country layer above.
  L.geoJSON(states, {
    interactive: false,
    filter: (feature) => feature.geometry.type === "MultiLineString",
    style: { className: "tk-state-border", weight: 0.75 },
    attribution:
      'States: <a href="https://github.com/datameet/maps/tree/master/States">DataMeet</a> (<a href="https://creativecommons.org/licenses/by/2.5/in/">CC BY 2.5 IN</a>)',
  }).addTo(map);
  // Place names sit in their own pane beneath every avatar.
  map.createPane("tk-places").style.zIndex = "450";
  for (const feature of (states as FeatureCollection).features) {
    if (feature.geometry.type !== "Point") continue;
    const name = String(feature.properties?.name ?? "");
    const area = Number(feature.properties?.area ?? 0);
    if (!name || area < SMALL_STATE_KM2 || UNLABELLED_STATES.has(name))
      continue;
    const [longitude, latitude] =
      STATE_LABEL_AT[name] ?? feature.geometry.coordinates;
    L.marker([latitude, longitude], {
      interactive: false,
      keyboard: false,
      pane: "tk-places",
      icon: L.divIcon({
        html: element("span", "", name),
        className:
          area >= LARGE_STATE_KM2
            ? "tk-map-state"
            : "tk-map-state tk-map-state-small",
        iconSize: [0, 0],
      }),
    }).addTo(map);
  }
  for (const [label, latitude, longitude] of [
    ["Lakshadweep", 10.4, 72.1],
    ["Andaman & Nicobar", 10, 94.5],
  ] as const)
    L.marker([latitude, longitude], {
      interactive: false,
      keyboard: false,
      pane: "tk-places",
      icon: L.divIcon({
        html: label,
        className: "tk-map-place-label",
        iconSize: [120, 20],
        iconAnchor: [60, 10],
      }),
    }).addTo(map);
  for (const [label, latitude, longitude] of PLACES)
    L.marker([latitude, longitude], {
      interactive: false,
      keyboard: false,
      pane: "tk-places",
      icon: L.divIcon({
        html: element("span", "", label),
        className: "tk-map-city",
        iconSize: [0, 0],
      }),
    }).addTo(map);
  const layer = L.layerGroup().addTo(map);

  const india: LatLngBounds = geography.getBounds();
  const worldBounds = L.latLngBounds([-55, -165], [75, 180]);
  // Shared by every popup, so panel padding changes reach open popups too.
  const panTopLeft: [number, number] = [24, 24];
  const panBottomRight: [number, number] = [24, 24];
  const popupOptions = {
    className: "tk-popup-shell",
    maxWidth: 280,
    minWidth: 200,
    autoPanPaddingTopLeft: panTopLeft,
    autoPanPaddingBottomRight: panBottomRight,
  };
  const placed = new Map<string, Placed>();
  let clusters = new Map<string, Cluster>();
  let clusterOf = new Map<string, string>();
  let ownId: string | null = null;
  let showingWorld = false;
  let indiaZoom = 0;
  let destroyed = false;

  const fitOptions = (animate: boolean) => ({
    paddingTopLeft: L.point(panTopLeft),
    paddingBottomRight: L.point(panBottomRight),
    animate,
  });

  function fitIndia(animate = false) {
    showingWorld = false;
    map.invalidateSize({ pan: false });
    // Zooming out reaches the whole world; India frames the opening view.
    map.setMinZoom(0);
    map.setMinZoom(map.getBoundsZoom(worldBounds));
    indiaZoom = map.getBoundsZoom(
      india,
      false,
      L.point(panTopLeft).add(panBottomRight),
    );
    map.fitBounds(india, fitOptions(animate));
  }

  function fitWorld(animate = !reducedMotion) {
    showingWorld = true;
    map.invalidateSize({ pan: false });
    map.fitBounds(worldBounds, fitOptions(animate));
  }

  function view() {
    const zoom = map.getZoom();
    // Island labels collide far out; city labels only help once zoomed in.
    canvas.classList.toggle("tk-map-far", zoom < indiaZoom - 1.5);
    canvas.classList.toggle("tk-map-near", zoom >= indiaZoom + 0.75);
    // Large states are named at the country view when the map is big enough
    // to fit them; small ones once zoomed in.
    canvas.classList.toggle(
      "tk-map-states",
      zoom >= Math.max(indiaZoom, 4.5) - 0.01,
    );
    canvas.classList.toggle(
      "tk-map-states-all",
      zoom >= Math.max(indiaZoom + 1.25, 5.25),
    );
    declutter();
    callbacks.onView({
      zoom,
      minZoom: map.getMinZoom(),
      maxZoom: map.getMaxZoom(),
    });
  }

  // City labels win; a state name that would touch a city label or an
  // earlier state name is hidden at this zoom. Larger states come first.
  function declutter() {
    const near = canvas.classList.contains("tk-map-near");
    const states = canvas.classList.contains("tk-map-states");
    const all = canvas.classList.contains("tk-map-states-all");
    const taken: DOMRect[] = near
      ? [...canvas.querySelectorAll(".tk-map-city span")].map((node) =>
          node.getBoundingClientRect(),
        )
      : [];
    // Line boxes are taller than the letters; compare the letters.
    const overlaps = (a: DOMRect) =>
      taken.some(
        (b) =>
          a.left < b.right &&
          b.left < a.right &&
          a.top + 3 < b.bottom - 3 &&
          b.top + 3 < a.bottom - 3,
      );
    const labels = [...canvas.querySelectorAll(".tk-map-state")].sort(
      (a, b) =>
        Number(a.classList.contains("tk-map-state-small")) -
        Number(b.classList.contains("tk-map-state-small")),
    );
    for (const label of labels) {
      const shown = label.classList.contains("tk-map-state-small")
        ? all
        : states;
      const span = label.firstElementChild;
      if (!shown || !span) continue;
      const box = span.getBoundingClientRect();
      const clash = overlaps(box);
      label.classList.toggle("tk-label-hidden", clash);
      if (!clash) taken.push(box);
    }
  }

  function pin(entry: Placed) {
    return entry.marker.getElement()?.firstElementChild ?? null;
  }

  function createMarker(session: StudySession, own: boolean): Placed {
    const node = element("div", own ? "tk-pin tk-pin-you" : "tk-pin");
    node.append(
      avatar(
        session.avatar_seed,
        session.is_demonstration ? "tk-avatar tk-avatar-demo" : "tk-avatar",
        PIN_SIZE,
      ),
    );
    if (own) node.append(element("span", "tk-pin-label", "You"));
    const entry: Placed = {
      session,
      own,
      marker: L.marker([session.latitude, session.longitude], {
        zIndexOffset: own ? 3000 : session.is_demonstration ? 0 : 1000,
        riseOnHover: true,
        icon: L.divIcon({
          html: node,
          className: "tk-pin-icon",
          iconSize: [PIN_SIZE, PIN_SIZE],
          iconAnchor: [PIN_SIZE / 2, PIN_SIZE / 2],
          popupAnchor: [0, -PIN_SIZE / 2],
        }),
      }),
    };
    // Leaflet builds function content each time the popup opens, so the
    // study time is current.
    entry.marker.bindPopup(
      () => sessionCard(entry.session, entry.own),
      popupOptions,
    );
    entry.marker.on("add", () => {
      entry.marker
        .getElement()
        ?.setAttribute("aria-label", describeSession(entry.session, entry.own));
    });
    // The student whose card is open stays raised.
    entry.marker.on("popupopen", () =>
      pin(entry)?.classList.add("tk-pin-active"),
    );
    entry.marker.on("popupclose", () =>
      pin(entry)?.classList.remove("tk-pin-active"),
    );
    return entry;
  }

  function hide(entry: Placed) {
    if (!layer.hasLayer(entry.marker)) return;
    if (entry.marker.isPopupOpen()) entry.marker.closePopup();
    layer.removeLayer(entry.marker);
  }

  function members(ids: string[]) {
    return ids.flatMap((id) => {
      const entry = placed.get(id);
      return entry ? [entry.session] : [];
    });
  }

  function openClusterPopup(ids: string[], at: LatLng) {
    L.popup({ ...popupOptions, maxWidth: 300 })
      .setLatLng(at)
      .setContent(() => clusterCard(members(ids)))
      .openOn(map);
  }

  // Zoom at which a marker stands apart from every other marker.
  function separationZoom(id: string, zoom: number) {
    const entry = placed.get(id);
    if (!entry) return zoom;
    const point = map.project(entry.marker.getLatLng(), zoom);
    let nearest = Infinity;
    for (const other of placed.values()) {
      if (other.session.id === id || other.own) continue;
      nearest = Math.min(
        nearest,
        point.distanceTo(map.project(other.marker.getLatLng(), zoom)),
      );
    }
    if (nearest >= CLUSTER_RADIUS) return zoom;
    if (nearest < 0.01) return Infinity;
    return zoom + Math.log2(CLUSTER_RADIUS / nearest) + 0.05;
  }

  function createCluster(ids: string[], at: LatLng): Cluster {
    const sessions = members(ids);
    const node = element("div", "tk-cluster");
    const stack = element("span", "tk-cluster-stack");
    for (const session of sessions.slice(0, 3))
      stack.append(avatar(session.avatar_seed, "tk-stack-avatar", 32));
    node.append(stack);
    if (ids.length > 3)
      node.append(element("span", "tk-cluster-more", `+${ids.length - 3}`));
    const marker = L.marker(at, {
      zIndexOffset: 2000,
      riseOnHover: true,
      icon: L.divIcon({
        html: node,
        className: "tk-cluster-icon",
        iconSize: [0, 0],
      }),
    });
    const cluster: Cluster = { marker, ids };
    marker.on("add", () => {
      marker
        .getElement()
        ?.setAttribute(
          "aria-label",
          `Group: ${sessions.map((session) => describeSession(session)).join("; ")}`,
        );
    });
    const expand = () => {
      const max = map.getMaxZoom();
      const zoom = map.getZoom();
      const bounds = L.latLngBounds(
        ids.flatMap((id) => {
          const entry = placed.get(id);
          return entry ? [entry.marker.getLatLng()] : [];
        }),
      );
      const fits = map.getBoundsZoom(
        bounds,
        false,
        L.point(panTopLeft).add(panBottomRight),
      );
      const apart = Math.max(...ids.map((id) => separationZoom(id, zoom)));
      // Students within the approximate-location radius never separate, so
      // list them instead of zooming to street level.
      if (zoom >= max - 0.01 || (fits >= max && apart > max)) {
        openClusterPopup(ids, marker.getLatLng());
        return;
      }
      map.fitBounds(bounds, {
        ...fitOptions(!reducedMotion),
        maxZoom: Math.min(max, Math.max(zoom + 1, Math.ceil(apart * 4) / 4)),
      });
    };
    marker.on("click", expand);
    // Leaflet sends keys to markers as key events, not clicks; a group is a
    // button, so Enter and Space both expand it.
    marker.on("keydown", (event) => {
      const key = (event as LeafletKeyboardEvent).originalEvent.key;
      if (key !== "Enter" && key !== " ") return;
      (event as LeafletKeyboardEvent).originalEvent.preventDefault();
      expand();
    });
    return cluster;
  }

  // Greedy screen-space clustering: each unassigned marker gathers the
  // unassigned markers within the radius. Real sessions seed first.
  function recluster() {
    const zoom = map.getZoom();
    const candidates = [...placed.values()]
      .filter((entry) => !entry.own)
      .sort(
        (a, b) =>
          Number(Boolean(a.session.is_demonstration)) -
            Number(Boolean(b.session.is_demonstration)) ||
          Date.parse(a.session.started_at) - Date.parse(b.session.started_at),
      );
    const points = candidates.map((entry) =>
      map.project(entry.marker.getLatLng(), zoom),
    );
    const used = new Set<number>();
    const next = new Map<string, Cluster>();
    const nextOf = new Map<string, string>();
    candidates.forEach((entry, index) => {
      if (used.has(index)) return;
      used.add(index);
      const group = [entry];
      for (let other = index + 1; other < candidates.length; other++) {
        if (used.has(other)) continue;
        if (points[index].distanceTo(points[other]) <= CLUSTER_RADIUS) {
          used.add(other);
          group.push(candidates[other]);
        }
      }
      if (group.length === 1) {
        if (!layer.hasLayer(entry.marker)) entry.marker.addTo(layer);
        return;
      }
      group.forEach(hide);
      const ids = group.map((item) => item.session.id);
      const key = [...ids].sort().join("|");
      const centre = L.latLng(
        group.reduce((sum, item) => sum + item.session.latitude, 0) /
          group.length,
        group.reduce((sum, item) => sum + item.session.longitude, 0) /
          group.length,
      );
      const cluster = clusters.get(key) ?? createCluster(ids, centre);
      cluster.marker.setLatLng(centre);
      if (!layer.hasLayer(cluster.marker)) cluster.marker.addTo(layer);
      next.set(key, cluster);
      ids.forEach((id) => nextOf.set(id, key));
    });
    for (const [key, cluster] of clusters)
      if (!next.has(key)) layer.removeLayer(cluster.marker);
    clusters = next;
    clusterOf = nextOf;
    for (const entry of placed.values())
      if (entry.own && !layer.hasLayer(entry.marker)) entry.marker.addTo(layer);
  }

  // The visible area excludes the floating panel and dock, so centre there.
  function centreFor(at: LatLng, zoom: number) {
    const offset = L.point(
      (panBottomRight[0] - panTopLeft[0]) / 2,
      (panBottomRight[1] - panTopLeft[1]) / 2,
    );
    return map.unproject(map.project(at, zoom).add(offset), zoom);
  }

  map.on("zoomend", () => {
    recluster();
    view();
  });
  fitIndia();
  view();
  const resize = new ResizeObserver(() =>
    showingWorld ? fitWorld(false) : fitIndia(),
  );
  resize.observe(canvas);

  return {
    setSessions(sessions, own) {
      ownId = own;
      const present = new Set(sessions.map((session) => session.id));
      for (const [id, entry] of placed) {
        if (present.has(id)) continue;
        placed.delete(id);
        if (!layer.hasLayer(entry.marker)) continue;
        pin(entry)?.classList.add("tk-pin-leaving");
        setTimeout(() => {
          if (!destroyed) layer.removeLayer(entry.marker);
        }, 300);
      }
      for (const session of sessions) {
        const own = session.id === ownId;
        const existing = placed.get(session.id);
        if (
          existing &&
          existing.own === own &&
          existing.session.avatar_seed === session.avatar_seed
        ) {
          if (
            existing.session.latitude !== session.latitude ||
            existing.session.longitude !== session.longitude
          )
            existing.marker.setLatLng([session.latitude, session.longitude]);
          existing.session = session;
          existing.marker
            .getElement()
            ?.setAttribute("aria-label", describeSession(session, own));
          continue;
        }
        if (existing) hide(existing);
        placed.set(session.id, createMarker(session, own));
      }
      recluster();
    },
    setPadding(topLeft, bottomRight, refit) {
      panTopLeft.splice(0, 2, ...topLeft);
      panBottomRight.splice(0, 2, ...bottomRight);
      if (!refit) return;
      if (showingWorld) fitWorld(false);
      else fitIndia();
    },
    setWheelZoom(enabled) {
      if (enabled) map.scrollWheelZoom.enable();
      else map.scrollWheelZoom.disable();
    },
    focus(id, { popup = true } = {}) {
      const entry = placed.get(id);
      if (!entry) return;
      const at = entry.marker.getLatLng();
      const current = map.getZoom();
      const wanted = Math.max(current, indiaZoom + 1.5);
      const apart = entry.own ? wanted : separationZoom(id, wanted);
      const zoom = Math.min(
        map.getMaxZoom(),
        Math.ceil(Math.max(wanted, apart) * 4) / 4,
      );
      let opened = false;
      const open = () => {
        if (opened || !popup || destroyed) return;
        opened = true;
        const key = clusterOf.get(id);
        if (key) {
          const cluster = clusters.get(key);
          if (cluster)
            openClusterPopup(cluster.ids, cluster.marker.getLatLng());
        } else entry.marker.openPopup();
      };
      if (reducedMotion) {
        map.setView(centreFor(at, zoom), zoom, { animate: false });
        open();
        return;
      }
      map.once("moveend", open);
      setTimeout(open, 1600);
      map.flyTo(centreFor(at, zoom), zoom, { duration: 0.9 });
    },
    zoomIn() {
      map.zoomIn(1);
    },
    zoomOut() {
      map.zoomOut(1);
    },
    showIndia() {
      map.closePopup();
      fitIndia(!reducedMotion);
    },
    showWorld() {
      map.closePopup();
      fitWorld();
    },
    destroy() {
      destroyed = true;
      resize.disconnect();
      map.remove();
      placed.clear();
      clusters.clear();
      clusterOf.clear();
    },
  };
}

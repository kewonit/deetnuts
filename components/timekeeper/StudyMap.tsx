"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Globe2,
  LocateFixed,
  Maximize,
  Minimize,
  Minus,
  Plus,
} from "lucide-react";
import { displaySessions, getExam, sessionEnds } from "@/lib/timekeeper/exams";
import {
  avatarSeed,
  ensureStudyIdentity,
  getStudyClient,
  studyLocation,
} from "@/lib/timekeeper/study-client";
import { generateDeterministicSessions } from "@/lib/timekeeper/demo-sessions";
import {
  createStudyMapEngine,
  type MapView,
  type StudyMapEngine,
} from "@/lib/timekeeper/study-map-engine";
import {
  useStudyHeartbeat,
  useStudySessions,
  type StudySession,
} from "@/lib/timekeeper/use-study-sessions";
import StudyMapDock, {
  studyClock,
  type OwnSession,
  type StudyPhase,
} from "./StudyMapDock";
import StudyMapList from "./StudyMapList";
import { useNow } from "./useNow";
import "leaflet/dist/leaflet.css";

const SESSION_KEY = "timekeeper-study-session";
const PREFERENCES_KEY = "timekeeper-study-preferences";
// The page's list floats over the map once the stage is this wide.
const OVERLAY_WIDTH = 900;

function readJson(key: string): unknown {
  try {
    const stored = localStorage.getItem(key);
    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* Storage can be disabled; the session still works in this tab. */
  }
}

function savedSession(): OwnSession | null {
  const value = readJson(SESSION_KEY);
  if (!value || typeof value !== "object") return null;
  const saved = value as Partial<OwnSession>;
  const text = (item: unknown) => (typeof item === "string" ? item : null);
  if (typeof saved.id !== "string" || typeof saved.startedAt !== "number")
    return null;
  return {
    id: saved.id,
    startedAt: saved.startedAt,
    seed: text(saved.seed) ?? avatarSeed(),
    city: text(saved.city),
    examSlug: text(saved.examSlug),
    examName: text(saved.examName),
    subject: text(saved.subject),
  };
}

// Own session first, then whoever joined most recently.
function ordered(sessions: StudySession[], ownId: string | null) {
  return [...sessions].sort(
    (a, b) =>
      Number(b.id === ownId) - Number(a.id === ownId) ||
      Date.parse(b.started_at) - Date.parse(a.started_at),
  );
}

export default function StudyMap({ examSlug }: { examSlug?: string }) {
  const embedded = Boolean(examSlug);
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const engine = useRef<StudyMapEngine | null>(null);
  const pendingFocus = useRef<string | null>(null);
  const restored = useRef(false);
  const starts = useRef<number[]>([]);
  const [engineReady, setEngineReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const [layout, setLayout] = useState<"overlay" | "stacked">("stacked");
  const [fullscreen, setFullscreen] = useState(false);
  const [view, setView] = useState<MapView | null>(null);
  const [filter, setFilter] = useState("");
  const [hovered, setHovered] = useState<string[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [selection, setSelection] = useState(examSlug ?? "");
  const [sessionName, setSessionName] = useState("");
  const [subject, setSubject] = useState("");
  const [phase, setPhase] = useState<StudyPhase>("idle");
  const [own, setOwn] = useState<OwnSession | null>(null);
  const [message, setMessage] = useState("");
  const now = useNow();
  const { sessions, status, loaded, refresh } = useStudySessions();

  const exam = getExam(selection);
  const displayed = exam ? displaySessions(exam.sessions, now) : [];
  const session =
    displayed.find((item) => item.session === sessionName) ??
    displayed.find((item) => sessionEnds(item) > now) ??
    displayed[0];
  const ownId = own?.id ?? null;

  const demoSlot = Math.floor(now / 30_000);
  const demonstrations = useMemo(
    () =>
      demoSlot
        ? generateDeterministicSessions(demoSlot * 30_000, examSlug)
        : [],
    [demoSlot, examSlug],
  );
  const everyone = useMemo(
    () => ordered([...sessions, ...demonstrations], ownId),
    [sessions, demonstrations, ownId],
  );
  const active = useMemo(
    () => new Set(selected ? [...hovered, selected] : hovered),
    [hovered, selected],
  );

  // Remembered choices are a convenience for the next visit.
  useEffect(() => {
    if (embedded) return;
    const saved = readJson(PREFERENCES_KEY) as {
      exam?: unknown;
      subject?: unknown;
    } | null;
    const remembered = typeof saved?.exam === "string" && getExam(saved.exam);
    if (!remembered) return;
    setSelection(remembered.slug);
    if (
      typeof saved?.subject === "string" &&
      remembered.subjects.includes(saved.subject)
    )
      setSubject(saved.subject);
  }, [embedded]);

  useEffect(() => {
    const controller = new AbortController();
    let created: StudyMapEngine | null = null;
    if (!canvas.current) return;
    createStudyMapEngine(
      canvas.current,
      { onHover: setHovered, onSelect: setSelected, onView: setView },
      controller.signal,
    )
      .then((instance) => {
        created = instance;
        engine.current = instance;
        setEngineReady(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMapFailed(true);
      });
    return () => {
      controller.abort();
      created?.destroy();
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    if (!engineReady) return;
    engine.current?.setSessions(everyone, ownId);
    const target = pendingFocus.current;
    if (target && everyone.some((item) => item.id === target)) {
      pendingFocus.current = null;
      engine.current?.focus(target, { popup: false });
    }
  }, [engineReady, everyone, ownId]);

  useEffect(() => {
    if (engineReady) engine.current?.setFilter(filter);
  }, [engineReady, filter]);

  useEffect(() => {
    if (engineReady) engine.current?.setHighlight([...active]);
  }, [engineReady, active]);

  // The list floats over the map only on the full page with room for it.
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const measure = () =>
      setLayout(
        !embedded && node.clientWidth >= OVERLAY_WIDTH ? "overlay" : "stacked",
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [embedded]);

  // Keep India centred in the part of the map that panels leave visible.
  useEffect(() => {
    if (!engineReady) return;
    const update = (refit: boolean) => {
      const list = panel.current;
      const controls = dock.current;
      if (layout === "overlay" && list && controls)
        engine.current?.setPadding(
          [list.offsetLeft + list.offsetWidth + 16, 24],
          [72, controls.offsetHeight + 32],
          refit,
        );
      else engine.current?.setPadding([20, 20], [64, 20], refit);
    };
    update(true);
    const observer = new ResizeObserver(() => update(false));
    if (panel.current) observer.observe(panel.current);
    if (dock.current) observer.observe(dock.current);
    return () => observer.disconnect();
  }, [engineReady, layout]);

  useEffect(() => {
    const change = () => {
      const active = document.fullscreenElement === stage.current;
      setFullscreen(active);
      engine.current?.setWheelZoom(active);
    };
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);

  // A reload keeps the session the server still shows.
  useEffect(() => {
    if (!loaded || restored.current) return;
    restored.current = true;
    const saved = savedSession();
    if (!saved) return;
    if (sessions.some((item) => item.id === saved.id)) {
      setOwn(saved);
      setPhase("studying");
    } else writeJson(SESSION_KEY, null);
  }, [loaded, sessions]);

  // The tab title carries the timer while studying.
  const titled = useRef<{ original: string; shown: string } | null>(null);
  useEffect(() => {
    if (phase !== "studying" || !own || !now) return;
    titled.current ??= { original: document.title, shown: "" };
    titled.current.shown = `${studyClock(own.startedAt, now)} · Studying`;
    document.title = titled.current.shown;
  }, [phase, own, now]);
  useEffect(
    () => () => {
      const title = titled.current;
      if (title && document.title === title.shown)
        document.title = title.original;
    },
    [],
  );
  useEffect(() => {
    if (phase !== "idle" || !titled.current) return;
    if (document.title === titled.current.shown)
      document.title = titled.current.original;
    titled.current = null;
  }, [phase]);

  const heartbeatFailed = useCallback(
    () => setMessage("Connection interrupted; retrying your study session."),
    [],
  );
  useStudyHeartbeat(phase === "studying", heartbeatFailed);

  function choose(slug: string) {
    setSelection(slug);
    setSubject("");
    setSessionName("");
    if (!embedded) writeJson(PREFERENCES_KEY, { exam: slug, subject: "" });
  }

  function chooseSubject(value: string) {
    setSubject(value);
    if (!embedded)
      writeJson(PREFERENCES_KEY, { exam: selection, subject: value });
  }

  async function start() {
    setMessage("");
    starts.current = starts.current.filter(
      (time) => time > Date.now() - 60_000,
    );
    if (starts.current.length >= 5) {
      setMessage("Please wait a minute before starting another session.");
      return;
    }
    starts.current.push(Date.now());
    setPhase("starting");
    try {
      const client = await getStudyClient();
      await ensureStudyIdentity(client);
      const location = await studyLocation();
      const seed = avatarSeed();
      const result = await client.rpc("upsert_study_session", {
        p_exam_slug: exam?.slug ?? null,
        p_exam_name: exam?.name ?? null,
        p_subject: subject || null,
        p_session_name: session?.session ?? null,
        p_latitude: location.latitude,
        p_longitude: location.longitude,
        p_city: location.city,
        p_state: location.state,
        p_avatar_seed: seed,
      });
      if (result.error || !result.data)
        throw new Error("Could not start the study session. Please try again.");
      const data: unknown = result.data;
      const id =
        typeof data === "string"
          ? data
          : data && typeof data === "object" && "id" in data
            ? String(data.id)
            : null;
      const mine: OwnSession = {
        id,
        startedAt: Date.now(),
        seed,
        city: location.city || null,
        examSlug: exam?.slug ?? null,
        examName: exam?.name ?? null,
        subject: subject || null,
      };
      if (id) writeJson(SESSION_KEY, mine);
      pendingFocus.current = id;
      setOwn(mine);
      setPhase("studying");
      await refresh().catch(() => undefined);
    } catch (error) {
      setPhase("idle");
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not start the study session. Please try again.",
      );
    }
  }

  async function end() {
    setMessage("");
    setPhase("ending");
    try {
      const client = await getStudyClient();
      const result = await client.rpc("end_study_session");
      if (result.error)
        throw new Error("Could not end the session. Please try again.");
      writeJson(SESSION_KEY, null);
      setOwn(null);
      setPhase("idle");
      await refresh().catch(() => undefined);
    } catch (error) {
      setPhase("studying");
      setMessage(
        error instanceof Error
          ? error.message
          : "Could not end the session. Please try again.",
      );
    }
  }

  function focusSession(id: string) {
    engine.current?.focus(id);
    if (layout === "stacked")
      canvas.current?.scrollIntoView({
        block: "nearest",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement === stage.current)
        await document.exitFullscreen();
      else await stage.current?.requestFullscreen();
    } catch {
      setMessage("Fullscreen is not available in this browser.");
    }
  }

  const statusLabel = status === "Unavailable" ? "Offline" : status;
  const statusPill = (
    <button
      type="button"
      className="tk-status"
      data-state={status}
      aria-label={`${statusLabel}, refresh study map`}
      onClick={() =>
        void refresh().catch(() => setMessage("Could not refresh the map."))
      }
    >
      <span className="tk-status-dot" aria-hidden="true" />
      {statusLabel}
    </button>
  );

  return (
    <div>
      <div
        ref={stage}
        className={`tk-map${embedded ? " tk-map-embedded" : ""}`}
        data-status={status}
        data-layout={layout}
      >
        <div className="tk-map-viewport">
          <div
            ref={canvas}
            className="tk-map-canvas"
            role="region"
            aria-label="Live study map"
          />
          {mapFailed && (
            <p className="tk-map-failed">The map could not load.</p>
          )}
          {(embedded || layout === "stacked") && (
            <div className="tk-map-status">{statusPill}</div>
          )}
          <div className="tk-map-controls" role="group" aria-label="Map">
            <button
              type="button"
              aria-label="Zoom in"
              title="Zoom in"
              disabled={!view || view.zoom >= view.maxZoom}
              onClick={() => engine.current?.zoomIn()}
            >
              <Plus size={16} />
            </button>
            <button
              type="button"
              aria-label="Zoom out"
              title="Zoom out"
              disabled={!view || view.zoom <= view.minZoom}
              onClick={() => engine.current?.zoomOut()}
            >
              <Minus size={16} />
            </button>
            <span className="tk-map-controls-gap" aria-hidden="true" />
            <button
              type="button"
              aria-label="Show India"
              title="Show India"
              onClick={() => engine.current?.showIndia()}
            >
              <LocateFixed size={16} />
            </button>
            <button
              type="button"
              aria-label="Show the whole world"
              title="Show the whole world"
              onClick={() => engine.current?.showWorld()}
            >
              <Globe2 size={16} />
            </button>
            <button
              type="button"
              aria-label="Fullscreen study map"
              title="Fullscreen"
              aria-pressed={fullscreen}
              onClick={() => void toggleFullscreen()}
            >
              {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
            </button>
          </div>
        </div>
        {!embedded && (
          <div ref={panel} className="tk-map-panel">
            <StudyMapList
              sessions={everyone}
              ownId={ownId}
              filter={filter}
              onFilter={setFilter}
              active={active}
              onHover={setHovered}
              onFocus={focusSession}
              now={now}
              status={layout === "overlay" ? statusPill : null}
            />
          </div>
        )}
        <StudyMapDock
          ref={dock}
          embedded={embedded}
          exam={exam}
          selection={selection}
          onSelection={choose}
          sessions={displayed}
          session={session}
          onSessionName={setSessionName}
          subject={subject}
          onSubject={chooseSubject}
          phase={phase}
          own={own}
          available={status !== "Unavailable"}
          message={message}
          now={now}
          onStart={() => void start()}
          onEnd={() => void end()}
        />
      </div>
      <div className="tk-map-foot">
        <p>Only your approximate city is shown.</p>
        <details className="tk-map-about">
          <summary>About this map</summary>
          <p>
            Alongside students studying right now, the map shows illustrative
            study sessions so it is never empty. See the{" "}
            <a href="/compliance/terms-and-conditions#public-features">terms</a>
            .
          </p>
        </details>
      </div>
    </div>
  );
}

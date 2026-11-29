"use client";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { ensureStudyIdentity, getStudyClient } from "./study-client";

const studySessionSchema = z.object({
  id: z.string(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  city: z.string().nullable(),
  state: z.string().nullable(),
  avatar_seed: z.string().max(100),
  exam_slug: z.string().nullable(),
  exam_name: z.string().nullable(),
  subject: z.string().nullable(),
  started_at: z.string(),
  is_demonstration: z.boolean().optional(),
});
export type StudySession = z.infer<typeof studySessionSchema>;
export type StudyStatus =
  "Connecting…" | "Live" | "Reconnecting…" | "Unavailable";

// Live sessions from TimeKeeper's Supabase project: one fetch on connect, then
// realtime changes, with a 30-second poll as a safety net.
export function useStudySessions() {
  const [sessions, setSessions] = useState<StudySession[]>([]);
  const [status, setStatus] = useState<StudyStatus>("Connecting…");
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    const client = await getStudyClient();
    const { data, error } = await client.rpc("get_active_study_sessions");
    if (error) throw new Error("Could not refresh study sessions");
    setSessions(
      (Array.isArray(data) ? data : []).flatMap((item) => {
        const parsed = studySessionSchema.safeParse(item);
        return parsed.success ? [parsed.data] : [];
      }),
    );
    setLoaded(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let cleanup: (() => void) | undefined;
    let polling: ReturnType<typeof setInterval> | undefined;
    async function connect() {
      const client = await getStudyClient();
      await ensureStudyIdentity(client);
      if (cancelled) return;
      await refresh();
      if (cancelled) return;
      const channel = client
        .channel(`timekeeper-study-map-${crypto.randomUUID()}`)
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "study_sessions" },
          () => {
            void refresh().catch(() => setStatus("Reconnecting…"));
          },
        )
        .subscribe((connection) => {
          if (!cancelled)
            setStatus(
              connection === "SUBSCRIBED"
                ? "Live"
                : connection === "CHANNEL_ERROR" || connection === "TIMED_OUT"
                  ? "Reconnecting…"
                  : "Connecting…",
            );
        });
      cleanup = () => void client.removeChannel(channel);
      polling = setInterval(() => {
        if (!cancelled && document.visibilityState === "visible")
          void refresh().catch(() => setStatus("Reconnecting…"));
      }, 30_000);
    }
    void connect().catch(() => {
      if (!cancelled) setStatus("Unavailable");
    });
    return () => {
      cancelled = true;
      clearInterval(polling);
      cleanup?.();
    };
  }, [refresh]);

  return { sessions, status, loaded, refresh };
}

// The server expires sessions whose heartbeats stop, so closing the tab ends
// a session on its own.
export function useStudyHeartbeat(active: boolean, onError: () => void) {
  useEffect(() => {
    if (!active) return;
    const heartbeat = setInterval(() => {
      void getStudyClient()
        .then((client) => client.rpc("heartbeat_session"))
        .then(({ error }) => {
          if (error) onError();
        })
        .catch(onError);
    }, 30_000);
    return () => clearInterval(heartbeat);
  }, [active, onError]);
}

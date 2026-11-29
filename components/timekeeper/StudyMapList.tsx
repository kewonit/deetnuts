"use client";
import type { ReactNode } from "react";
import { getExam } from "@/lib/timekeeper/exams";
import { avatarUrl } from "@/lib/timekeeper/study-client";
import { studyMinutes } from "@/lib/timekeeper/study-map-engine";
import type { StudySession } from "@/lib/timekeeper/use-study-sessions";

function shortTime(minutes: number | null) {
  if (minutes === null) return "";
  if (minutes < 1) return "now";
  return minutes >= 60
    ? `${Math.floor(minutes / 60)}h ${minutes % 60}m`
    : `${minutes}m`;
}

export default function StudyMapList({
  sessions,
  ownId,
  filter,
  onFilter,
  active,
  onHover,
  onFocus,
  now,
  status,
}: {
  sessions: StudySession[];
  ownId: string | null;
  filter: string;
  onFilter(slug: string): void;
  active: ReadonlySet<string>;
  onHover(ids: string[]): void;
  onFocus(id: string): void;
  now: number;
  status: ReactNode;
}) {
  const counts = new Map<string, { name: string; count: number }>();
  for (const session of sessions) {
    if (!session.exam_slug || session.id === ownId) continue;
    const entry = counts.get(session.exam_slug) ?? {
      name: session.exam_name ?? session.exam_slug,
      count: 0,
    };
    entry.count++;
    counts.set(session.exam_slug, entry);
  }
  if (filter && !counts.has(filter))
    counts.set(filter, { name: getExam(filter)?.name ?? filter, count: 0 });
  const chips = [...counts.entries()].sort(
    ([, a], [, b]) => b.count - a.count || a.name.localeCompare(b.name),
  );
  const shown = filter
    ? sessions.filter(
        (session) => session.exam_slug === filter || session.id === ownId,
      )
    : sessions;

  return (
    <div className="tk-people">
      <div className="tk-people-head">
        <h2 className="tk-people-title">Studying now</h2>
        {status}
      </div>
      {chips.length > 1 && (
        <div className="tk-chips" role="group" aria-label="Filter by exam">
          <button
            type="button"
            className="tk-chip"
            aria-pressed={!filter}
            onClick={() => onFilter("")}
          >
            All
          </button>
          {chips.map(([slug, { name }]) => (
            <button
              key={slug}
              type="button"
              className="tk-chip"
              aria-pressed={filter === slug}
              onClick={() => onFilter(filter === slug ? "" : slug)}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {shown.length ? (
        <ul className="tk-people-list">
          {shown.map((session) => {
            const own = session.id === ownId;
            const detail = own
              ? [session.exam_name, session.subject]
              : [session.subject, session.city];
            return (
              <li key={session.id}>
                <button
                  type="button"
                  className="tk-person"
                  data-session-id={session.id}
                  data-active={active.has(session.id) || undefined}
                  data-own={own || undefined}
                  onMouseEnter={() => onHover([session.id])}
                  onMouseLeave={() => onHover([])}
                  onFocus={() => onHover([session.id])}
                  onBlur={() => onHover([])}
                  onClick={() => onFocus(session.id)}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- remote SVG avatars, sized by CSS */}
                  <img
                    className="tk-person-avatar"
                    src={avatarUrl(session.avatar_seed)}
                    alt=""
                    width={36}
                    height={36}
                    decoding="async"
                    referrerPolicy="no-referrer"
                  />
                  <span className="tk-person-text">
                    <span className="tk-person-name">
                      {own ? "You" : (session.exam_name ?? "Study session")}
                    </span>
                    <span className="tk-person-detail">
                      {detail.filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="tk-person-time">
                    {shortTime(studyMinutes(session.started_at, now))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="tk-people-empty">
          {filter
            ? `No one studying for ${counts.get(filter)?.name ?? "this exam"} right now.`
            : "No one studying right now."}
        </p>
      )}
    </div>
  );
}

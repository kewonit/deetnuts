"use client";
import { useId, type Ref } from "react";
import {
  categories,
  countdownTarget,
  daysUntil,
  exams,
  type Exam,
  type ExamSession,
} from "@/lib/timekeeper/exams";
import { avatarUrl } from "@/lib/timekeeper/study-client";
import { examDayLabel } from "./Countdown";

export type StudyPhase = "idle" | "starting" | "studying" | "ending";

export interface OwnSession {
  id: string | null;
  startedAt: number;
  seed: string;
  city: string | null;
  examSlug: string | null;
  examName: string | null;
  subject: string | null;
}

const examGroups = categories.map((category) => ({
  category,
  items: exams.filter((exam) => exam.category === category),
}));

function clock(milliseconds: number) {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = String(Math.floor(total / 60) % 60).padStart(2, "0");
  const seconds = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`;
}

export function studyClock(startedAt: number, now: number) {
  return clock(now - startedAt);
}

function daysLeft(session: ExamSession, now: number) {
  const days = daysUntil(countdownTarget(session, now), now);
  if (days <= 0) return examDayLabel(session);
  const label = `${days} ${days === 1 ? "day" : "days"} left`;
  return session.predicted ? `${label}, expected` : label;
}

export default function StudyMapDock({
  ref,
  embedded,
  exam,
  selection,
  onSelection,
  sessions,
  session,
  onSessionName,
  subject,
  onSubject,
  phase,
  own,
  available,
  message,
  now,
  onStart,
  onEnd,
}: {
  ref?: Ref<HTMLDivElement>;
  embedded: boolean;
  exam: Exam | undefined;
  selection: string;
  onSelection(slug: string): void;
  sessions: ExamSession[];
  session: ExamSession | undefined;
  onSessionName(name: string): void;
  subject: string;
  onSubject(subject: string): void;
  phase: StudyPhase;
  own: OwnSession | null;
  available: boolean;
  message: string;
  now: number;
  onStart(): void;
  onEnd(): void;
}) {
  const studying = (phase === "studying" || phase === "ending") && own;
  const id = useId();
  return (
    <div ref={ref} className="tk-dock-wrap">
      {studying ? (
        <div className="tk-dock" data-phase="studying">
          <span className="tk-dock-avatar">
            {/* eslint-disable-next-line @next/next/no-img-element -- remote SVG avatar */}
            <img
              src={avatarUrl(own.seed)}
              alt=""
              width={44}
              height={44}
              referrerPolicy="no-referrer"
            />
          </span>
          <div className="tk-dock-now">
            <p className="tk-dock-title">
              {own.subject ?? own.examName ?? "Studying"}
            </p>
            <p className="tk-dock-meta">
              {[own.subject ? own.examName : null, own.city]
                .filter(Boolean)
                .join(" · ") || "Studying"}
            </p>
          </div>
          <span
            className="tk-dock-timer"
            role="timer"
            aria-label="Time studied"
          >
            {now ? studyClock(own.startedAt, now) : "00:00"}
          </span>
          <button
            type="button"
            className="tk-dock-end"
            aria-label="End study session"
            disabled={phase === "ending"}
            onClick={onEnd}
          >
            End
          </button>
        </div>
      ) : (
        <div className="tk-dock" data-phase={phase}>
          <div className="tk-dock-fields">
            {!embedded && (
              <div className="tk-dock-field">
                <label htmlFor={`${id}-exam`}>Exam</label>
                <select
                  id={`${id}-exam`}
                  value={selection}
                  disabled={phase !== "idle"}
                  onChange={(event) => onSelection(event.target.value)}
                >
                  <option value="">None</option>
                  {examGroups.map(({ category, items }) => (
                    <optgroup key={category} label={category}>
                      {items.map((option) => (
                        <option key={option.slug} value={option.slug}>
                          {option.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>
            )}
            {sessions.length > 1 && (
              <div className="tk-dock-field">
                <label htmlFor={`${id}-session`}>Session</label>
                <select
                  id={`${id}-session`}
                  value={session?.session ?? ""}
                  disabled={phase !== "idle"}
                  onChange={(event) => onSessionName(event.target.value)}
                >
                  {sessions.map((item) => (
                    <option key={item.session} value={item.session}>
                      {item.session}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {exam && (
              <div className="tk-dock-field">
                <label htmlFor={`${id}-subject`}>Subject</label>
                <select
                  id={`${id}-subject`}
                  value={subject}
                  disabled={phase !== "idle"}
                  onChange={(event) => onSubject(event.target.value)}
                >
                  <option value="">All subjects</option>
                  {exam.subjects.map((option) => (
                    <option key={option}>{option}</option>
                  ))}
                </select>
              </div>
            )}
            {!embedded && exam && session && now > 0 && (
              <p className="tk-dock-countdown">
                <span>{exam.name}</span>
                <strong>{daysLeft(session, now)}</strong>
              </p>
            )}
          </div>
          <button
            type="button"
            className="tk-dock-start"
            disabled={phase !== "idle" || !available}
            onClick={onStart}
          >
            {phase === "starting" ? "Finding your city…" : "Start studying"}
          </button>
        </div>
      )}
      {(message || !available) && (
        <p role="status" className="tk-dock-message">
          {message || "Live sessions are unavailable right now."}
        </p>
      )}
    </div>
  );
}

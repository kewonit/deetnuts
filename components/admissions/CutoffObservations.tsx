"use client";

import type { AdmissionsCutoffObservation } from "@/lib/admissions/types";
import {
  MHT_CET_POOL_FAMILIES,
  groupMhtCetPrograms,
  poolFamilyLabel,
  type MhtCetProgramGroup,
} from "@/lib/admissions/mht-cet-seat-pool";
import {
  DEFAULT_MHT_CET_SEAT_VIEW,
  MHT_CET_NO_HOME_UNIVERSITY,
  MHT_CET_SEAT_SPECIALS,
  MHT_CET_SEAT_VIEW_STORAGE_KEY,
  matchFamilySeat,
  matchProgramSeat,
  parseMhtCetSeatView,
  type MhtCetSeatView,
} from "@/lib/admissions/mht-cet-seat-view";
import {
  MHT_CET_SCORE_STORAGE_KEY,
  compareMhtCetScore,
  parseMhtCetScore,
  rankHeat,
  readStoredMhtCetScore,
  type MhtCetScoreMode,
} from "@/lib/admissions/mht-cet-score";
import { MHT_CET_CATEGORY_OPTIONS, MHT_CET_HOME_UNIVERSITIES } from "@/lib/mht-cet/state-cutoffs/candidate-profile";
import CopyCollegeCode from "@/components/admissions/CopyCollegeCode";
import MhtPill from "@/components/admissions/MhtPill";
import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

type SortKey = "cutoff-desc" | "cutoff-asc" | "name-asc" | "name-desc";

// Keys left behind by the removed eligibility form and table switch.
const RETIRED_STORAGE_KEYS = ["deetnuts:admissions-profile:v1:mht-cet", "deetnuts:mht-cet-cutoff-mode:v1"];

// Official CET Cell order. Defence and PWD pools are split by category, so their
// columns follow the reader's category.
const GRID_FAMILIES = MHT_CET_POOL_FAMILIES.map(([family]) => family);

const GENDER_OPTIONS = [
  { value: "general", label: "General" },
  { value: "ladies", label: "Ladies" },
] as const;

const HOME_SCOPES = new Set(["Home university", "Other university"]);
const CATEGORY_IDS = new Set<string>(MHT_CET_CATEGORY_OPTIONS.map((option) => option.value));

function formatRank(value: number | null | undefined): ReactNode {
  if (value === null || value === undefined || !Number.isFinite(value)) return <span className="mht-na">—</span>;
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(value);
}

// Official percentiles carry seven decimals; the first two carry the signal.
function Percentile({ value, short = false }: { value: number | null | undefined; short?: boolean }) {
  if (value === null || value === undefined || !Number.isFinite(value)) return <span className="mht-na">—</span>;
  const [whole, fraction = ""] = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 7 })
    .format(value)
    .split(".");
  if (!fraction) return <>{whole}</>;
  return (
    <>
      {whole}.{fraction.slice(0, 2)}
      {!short && fraction.length > 2 ? <span className="mht-dim">{fraction.slice(2)}</span> : null}
    </>
  );
}

function familyOf(view: MhtCetSeatView): string {
  return view.special === "none" ? view.categoryId : view.special;
}

function viewForFamily(view: MhtCetSeatView, family: string): MhtCetSeatView {
  if (CATEGORY_IDS.has(family)) return { ...view, categoryId: family as MhtCetSeatView["categoryId"], special: "none" };
  return { ...view, special: family as MhtCetSeatView["special"] };
}

function programMatches(group: MhtCetProgramGroup, search: string): boolean {
  if (!search) return true;
  return [group.name, ...group.rows.map((row) => row.programCode)]
    .join(" ")
    .toLocaleLowerCase("en-IN")
    .includes(search);
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName))
  );
}

export default function CutoffObservations({
  observations,
  period,
  footer,
  anchorId,
  collegeHomeUniversityId = null,
}: {
  observations: AdmissionsCutoffObservation[];
  period: string;
  footer?: ReactNode;
  anchorId?: string;
  collegeHomeUniversityId?: string | null;
}) {
  const [query, setQuery] = useState("");
  const [view, setView] = useState<MhtCetSeatView>(DEFAULT_MHT_CET_SEAT_VIEW);
  const [sort, setSort] = useState<SortKey>("cutoff-desc");
  const [scoreMode, setScoreMode] = useState<MhtCetScoreMode>("percentile");
  const [scoreText, setScoreText] = useState("");
  const [onlyCleared, setOnlyCleared] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const scoreRef = useRef<HTMLInputElement>(null);
  const scoreId = useId();
  const groups = useMemo(() => groupMhtCetPrograms(observations), [observations]);
  const score = parseMhtCetScore(scoreMode, scoreText);
  const scoreInvalid = scoreText.trim() !== "" && !score;

  useEffect(() => {
    for (const key of RETIRED_STORAGE_KEYS) window.localStorage.removeItem(key);
    const storedView = parseMhtCetSeatView(window.localStorage.getItem(MHT_CET_SEAT_VIEW_STORAGE_KEY));
    if (storedView) setView(storedView);
    const storedScore = readStoredMhtCetScore(window.localStorage.getItem(MHT_CET_SCORE_STORAGE_KEY));
    if (storedScore) {
      setScoreMode(storedScore.mode);
      setScoreText(storedScore.text);
    }
  }, []);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      if (!searchRef.current) return;
      event.preventDefault();
      searchRef.current.focus();
    };
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  useEffect(() => {
    if (!anchorId) return;
    const focusScore = () => {
      if (window.location.hash === `#${anchorId}`) scoreRef.current?.focus({ preventScroll: true });
    };
    focusScore();
    window.addEventListener("hashchange", focusScore);
    return () => window.removeEventListener("hashchange", focusScore);
  }, [anchorId]);

  function updateView(next: MhtCetSeatView) {
    setView(next);
    window.localStorage.setItem(MHT_CET_SEAT_VIEW_STORAGE_KEY, JSON.stringify(next));
  }

  function updateScore(nextMode: MhtCetScoreMode, nextText: string) {
    setScoreMode(nextMode);
    setScoreText(nextText);
    if (nextText.trim()) {
      window.localStorage.setItem(MHT_CET_SCORE_STORAGE_KEY, JSON.stringify({ mode: nextMode, text: nextText }));
    } else {
      window.localStorage.removeItem(MHT_CET_SCORE_STORAGE_KEY);
      setOnlyCleared(false);
    }
  }

  // Offer only the seats this college publishes. A saved seat it doesn't publish falls
  // back to Open here and stays saved for other colleges.
  const families = useMemo(() => new Set(observations.map((row) => row.poolFamily)), [observations]);
  const seat: MhtCetSeatView = {
    ...view,
    categoryId: families.has(view.categoryId) ? view.categoryId : "open",
    special: families.has(view.special) ? view.special : "none",
  };
  const categoryOptions = MHT_CET_CATEGORY_OPTIONS.filter((option) => families.has(option.value));
  const specialOptions = MHT_CET_SEAT_SPECIALS.filter(
    (option) => option.value === "none" || families.has(option.value),
  );
  const hasLadies = observations.some((row) => row.poolLabel.split(", ").includes("Ladies"));
  const hasHomeSplit = observations.some((row) => row.poolScope !== null && HOME_SCOPES.has(row.poolScope));
  const gridFamilies = GRID_FAMILIES.filter((family) => families.has(family));
  const selectedFamily = familyOf(seat);

  const search = query.trim().toLocaleLowerCase("en-IN");
  const rows = groups.map((group) => {
    const headline = matchProgramSeat(group.rows, seat, collegeHomeUniversityId);
    return { group, headline, verdict: compareMhtCetScore(headline, score), matches: programMatches(group, search) };
  });
  rows.sort((a, b) => {
    if (sort === "name-asc" || sort === "name-desc") {
      const order = a.group.name.localeCompare(b.group.name, "en-IN");
      return sort === "name-asc" ? order : -order;
    }
    const left = a.headline?.percentileValue ?? null;
    const right = b.headline?.percentileValue ?? null;
    if (left === right) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return sort === "cutoff-desc" ? right - left : left - right;
  });

  const compared = rows.filter((row) => row.verdict);
  const clearedCount = compared.filter((row) => row.verdict?.status === "cleared").length;
  // The filter needs a published cutoff in the reader's column to compare against.
  const filterCleared = onlyCleared && compared.length > 0;
  const isVisible = (row: (typeof rows)[number]) =>
    row.matches && (!filterCleared || row.verdict?.status === "cleared");
  const visibleCount = rows.filter(isVisible).length;
  const gridCells = new Map(
    groups.map((group) => [
      group.id,
      gridFamilies.map((family) => matchFamilySeat(group.rows, family, seat, collegeHomeUniversityId)),
    ]),
  );
  const gridRanks = [...gridCells.values()].flat().map((cell) => cell?.rankValue);
  const sortDirection = (key: "cutoff" | "name") =>
    sort.startsWith(key) ? (sort.endsWith("desc") ? "descending" : "ascending") : "none";

  const scoreBox = (
    <div className="mht-score" data-filled={score ? "" : undefined} data-invalid={scoreInvalid ? "" : undefined}>
      <div className="mht-score-field">
        <label className="mht-score-label" htmlFor={scoreId}>
          Your {scoreMode === "rank" ? "rank" : "percentile"}
        </label>
        <input
          id={scoreId}
          ref={scoreRef}
          type="number"
          inputMode={scoreMode === "rank" ? "numeric" : "decimal"}
          min={scoreMode === "rank" ? 1 : 0}
          max={scoreMode === "rank" ? 1_000_000 : 100}
          step={scoreMode === "rank" ? 1 : "any"}
          value={scoreText}
          placeholder={scoreMode === "rank" ? "e.g. 12000" : "e.g. 97.5"}
          aria-invalid={scoreInvalid}
          aria-describedby={scoreInvalid ? `${scoreId}-error` : undefined}
          onChange={(event) => updateScore(scoreMode, event.target.value)}
        />
        {scoreText ? (
          <button
            type="button"
            className="mht-score-clear"
            onClick={() => {
              updateScore(scoreMode, "");
              scoreRef.current?.focus();
            }}
          >
            <span aria-hidden="true">×</span>
            <span className="mht-sr">Clear score</span>
          </button>
        ) : null}
      </div>
      <div className="mht-seg" role="group" aria-label="Compare by">
        {(["percentile", "rank"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={scoreMode === option}
            onClick={() => {
              updateScore(option, scoreMode === option ? scoreText : "");
              scoreRef.current?.focus();
            }}
          >
            {option === "percentile" ? "Percentile" : "Rank"}
          </button>
        ))}
      </div>
    </div>
  );

  const seatPills = (
    <div className="mht-seat-pills">
      {categoryOptions.length > 1 ? (
        <MhtPill
          label="Category"
          value={seat.categoryId}
          options={categoryOptions}
          onChange={(categoryId) => updateView({ ...view, categoryId })}
        />
      ) : null}
      {hasLadies || view.gender === "ladies" ? (
        <MhtPill
          label="Seat"
          value={view.gender}
          options={GENDER_OPTIONS}
          onChange={(gender) => updateView({ ...view, gender })}
        />
      ) : null}
      {hasHomeSplit ? (
        <MhtPill
          label="Home university"
          value={view.homeUniversityId ?? ""}
          options={[
            ...MHT_CET_HOME_UNIVERSITIES.map((option) => ({ value: option.id as string, label: option.label })),
            { value: MHT_CET_NO_HOME_UNIVERSITY, label: "None (Type E candidature)", short: "None" },
          ]}
          emptyLabel="Choose"
          wide
          attention={!view.homeUniversityId}
          onChange={(homeUniversityId) => updateView({ ...view, homeUniversityId: homeUniversityId || null })}
        />
      ) : null}
      {specialOptions.length > 1 ? (
        <MhtPill
          label="Special"
          value={seat.special}
          options={specialOptions}
          onChange={(special) => updateView({ ...view, special })}
        />
      ) : null}
    </div>
  );

  const statusMain =
    score && compared.length > 0 ? (
      <>
        Clears{" "}
        <strong>
          {clearedCount} of {compared.length}
        </strong>{" "}
        {compared.length === 1 ? "program" : "programs"}.
      </>
    ) : null;
  const searchHint = search && visibleCount > 0 ? `${visibleCount} of ${groups.length} match “${query.trim()}”` : null;
  const homeHint =
    hasHomeSplit && !view.homeUniversityId
      ? "Showing home university cutoffs until you choose yours."
      : null;
  const scoreHint = scoreInvalid
    ? scoreMode === "percentile"
      ? "Enter a percentile from 0 to 100."
      : "Enter a whole-number rank, 1 or higher."
    : null;
  const status =
    statusMain || searchHint || homeHint || scoreHint ? (
      <div className="mht-xstatus" aria-live="polite">
        {scoreHint ? (
          <p className="mht-xstatus-error" id={`${scoreId}-error`}>
            {scoreHint}
          </p>
        ) : null}
        {statusMain ? <p className="mht-xstatus-main">{statusMain}</p> : null}
        {searchHint ? <p className="mht-xstatus-hint">{searchHint}</p> : null}
        {homeHint ? <p className="mht-xstatus-hint">{homeHint}</p> : null}
        {score && compared.length > 0 ? (
          <p className="mht-legend" aria-hidden="true">
            <span data-status="cleared">Cleared</span>
            <span data-status="close">Within {score.mode === "percentile" ? "1 point" : "20%"}</span>
            <span data-status="short">Short</span>
          </p>
        ) : null}
      </div>
    ) : null;

  if (observations.length === 0) {
    return (
      <div className="mht-cutoff-explorer" id={anchorId}>
        <p className="mht-empty">No official cutoff rows for {period}. Try another year or round.</p>
        {footer}
      </div>
    );
  }

  return (
    <div className="mht-cutoff-explorer" id={anchorId} data-scored={score ? "" : undefined}>
      <div className="mht-xbar">
        <div className="mht-xbar-row">
          {scoreBox}
          {seatPills}
        </div>
        <div className="mht-xbar-row">
          <label className="mht-search">
            <span className="mht-sr">Find a program</span>
            <svg aria-hidden="true" viewBox="0 0 16 16">
              <circle cx="7" cy="7" r="5.25" />
              <path d="m11 11 3.5 3.5" />
            </svg>
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape" && query) {
                  event.preventDefault();
                  setQuery("");
                }
              }}
              placeholder="Find a program"
              autoComplete="off"
              spellCheck={false}
            />
            <kbd className="mht-kbd" aria-hidden="true">/</kbd>
          </label>
          {score && compared.length > 0 ? (
            <div className="mht-xbar-tools">
              <label className="mht-check">
                <input
                  type="checkbox"
                  checked={onlyCleared}
                  onChange={(event) => setOnlyCleared(event.target.checked)}
                />
                Only what I clear
              </label>
            </div>
          ) : null}
        </div>
      </div>

      {status}

      {visibleCount === 0 ? (
        <div className="mht-empty">
          {/* With only the filter active, the status line above already says "Clears 0 of N". */}
          {search ? <p>No program matches “{query.trim()}”.</p> : null}
          <div className="mht-empty-actions">
            {search ? (
              <button type="button" className="mht-btn mht-btn-sm" onClick={() => setQuery("")}>
                Clear search
              </button>
            ) : null}
            {filterCleared ? (
              <button type="button" className="mht-btn mht-btn-sm" onClick={() => setOnlyCleared(false)}>
                Show every program
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {gridFamilies.length > 2 ? (
        <p className="mht-grid-hint" aria-hidden="true">
          Swipe sideways for every category.
        </p>
      ) : null}
      <div
        className="mht-grid-scroll"
        role="region"
        aria-label={`${period} cutoffs for every category`}
        tabIndex={0}
        hidden={visibleCount === 0}
      >
        <table className="mht-grid" style={{ "--grid-cols": gridFamilies.length } as CSSProperties}>
          <caption className="mht-sr">
            {period} cutoffs by category, {view.gender === "ladies" ? "Ladies" : "General"} seats
          </caption>
          <thead>
            <tr>
              <th scope="col" aria-sort={sortDirection("name")}>
                <button
                  type="button"
                  className="mht-sort"
                  onClick={() => setSort(sort === "name-asc" ? "name-desc" : "name-asc")}
                >
                  Program
                </button>
              </th>
              {gridFamilies.map((family) => {
                const selected = family === selectedFamily;
                return (
                  <th
                    key={family}
                    scope="col"
                    data-selected={selected ? "" : undefined}
                    aria-sort={selected ? sortDirection("cutoff") : "none"}
                  >
                    <button
                      type="button"
                      className="mht-sort"
                      aria-pressed={selected}
                      title={`Sort by ${poolFamilyLabel(family)} cutoff`}
                      onClick={() => {
                        if (!selected) updateView(viewForFamily(view, family));
                        setSort(selected && sort === "cutoff-desc" ? "cutoff-asc" : "cutoff-desc");
                      }}
                    >
                      {poolFamilyLabel(family)}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.group.id} hidden={!isVisible(row)}>
                <th scope="row" id={row.group.anchor}>
                  {row.group.name}
                  {row.group.codes.map((code) => (
                    <span key={code} className="mht-grid-code">
                      {code}
                      <CopyCollegeCode code={code} idleLabel={`Copy choice code ${code}`} />
                    </span>
                  ))}
                </th>
                {gridFamilies.map((family, index) => {
                  const cell = gridCells.get(row.group.id)?.[index] ?? null;
                  const verdict = compareMhtCetScore(cell, score);
                  const heat = rankHeat(cell?.rankValue, gridRanks);
                  return (
                    <td
                      key={family}
                      data-selected={family === selectedFamily ? "" : undefined}
                      data-status={verdict?.status}
                      style={heat === null ? undefined : ({ "--heat": heat } as CSSProperties)}
                      title={
                        cell
                          ? `${cell.poolLabel}${cell.poolScope ? `, ${cell.poolScope}` : ""} (${cell.category}${cell.showChoiceCode ? `, ${cell.programCode}` : ""})`
                          : `${poolFamilyLabel(family)} not published`
                      }
                    >
                      {cell ? (
                        <>
                          <span className="mht-grid-pct">
                            <Percentile value={cell.percentileValue} short />
                          </span>
                          <span className="mht-grid-rank">{formatRank(cell.rankValue)}</span>
                        </>
                      ) : (
                        <span className="mht-na">—</span>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {footer}
    </div>
  );
}

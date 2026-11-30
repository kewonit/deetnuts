import { MHT_CET_CATEGORY_OPTIONS, MHT_CET_HOME_UNIVERSITIES } from "@/lib/mht-cet/state-cutoffs/candidate-profile";

export const MHT_CET_SEAT_VIEW_STORAGE_KEY = "deetnuts:mht-cet-seat-view:v1";

export const MHT_CET_SEAT_SPECIALS = [
  { value: "none", label: "None" },
  { value: "tfws", label: "TFWS" },
  { value: "ews", label: "EWS" },
  { value: "defence", label: "Defence" },
  { value: "pwd", label: "PWD" },
  { value: "orphan", label: "Orphan" },
  { value: "minority", label: "Minority" },
] as const;

// Type E (border-area) candidates have no home university, so they compete for
// the seats open to other universities.
export const MHT_CET_NO_HOME_UNIVERSITY = "none";

const CATEGORY_IDS = MHT_CET_CATEGORY_OPTIONS.map((option) => option.value);
const SPECIAL_IDS = MHT_CET_SEAT_SPECIALS.map((option) => option.value);
const UNIVERSITY_IDS = new Set<string>([
  ...MHT_CET_HOME_UNIVERSITIES.map((option) => option.id),
  MHT_CET_NO_HOME_UNIVERSITY,
]);

const HOME_SCOPE = "Home university";
const OTHER_SCOPE = "Other university";

export type MhtCetSeatCategoryId = (typeof MHT_CET_CATEGORY_OPTIONS)[number]["value"];
export type MhtCetSeatSpecial = (typeof MHT_CET_SEAT_SPECIALS)[number]["value"];

export type MhtCetSeatView = {
  categoryId: MhtCetSeatCategoryId;
  gender: "general" | "ladies";
  homeUniversityId: string | null;
  special: MhtCetSeatSpecial;
};

export const DEFAULT_MHT_CET_SEAT_VIEW: MhtCetSeatView = {
  categoryId: "open",
  gender: "general",
  homeUniversityId: null,
  special: "none",
};

type SeatRow = {
  poolFamily: string;
  poolLabel: string;
  poolScope: string | null;
};

function isCategoryId(value: string): value is MhtCetSeatCategoryId {
  return (CATEGORY_IDS as readonly string[]).includes(value);
}

function isSpecial(value: string): value is MhtCetSeatSpecial {
  return (SPECIAL_IDS as readonly string[]).includes(value);
}

function isLadies(row: SeatRow): boolean {
  return row.poolLabel.split(", ").includes("Ladies");
}

export function parseMhtCetSeatView(raw: string | null): MhtCetSeatView | null {
  if (!raw || raw.length > 2_000) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<MhtCetSeatView>;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.categoryId !== "string" || !isCategoryId(parsed.categoryId)) return null;
    if (parsed.gender !== "general" && parsed.gender !== "ladies") return null;
    if (typeof parsed.special !== "string" || !isSpecial(parsed.special)) return null;
    if (parsed.homeUniversityId != null && typeof parsed.homeUniversityId !== "string") return null;
    if (parsed.homeUniversityId && !UNIVERSITY_IDS.has(parsed.homeUniversityId)) return null;
    return {
      categoryId: parsed.categoryId,
      gender: parsed.gender,
      homeUniversityId: parsed.homeUniversityId ?? null,
      special: parsed.special,
    };
  } catch {
    return null;
  }
}

function seatCandidates<T extends SeatRow>(rows: T[], view: MhtCetSeatView): T[] {
  const family = view.special === "none" ? view.categoryId : view.special;
  const inFamily = rows.filter((row) => row.poolFamily === family);
  if (view.special !== "none") {
    const general = inFamily.filter((row) => !isLadies(row));
    const pool = general.length > 0 ? general : inFamily;
    // Defence and PWD seats are published per category, e.g. "Defence, OBC".
    const category = MHT_CET_CATEGORY_OPTIONS.find((option) => option.value === view.categoryId)?.label;
    const sameCategory = category
      ? pool.filter((row) => row.poolLabel.split(", ").includes(category))
      : [];
    return sameCategory.length > 0 ? sameCategory : pool;
  }
  return inFamily.filter((row) => isLadies(row) === (view.gender === "ladies"));
}

function hasHomeSplit(rows: SeatRow[]): boolean {
  return rows.some((row) => row.poolScope === HOME_SCOPE || row.poolScope === OTHER_SCOPE);
}

function statewideRow<T extends SeatRow>(rows: T[]): T | null {
  return (
    rows.find((row) => row.poolScope === "State level") ??
    rows.find((row) => row.poolScope === "Maharashtra state") ??
    (rows.length === 1 ? rows[0] : null)
  );
}

export function matchProgramSeat<T extends SeatRow>(
  rows: T[],
  view: MhtCetSeatView,
  collegeHomeUniversityId: string | null,
): T | null {
  const pool = seatCandidates(rows, view);
  if (pool.length === 0) return null;
  if (!hasHomeSplit(pool)) return statewideRow(pool);

  if (!view.homeUniversityId) {
    return pool.find((row) => row.poolScope === HOME_SCOPE) ?? pool.find((row) => row.poolScope === OTHER_SCOPE) ?? null;
  }

  const atHome = collegeHomeUniversityId != null && view.homeUniversityId === collegeHomeUniversityId;
  return pool.find((row) => row.poolScope === (atHome ? HOME_SCOPE : OTHER_SCOPE)) ?? null;
}

// One column of the all-categories grid: the seat for `family` with the reader's
// gender and home university applied.
export function matchFamilySeat<T extends SeatRow>(
  rows: T[],
  family: string,
  view: MhtCetSeatView,
  collegeHomeUniversityId: string | null,
): T | null {
  const familyView: MhtCetSeatView = isCategoryId(family)
    ? { ...view, categoryId: family, special: "none" }
    : { ...view, special: family as MhtCetSeatSpecial };
  return matchProgramSeat(rows, familyView, collegeHomeUniversityId);
}

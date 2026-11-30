import { Fragment, type CSSProperties } from "react";
import type { MhtCetSeatMatrixRow } from "@/lib/admissions/types";

type CountField = {
  [Key in keyof MhtCetSeatMatrixRow]: MhtCetSeatMatrixRow[Key] extends number ? Key : never;
}[keyof MhtCetSeatMatrixRow];

// Official CET Cell order; each category splits into General and Ladies seats.
const CATEGORIES: Array<[label: string, general: CountField, ladies: CountField]> = [
  ["Open", "OPEN_General", "OPEN_Ladies"],
  ["SC", "SC_General", "SC_Ladies"],
  ["ST", "ST_General", "ST_Ladies"],
  ["VJ/DT", "VJ_DT_General", "VJ_DT_Ladies"],
  ["NT-B", "NTB_General", "NTB_Ladies"],
  ["NT-C", "NTC_General", "NTC_Ladies"],
  ["NT-D", "NTD_General", "NTD_Ladies"],
  ["OBC", "OBC_General", "OBC_Ladies"],
  ["SEBC", "SEBC_General", "SEBC_Ladies"],
];

// Counted once per program, however its category seats are split between universities.
const PROGRAM_COUNTS: ReadonlyArray<[label: string, field: CountField]> = [
  ["EWS", "EWS_seat"],
  ["TFWS", "TFWS_seats"],
  ["Defence", "DEF_total"],
  ["PWD", "PWD_total"],
  ["Orphan", "orphan"],
  ["Minority", "minority_seats"],
  ["All India", "all_india"],
  ["Institute", "institute_seats"],
];

const SCOPES: Record<string, { label: string; order: number }> = {
  HU: { label: "Home university", order: 0 },
  OHU: { label: "Other university", order: 1 },
  State_Level: { label: "State level", order: 2 },
};

const formatCount = (value: number) => new Intl.NumberFormat("en-IN").format(value);

function CategoryCells({
  categories,
  rows,
}: {
  categories: typeof CATEGORIES;
  rows: MhtCetSeatMatrixRow[];
}) {
  return categories.map(([label, general, ladies]) => {
    const seats = rows.reduce((sum, row) => sum + row[general] + row[ladies], 0);
    const ladiesSeats = rows.reduce((sum, row) => sum + row[ladies], 0);
    return (
      <td key={label}>
        {seats > 0 ? <span className="mht-grid-pct">{formatCount(seats)}</span> : <span className="mht-na">—</span>}
        {ladiesSeats > 0 ? <span className="mht-grid-rank">Ladies {formatCount(ladiesSeats)}</span> : null}
      </td>
    );
  });
}

export default function MhtSeatMatrix({ rows }: { rows: MhtCetSeatMatrixRow[] }) {
  const programs = new Map<string, MhtCetSeatMatrixRow[]>();
  for (const row of rows) {
    const scopes = programs.get(row.choice_code);
    if (scopes) scopes.push(row);
    else programs.set(row.choice_code, [row]);
  }

  const categories = CATEGORIES.filter(([, general, ladies]) => rows.some((row) => row[general] + row[ladies] > 0));
  const programCounts = PROGRAM_COUNTS.filter(([, field]) => rows.some((row) => row[field] > 0));

  return (
    <div className="mht-grid-scroll" role="region" aria-label="2024 seats by category" tabIndex={0}>
      <table
        className="mht-grid mht-seats"
        style={{ "--grid-cols": 1 + categories.length + programCounts.length } as CSSProperties}
      >
        <caption className="mht-sr">2024 seats for each program, by category</caption>
        <thead>
          <tr>
            <th scope="col">Program</th>
            <th scope="col">Intake</th>
            {[...categories, ...programCounts].map(([label]) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {[...programs.values()].map((scopes) => {
            const program = scopes[0];
            // Home and other university seats sit under the program's own totals.
            const split = scopes.some((row) => row.seat_type !== "State_Level");
            return (
              <Fragment key={program.choice_code}>
                <tr>
                  <th scope="row">
                    {program.course_name}
                    <span className="mht-grid-code">{program.choice_code}</span>
                  </th>
                  <td>
                    <span className="mht-grid-pct">{formatCount(program.SI)}</span>
                  </td>
                  <CategoryCells categories={categories} rows={scopes} />
                  {programCounts.map(([label, field]) => (
                    <td key={label}>
                      {program[field] > 0 ? (
                        <span className="mht-grid-pct">{formatCount(program[field])}</span>
                      ) : (
                        <span className="mht-na">—</span>
                      )}
                    </td>
                  ))}
                </tr>
                {split
                  ? [...scopes]
                      .sort((a, b) => (SCOPES[a.seat_type]?.order ?? 9) - (SCOPES[b.seat_type]?.order ?? 9))
                      .map((row) => (
                        <tr key={row.id} data-sub="">
                          <th scope="row">
                            <span className="mht-sr">{row.course_name}, </span>
                            {SCOPES[row.seat_type]?.label ?? row.seat_type}
                          </th>
                          <td />
                          <CategoryCells categories={categories} rows={[row]} />
                          {programCounts.map(([label]) => (
                            <td key={label} />
                          ))}
                        </tr>
                      ))
                  : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

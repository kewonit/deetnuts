export type AdmissionsSystem = "mht-cet";

export type AdmissionsDataStatus = "ok" | "partial";

export interface DataProvenance {
  sourceName: string;
  year: number;
  round: number;
  sourceDocument?: string | null;
  sourcePage?: number | null;
  sourceUrl?: string | null;
  sourceHash?: string | null;
  note?: string;
}

export interface AdmissionsProgram {
  id: string;
  code: string;
  name: string;
  degreeType?: string;
  durationYears?: number;
  canonicalPath?: string;
}

export interface AdmissionsCutoffObservation {
  id: string;
  programId: string;
  programCode: string;
  programName: string;
  year: number;
  round: number;
  category: string;
  gender?: string | null;
  quota?: string | null;
  allocation?: string | null;
  openingValue?: number | null;
  closingValue: number;
  metric: "rank" | "percentile";
  rankValue?: number | null;
  percentileValue?: number | null;
  sourceDocument?: string | null;
  sourcePage?: number | null;
  sourceUrl?: string | null;
  sourceHash?: string | null;
  poolLabel: string;
  poolScope: string | null;
  poolFamily: string;
  poolOrder: number;
  openGeneral: boolean;
}

export interface MhtCetCollegeIdentity {
  recordId?: string;
  collegeId: string;
  name: string;
  status?: string | null;
  homeUniversity?: string | null;
  homeUniversityId?: string | null;
}

export interface MhtCetSeatMatrixRow {
  id: string;
  college_code: string;
  choice_code: string;
  course_name: string;
  seat_type: string;
  SI: number;
  MS_seats: number;
  all_india: number;
  institute_seats: number;
  minority_seats: number;
  CAP_seats: number;
  Total: number;
  OPEN_General: number;
  OPEN_Ladies: number;
  SC_General: number;
  SC_Ladies: number;
  ST_General: number;
  ST_Ladies: number;
  VJ_DT_General: number;
  VJ_DT_Ladies: number;
  NTB_General: number;
  NTB_Ladies: number;
  NTC_General: number;
  NTC_Ladies: number;
  NTD_General: number;
  NTD_Ladies: number;
  OBC_General: number;
  OBC_Ladies: number;
  SEBC_General: number;
  SEBC_Ladies: number;
  EWS_seat: number;
  TFWS_seats: number;
  DEF_total: number;
  PWD_total: number;
  orphan: number;
}

export interface MhtCetCollegeDetailModel {
  system: "mht-cet";
  kind: "college";
  status: AdmissionsDataStatus;
  canonicalPath: string;
  college: MhtCetCollegeIdentity;
  programs: AdmissionsProgram[];
  observations: AdmissionsCutoffObservation[];
  seatMatrix: MhtCetSeatMatrixRow[];
  availableYears: number[];
  availableRounds: number[];
  selectedYear: number;
  selectedRound: number;
  coverageNotes: string[];
  provenance: DataProvenance;
}

export type AdmissionsDetailModel = MhtCetCollegeDetailModel;

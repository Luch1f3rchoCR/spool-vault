// INV-REC-01a (#101) · shared with INV-REPL-01 (#102): one read-only history of
// what happened to one or more physical rolls. Consumptions (production or
// individual) come from consumption_logs only: the production close writes one
// log per roll line tagged `production-run:<run_id>`, so production_run_filaments
// is never added on top (that would count the same grams twice). Weighings and
// manual adjustments are physical measurements, never consumptions.

/** "project": consumption linked to a project by ID without a print (#103). */
export type MovementKind = "production" | "project" | "consumption" | "adjustment" | "scale";

type LogInput = {
  id: string; roll_id: string; project_id?: string | null; project_name: string; grams_used: number; consumed_at: string;
  notes: string | null; cost_amount: number | null; currency: string | null;
};
type WeighingInput = {
  id: string; roll_id: string; measurement_kind: "scale" | "manual"; gross_weight_g: number | null;
  tare_weight_g: number | null; available_weight_g: number; tare_confidence: string; notes: string | null; measured_at: string;
};
type RunInput = { id: string; project_id: string | null; project_name: string };

export type RollMovement = {
  id: string;
  kind: MovementKind;
  rollId: string;
  /** ISO date or timestamp used for ordering and display. */
  at: string;
  /** Grams consumed (positive) for consumptions; null for measurements. */
  grams: number | null;
  /** Balance recorded by a measurement; null for consumptions. */
  balance: number | null;
  gross: number | null;
  tare: number | null;
  confidence: string | null;
  /** Project linked by ID: through its production run, or by the log itself (#103). */
  projectId: string | null;
  /** Name as recorded at the time (snapshot), never re-derived. */
  projectName: string | null;
  runId: string | null;
  notes: string | null;
  cost: number | null;
  currency: string | null;
};

const RUN_NOTE = /^production-run:([0-9a-f-]{36})$/i;

export function productionRunIdFromNotes(notes: string | null | undefined): string | null {
  return notes?.trim().match(RUN_NOTE)?.[1]?.toLowerCase() ?? null;
}

export function buildRollMovements(
  rollIds: readonly string[],
  logs: readonly LogInput[],
  weighings: readonly WeighingInput[],
  runs: readonly RunInput[]
): RollMovement[] {
  const scope = new Set(rollIds);
  const runsById = new Map(runs.map((run) => [run.id.toLowerCase(), run]));
  const items: RollMovement[] = [];
  for (const log of logs) {
    if (!scope.has(log.roll_id)) continue;
    const runId = productionRunIdFromNotes(log.notes);
    const run = runId ? runsById.get(runId) : undefined;
    items.push({
      id: `log:${log.id}`,
      kind: runId ? "production" : log.project_id ? "project" : "consumption",
      rollId: log.roll_id,
      at: log.consumed_at,
      grams: Number(log.grams_used),
      balance: null, gross: null, tare: null, confidence: null,
      projectId: run?.project_id ?? (runId ? null : log.project_id ?? null),
      projectName: run?.project_name ?? log.project_name ?? null,
      runId,
      notes: runId ? null : log.notes?.trim() || null,
      cost: log.cost_amount == null ? null : Number(log.cost_amount),
      currency: log.currency
    });
  }
  for (const event of weighings) {
    if (!scope.has(event.roll_id)) continue;
    items.push({
      id: `weigh:${event.id}`,
      kind: event.measurement_kind === "scale" ? "scale" : "adjustment",
      rollId: event.roll_id,
      at: event.measured_at,
      grams: null,
      balance: Number(event.available_weight_g),
      gross: event.gross_weight_g == null ? null : Number(event.gross_weight_g),
      tare: event.tare_weight_g == null ? null : Number(event.tare_weight_g),
      confidence: event.tare_confidence,
      projectId: null, projectName: null, runId: null,
      notes: event.notes?.trim() || null,
      cost: null, currency: null
    });
  }
  // Newest first. Consumption dates have no time: compare the day, then keep
  // measurements (which carry a time) ahead of same-day consumptions.
  return items.sort((a, b) => {
    const day = b.at.slice(0, 10).localeCompare(a.at.slice(0, 10));
    if (day) return day;
    const aMeasured = a.balance !== null ? 1 : 0, bMeasured = b.balance !== null ? 1 : 0;
    if (aMeasured !== bMeasured) return bMeasured - aMeasured;
    return b.at.localeCompare(a.at);
  });
}

export type MovementTotals = {
  productionGrams: number;
  /** Linked to a project by ID without a print (#103). */
  projectGrams: number;
  individualGrams: number;
  measurements: number;
  /** Recorded consumption cost per currency; currencies are never summed together. */
  costByCurrency: Record<string, number>;
};

export function movementTotals(movements: readonly RollMovement[]): MovementTotals {
  const totals: MovementTotals = { productionGrams: 0, projectGrams: 0, individualGrams: 0, measurements: 0, costByCurrency: {} };
  for (const item of movements) {
    if (item.balance !== null) { totals.measurements += 1; continue; }
    if (item.kind === "production") totals.productionGrams += item.grams ?? 0;
    else if (item.kind === "project") totals.projectGrams += item.grams ?? 0;
    else totals.individualGrams += item.grams ?? 0;
    if (item.cost !== null && item.currency) {
      totals.costByCurrency[item.currency] = Math.round(((totals.costByCurrency[item.currency] ?? 0) + item.cost) * 100) / 100;
    }
  }
  totals.productionGrams = Math.round(totals.productionGrams * 100) / 100;
  totals.individualGrams = Math.round(totals.individualGrams * 100) / 100;
  totals.projectGrams = Math.round(totals.projectGrams * 100) / 100;
  return totals;
}

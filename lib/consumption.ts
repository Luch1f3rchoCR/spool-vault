// CONS-CTX-01 (#103): one "Registrar consumo" flow with real paths only.
// - Individual use (no project): record_consumption_v2 with project_id null and
//   an explicit operation description ("Uso individual · Calibración"), never a
//   project name, so no link is implied.
// - For a project, printed: the project is chosen by ID and the usage is
//   recorded as a production run (complete_production_run_v4); it subtracts
//   the grams once and freezes the cost.
// - For a project, without a print (purge, test, extra part): record_consumption_v2
//   with the project's ID; the server stores the project's name as a snapshot.
//   It never enters a run, so production costs do not count it twice.
// Self-contained so Node can run it directly.

export type ConsumptionPurpose = "test" | "free" | "waste" | "other";
export const CONSUMPTION_PURPOSES: readonly ConsumptionPurpose[] = ["test", "free", "waste", "other"];
export const CONSUMPTION_DESCRIPTION_MAX = 120;
export const CONSUMPTION_NOTES_MAX = 300;

type RollInput = {
  id: string; status: string; available_weight_g: number; initial_weight_g: number;
  filament_cost_amount: number | null; currency: string;
  brand: string; material: string; product_line: string | null; color_name: string; color_hex: string;
};

export type ConsumptionDraft = { grams: string; date: string; purpose: ConsumptionPurpose | ""; description: string; notes: string };

export type ConsumptionPayload = {
  p_roll_id: string;
  /** Project linked by ID; null for individual use. */
  p_project_id: string | null;
  /** Description for individual use; for a project, its name (display only:
   * the server stores its own snapshot of the project name). */
  p_project_name: string;
  p_grams_used: number;
  p_consumed_at: string;
  p_notes: string | null;
};

export type ConsumptionError =
  | "archived" | "gramsRequired" | "gramsInvalid" | "gramsPrecision" | "aboveBalance"
  | "dateInvalid" | "dateFuture" | "purposeRequired" | "descriptionRequired" | "descriptionTooLong" | "notesTooLong";

export type ConsumptionPreview = { before: number; after: number; cost: number | null };

const clean = (value: string) => value.normalize("NFC").trim().replace(/\s+/g, " ");
const round2 = (value: number) => Math.round(value * 100) / 100;

export function consumptionCost(roll: Pick<RollInput, "filament_cost_amount" | "initial_weight_g">, grams: number): number | null {
  if (roll.filament_cost_amount == null || !(Number(roll.initial_weight_g) > 0)) return null;
  return round2(Number(roll.filament_cost_amount) / Number(roll.initial_weight_g) * grams);
}

/**
 * Validates an individual use and builds the record_consumption payload. Never
 * clamps: a usage above the balance is an error, not a silent 0 g.
 * `purposeLabel` turns the purpose into the stored operation description.
 */
export function buildConsumptionPayload(
  roll: RollInput,
  draft: ConsumptionDraft,
  purposeLabel: (purpose: ConsumptionPurpose) => string,
  today: string,
  project?: { id: string; name: string } | null
): { ok: true; payload: ConsumptionPayload; preview: ConsumptionPreview } | { ok: false; error: ConsumptionError } {
  if (roll.status === "archived") return { ok: false, error: "archived" };
  const raw = draft.grams.trim().replace(",", ".");
  if (!raw) return { ok: false, error: "gramsRequired" };
  const grams = Number(raw);
  if (!Number.isFinite(grams) || grams <= 0) return { ok: false, error: "gramsInvalid" };
  if (round2(grams) !== grams) return { ok: false, error: "gramsPrecision" };
  const before = round2(Number(roll.available_weight_g));
  if (grams > before) return { ok: false, error: "aboveBalance" };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || Number.isNaN(new Date(`${draft.date}T12:00:00`).getTime())) return { ok: false, error: "dateInvalid" };
  if (draft.date > today) return { ok: false, error: "dateFuture" };
  const notes = clean(draft.notes);
  if (project) {
    if (notes.length > CONSUMPTION_NOTES_MAX) return { ok: false, error: "notesTooLong" };
    return {
      ok: true,
      payload: { p_roll_id: roll.id, p_project_id: project.id, p_project_name: project.name, p_grams_used: grams, p_consumed_at: draft.date, p_notes: notes || null },
      preview: { before, after: round2(before - grams), cost: consumptionCost(roll, grams) }
    };
  }
  if (!draft.purpose) return { ok: false, error: "purposeRequired" };
  const description = clean(draft.description);
  if (draft.purpose === "other" && !description) return { ok: false, error: "descriptionRequired" };
  if (description.length > CONSUMPTION_DESCRIPTION_MAX) return { ok: false, error: "descriptionTooLong" };
  if (notes.length > CONSUMPTION_NOTES_MAX) return { ok: false, error: "notesTooLong" };
  const label = purposeLabel(draft.purpose);
  return {
    ok: true,
    payload: {
      p_roll_id: roll.id,
      p_project_id: null,
      p_project_name: description ? `${label} · ${description}` : label,
      p_grams_used: grams,
      p_consumed_at: draft.date,
      p_notes: notes || null
    },
    preview: { before, after: round2(before - grams), cost: consumptionCost(roll, grams) }
  };
}

// Pending attempt, same pattern as #101: stored per account before sending, so
// a lost response survives closing, reloading or switching accounts and is
// retried only with its original payload and request_id.
export type PendingConsumption = { id: string; payload: ConsumptionPayload; before: number; startedAt: string };
export const pendingConsumptionKey = (userId: string) => `proper-consumption-pending:${userId}`;

export function parsePendingConsumption(raw: string | null): PendingConsumption | null {
  if (!raw) return null;
  try {
    const item = JSON.parse(raw);
    const payload = item?.payload;
    if (typeof item?.id !== "string" || !payload || typeof payload.p_roll_id !== "string" || typeof payload.p_project_name !== "string"
      || typeof payload.p_grams_used !== "number" || typeof payload.p_consumed_at !== "string" || typeof item.before !== "number") return null;
    if (payload.p_project_id != null && typeof payload.p_project_id !== "string") return null;
    return { ...item, payload: { ...payload, p_project_id: payload.p_project_id ?? null } } as PendingConsumption;
  } catch {
    return null;
  }
}

export function sameConsumption(a: ConsumptionPayload, b: ConsumptionPayload) {
  const keys = Object.keys(a).sort() as (keyof ConsumptionPayload)[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** The p_values object of record_consumption_v2. */
export function consumptionValues(payload: ConsumptionPayload) {
  return {
    roll_id: payload.p_roll_id,
    project_id: payload.p_project_id,
    project_name: payload.p_project_name,
    grams_used: payload.p_grams_used,
    consumed_at: payload.p_consumed_at,
    notes: payload.p_notes
  };
}

// Project path ---------------------------------------------------------------

type RequirementInput = {
  id: string; project_id: string; position: number; preferred_roll_id: string | null;
  brand: string; material: string; product_line: string | null; color_name: string; color_hex: string;
};

const identity = (item: Pick<RollInput, "brand" | "material" | "product_line" | "color_name" | "color_hex">) =>
  JSON.stringify([item.brand, item.material, item.product_line, item.color_name, (item.color_hex ?? "").toUpperCase()].map((value) => clean(value ?? "").toLowerCase()));

export type ProjectFit = { kind: "exact" | "material"; requirementId: string } | { kind: "none" };

/**
 * Which recipe line of a project this roll can fill in its production run:
 * the exact filament first, then the same material. None means the run cannot
 * use this roll without editing the recipe, so the flow says so instead of
 * inventing a link.
 */
export function projectFit(roll: RollInput, projectId: string, requirements: readonly RequirementInput[]): ProjectFit {
  const lines = requirements.filter((line) => line.project_id === projectId).sort((a, b) => a.position - b.position);
  const exact = lines.find((line) => identity(line) === identity(roll));
  if (exact) return { kind: "exact", requirementId: exact.id };
  const sameMaterial = lines.find((line) => clean(line.material).toLowerCase() === clean(roll.material).toLowerCase());
  return sameMaterial ? { kind: "material", requirementId: sameMaterial.id } : { kind: "none" };
}

/**
 * Requirements for the production form opened from a roll: only the matched
 * line prefers that roll. The stored recipe is never changed.
 */
export function withRollHint<T extends RequirementInput>(requirements: readonly T[], hint: { projectId: string; rollId: string; requirementId: string } | null): T[] {
  if (!hint) return [...requirements];
  return requirements.map((line) => line.project_id === hint.projectId && line.id === hint.requirementId ? { ...line, preferred_roll_id: hint.rollId } : line);
}

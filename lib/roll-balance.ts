// INV-REC-01a (#101): one pure rule for "Actualizar saldo", whether the user
// types the net filament grams or weighs the whole roll (gross − tare). It feeds
// record_roll_weight_v2, which adds the balance the user saw so the server can
// refuse a stale measurement: a physical adjustment is a weighing event, never
// a consumption. Self-contained so Node can run it.

export type BalanceMode = "net" | "scale";
export type BalanceReason = "count" | "exhausted" | "scale_check" | "correction" | "other";
export type BalanceConfidence = "verified" | "estimated" | "unknown";

export const BALANCE_REASONS: readonly BalanceReason[] = ["count", "exhausted", "scale_check", "correction", "other"];
export const BALANCE_NOTES_MAX = 300;

export type BalanceRoll = {
  id: string;
  status: string;
  initial_weight_g: number;
  available_weight_g: number;
  filament_cost_amount: number | null;
  currency: string;
};

export type BalanceDraft = {
  mode: BalanceMode;
  net: string;
  gross: string;
  tare: string;
  spoolTypeId: string;
  confidence: BalanceConfidence;
  source: string;
  reason: BalanceReason | "";
  notes: string;
};

/** The arguments sent to record_roll_weight_v2 besides p_request_id and
 * p_expected_available_weight_g (the attempt's `before`). */
export type BalancePayload = {
  p_roll_id: string;
  p_measurement_kind: "manual" | "scale";
  p_gross_weight_g: number | null;
  p_tare_weight_g: number | null;
  p_available_weight_g: number;
  p_spool_type_id: string | null;
  p_tare_confidence: BalanceConfidence;
  p_weight_source: string;
  p_notes: string | null;
};

export type BalanceError =
  | "archived" | "required" | "invalid" | "negative" | "aboveNominal"
  | "tareRequired" | "belowTare" | "reasonRequired" | "notesTooLong" | "unchanged";

export type BalancePreview = {
  /** Registered balance when the user started the adjustment. */
  before: number;
  after: number;
  /** Signed physical difference; not a consumption. */
  delta: number;
  valueBefore: number | null;
  valueAfter: number | null;
  currency: string;
};

const round2 = (value: number) => Math.round(value * 100) / 100;

function parseGrams(raw: string): number | "required" | "invalid" {
  const text = raw.trim().replace(",", ".");
  if (!text) return "required";
  if (!/^-?\d+(\.\d+)?$/.test(text)) return "invalid";
  return Number(text);
}

/** Remaining value at the roll's own historical cost and currency (no FX). */
export function remainingValue(roll: Pick<BalanceRoll, "initial_weight_g" | "filament_cost_amount">, grams: number): number | null {
  const initial = Number(roll.initial_weight_g);
  if (roll.filament_cost_amount == null || !(initial > 0)) return null;
  return round2(grams / initial * Number(roll.filament_cost_amount));
}

/** Net grams the draft would record, or the first reason it cannot. */
export function draftGrams(roll: BalanceRoll, draft: BalanceDraft): { ok: true; grams: number; gross: number | null; tare: number | null } | { ok: false; error: BalanceError } {
  if (roll.status === "archived") return { ok: false, error: "archived" };
  const nominal = Number(roll.initial_weight_g);
  if (draft.mode === "net") {
    const grams = parseGrams(draft.net);
    if (typeof grams !== "number") return { ok: false, error: grams };
    if (grams < 0) return { ok: false, error: "negative" };
    if (grams > nominal) return { ok: false, error: "aboveNominal" };
    return { ok: true, grams: round2(grams), gross: null, tare: null };
  }
  const gross = parseGrams(draft.gross);
  if (typeof gross !== "number") return { ok: false, error: gross };
  if (gross < 0) return { ok: false, error: "negative" };
  const tare = parseGrams(draft.tare);
  if (tare === "required") return { ok: false, error: "tareRequired" };
  if (tare === "invalid") return { ok: false, error: "invalid" };
  if (tare < 0) return { ok: false, error: "negative" };
  // Same rounding as record_roll_weight: round(gross − tare, 2).
  const grams = round2(gross - tare);
  if (grams < 0) return { ok: false, error: "belowTare" };
  if (grams > nominal) return { ok: false, error: "aboveNominal" };
  return { ok: true, grams, gross: round2(gross), tare: round2(tare) };
}

export function previewBalance(roll: BalanceRoll, grams: number): BalancePreview {
  const before = round2(Number(roll.available_weight_g));
  return {
    before,
    after: grams,
    delta: round2(grams - before),
    valueBefore: remainingValue(roll, before),
    valueAfter: remainingValue(roll, grams),
    currency: roll.currency
  };
}

/**
 * Validates the whole draft and builds the exact RPC payload. Never clamps: an
 * out-of-range value is an error the user fixes, not a silent correction.
 * `reasonText` is the human label stored with the event (p_notes), so the
 * history says why the balance changed without inventing a previous balance.
 */
export function buildBalancePayload(
  roll: BalanceRoll,
  draft: BalanceDraft,
  reasonText: (reason: BalanceReason) => string
): { ok: true; payload: BalancePayload; preview: BalancePreview } | { ok: false; error: BalanceError } {
  const measured = draftGrams(roll, draft);
  if (!measured.ok) return measured;
  if (!draft.reason) return { ok: false, error: "reasonRequired" };
  const notes = draft.notes.trim();
  if ([...notes].length > BALANCE_NOTES_MAX) return { ok: false, error: "notesTooLong" };
  const preview = previewBalance(roll, measured.grams);
  // A typed balance equal to the registered one changes nothing; a scale
  // reading that confirms the balance is still a useful verified measurement.
  if (draft.mode === "net" && preview.delta === 0) return { ok: false, error: "unchanged" };
  const label = reasonText(draft.reason);
  return {
    ok: true,
    preview,
    payload: {
      p_roll_id: roll.id,
      p_measurement_kind: draft.mode === "scale" ? "scale" : "manual",
      p_gross_weight_g: measured.gross,
      p_tare_weight_g: measured.tare,
      p_available_weight_g: measured.grams,
      p_spool_type_id: draft.mode === "scale" && draft.spoolTypeId ? draft.spoolTypeId : null,
      p_tare_confidence: draft.mode === "scale" ? draft.confidence : "unknown",
      p_weight_source: draft.mode === "scale" ? (draft.source.trim() || "Tara indicada manualmente") : "Ajuste manual",
      p_notes: notes ? `${label} · ${notes}` : label
    }
  };
}

/** Short, stable code to tell identical rolls apart (never a new identifier). */
export function rollShortCode(id: string) {
  return id.replace(/-/g, "").slice(0, 6).toUpperCase();
}

// Pending attempt: the exact payload sent with a request_id, kept per account
// before sending, so a lost response survives closing, reloading or switching
// accounts and is retried only with its original data.
export type PendingBalance = { id: string; payload: BalancePayload; before: number; startedAt: string };
export const pendingBalanceKey = (userId: string) => `proper-roll-balance-pending:${userId}`;

export function parsePendingBalance(raw: string | null): PendingBalance | null {
  if (!raw) return null;
  try {
    const item = JSON.parse(raw);
    const payload = item?.payload;
    if (typeof item?.id !== "string" || !payload || typeof payload.p_roll_id !== "string"
      || typeof payload.p_available_weight_g !== "number" || typeof item.before !== "number") return null;
    return item as PendingBalance;
  } catch {
    return null;
  }
}

export function samePayload(a: BalancePayload, b: BalancePayload) {
  const keys = Object.keys(a).sort() as (keyof BalancePayload)[];
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** record_roll_weight_v2 refused the measurement because the registered balance
 * changed under the roll lock. Nothing was written; it is a definite rejection. */
export function isBalanceConflict(error: { code?: string | null; hint?: string | null } | null | undefined) {
  return error?.code === "P0001" && error?.hint === "expected_balance_conflict";
}

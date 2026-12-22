// PROD-SAFE-01 · material check before printing. Pure planning helpers: they
// never write inventory. Planned grams are an estimate; the real grams of each
// roll are confirmed when the print is recorded (complete_production_run_v4).

export type PlanRoll = {
  id: string; brand: string; material: string; product_line: string | null; color_name: string; color_hex: string;
  available_weight_g: number; initial_weight_g: number; low_threshold_g: number; status: string;
};
export type PlanIdentity = Pick<PlanRoll, "brand" | "material" | "product_line" | "color_name" | "color_hex">;
export type Allocation = { roll_id: string; grams: number };

/** complete_production_run accepts at most 32 filament entries per run. */
export const MAX_RUN_FILAMENT_ENTRIES = 32;

const centi = (grams: number) => Math.round(Number(grams) * 100);
const fromCenti = (value: number) => value / 100;

const norm = (value: string | null | undefined) => (value ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/**
 * Same filament: brand, material, commercial line, color name and HEX, with the
 * normalization of knownFilamentKey() (SIP-01a). Kept local so this module has no
 * runtime imports.
 */
export function filamentKey(source: PlanIdentity): string {
  return JSON.stringify([source.brand, source.material, source.product_line, source.color_name, source.color_hex.toUpperCase()].map(norm));
}

export function sameFilament(a: PlanIdentity, b: PlanIdentity): boolean {
  return filamentKey(a) === filamentKey(b);
}

export function usableRoll(roll: PlanRoll): boolean {
  return roll.status !== "archived" && roll.status !== "empty" && Number(roll.available_weight_g) > 0;
}

export type RollState = "ok" | "low" | "exhausts" | "short";
export type RollCheck = {
  roll_id: string; grams: number; available: number;
  /** Share of the available balance this print would use (0–1+). */
  share: number;
  remaining: number;
  /** Remaining balance over the nominal (initial) weight, or null if unknown. */
  remainingOfNominal: number | null;
  shortBy: number;
  state: RollState;
};

/**
 * Check one roll against the total planned grams (all requirements that use it).
 * "exhausts" is reported even when the balance is exactly enough.
 */
export function checkRoll(roll: PlanRoll, grams: number): RollCheck {
  const available = Number(roll.available_weight_g);
  const need = centi(grams), have = centi(available);
  const remaining = fromCenti(Math.max(0, have - need));
  const shortBy = fromCenti(Math.max(0, need - have));
  const state: RollState = need > have ? "short" : need === have ? "exhausts"
    : remaining < Number(roll.low_threshold_g) ? "low" : "ok";
  const initial = Number(roll.initial_weight_g);
  return {
    roll_id: roll.id, grams: fromCenti(need), available, share: have > 0 ? need / have : need > 0 ? Infinity : 0,
    remaining, remainingOfNominal: initial > 0 ? remaining / initial : null, shortBy, state
  };
}

/** Total planned grams per roll across every requirement (one roll may serve several). */
export function gramsByRoll(allocations: readonly Allocation[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const item of allocations) {
    if (!item.roll_id || !(Number(item.grams) > 0)) continue;
    totals.set(item.roll_id, fromCenti((centi(totals.get(item.roll_id) ?? 0)) + centi(item.grams)));
  }
  return totals;
}

export type SplitSuggestion = { allocations: Allocation[]; deficit: number };

/**
 * Suggest how to cover `required` grams with the chosen roll first and then other
 * usable rolls of exactly the same filament. `reserved` holds grams already
 * planned on each roll by other requirements, so a balance is never counted twice.
 * Prefers the smallest roll that covers the rest (fewer partial rolls); otherwise
 * the largest. Never adds a different color or profile.
 */
export function suggestSplit(required: number, identity: PlanIdentity, primaryRollId: string | null,
  rolls: readonly PlanRoll[], reserved: ReadonlyMap<string, number> = new Map()): SplitSuggestion {
  const free = (roll: PlanRoll) => Math.max(0, centi(roll.available_weight_g) - centi(reserved.get(roll.id) ?? 0));
  let rest = centi(required);
  const allocations: Allocation[] = [];
  const primary = rolls.find((roll) => roll.id === primaryRollId && usableRoll(roll));
  if (primary && free(primary) > 0 && rest > 0) {
    const take = Math.min(free(primary), rest);
    allocations.push({ roll_id: primary.id, grams: fromCenti(take) });
    rest -= take;
  }
  const pool = rolls.filter((roll) => roll.id !== primary?.id && usableRoll(roll) && sameFilament(roll, identity) && free(roll) > 0);
  while (rest > 0 && pool.length) {
    const covering = pool.filter((roll) => free(roll) >= rest).sort((a, b) => free(a) - free(b));
    const pick = covering[0] ?? [...pool].sort((a, b) => free(b) - free(a))[0];
    const take = Math.min(free(pick), rest);
    allocations.push({ roll_id: pick.id, grams: fromCenti(take) });
    rest -= take;
    pool.splice(pool.indexOf(pick), 1);
  }
  return { allocations, deficit: fromCenti(rest) };
}

export type Difference = "brand" | "line" | "color" | "hex";
export type Alternative = { roll: PlanRoll; differences: Difference[] };

function hexDistance(a: string, b: string): number {
  const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  const [x, y] = [rgb(a), rgb(b)];
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/**
 * Explicit alternatives only: same material (the technical attribute Proper
 * records), not the exact filament, with balance. HEX is used only to order the
 * list, never to claim equivalence; differences are listed for the maker to decide.
 */
export function similarAlternatives(identity: PlanIdentity, rolls: readonly PlanRoll[], excludeIds: readonly string[] = [], limit = 3): Alternative[] {
  return rolls
    .filter((roll) => usableRoll(roll) && !excludeIds.includes(roll.id) && norm(roll.material) === norm(identity.material) && !sameFilament(roll, identity))
    .map((roll) => ({ roll, differences: ([
      norm(roll.brand) !== norm(identity.brand) && "brand",
      norm(roll.product_line) !== norm(identity.product_line) && "line",
      norm(roll.color_name) !== norm(identity.color_name) && "color",
      roll.color_hex.toUpperCase() !== identity.color_hex.toUpperCase() && "hex"
    ].filter(Boolean) as Difference[]) }))
    .sort((a, b) => hexDistance(a.roll.color_hex, identity.color_hex) - hexDistance(b.roll.color_hex, identity.color_hex)
      || Number(b.roll.available_weight_g) - Number(a.roll.available_weight_g))
    .slice(0, limit);
}

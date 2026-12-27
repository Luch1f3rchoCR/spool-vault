// INV-REPL-01 (#102): replenishment by exact filament profile. Every active roll
// of the account is grouped first, then the need to buy is decided on the
// profile total, so a nearly empty roll with a full twin is "backed", not a
// purchase. The physical inventory keeps listing each roll on its own.
// Self-contained so Node can run it directly; the unit test checks the key is
// identical to knownFilamentKey() in purchase-order-groups.ts.

type RollInput = {
  id: string; brand: string; material: string; product_line: string | null; color_name: string; color_hex: string;
  initial_weight_g: number; available_weight_g: number; low_threshold_g: number; status: string;
};
type RequirementInput = {
  id: string; project_id: string; preferred_roll_id: string | null; brand: string; material: string;
  product_line: string | null; color_name: string; color_hex: string; planned_grams: number;
};
type RunInput = { id: string; project_id: string | null; project_name: string; produced_at: string };
type RunFilamentInput = { id: string; run_id: string; roll_id: string | null; grams_used: number };
type ProjectInput = { id: string; name: string; is_archived?: boolean };

export type ProfileNeed = "empty" | "low" | "backed";

export type ProfileGroup<R extends RollInput = RollInput> = {
  key: string;
  /** Identity exactly as recorded on the newest roll of the profile. */
  identity: Pick<R, "brand" | "material" | "product_line" | "color_name" | "color_hex">;
  rolls: R[];
  totalGrams: number;
  usableCount: number;
  lowCount: number;
  emptyCount: number;
  /**
   * Profile threshold: the largest low_threshold_g among its active rolls.
   * Thresholds are never added up (two rolls of 150 g do not make 300 g).
   */
  thresholdGrams: number;
  need: ProfileNeed | null;
};

const normalized = (value: string | null | undefined) => (value ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** Same identity as knownFilamentKey (brand, material, line, commercial name, HEX). */
export function profileKey(roll: Pick<RollInput, "brand" | "material" | "product_line" | "color_name" | "color_hex">) {
  return JSON.stringify([roll.brand, roll.material, roll.product_line, roll.color_name, (roll.color_hex ?? "").toUpperCase()].map(normalized));
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * Groups every non-archived roll by exact profile. `isLowRoll` is the
 * inventory's own per-roll rule (the same that labels a card "Bajo").
 * Returns only profiles that need attention: "empty" (no grams left), "low"
 * (the profile total is at or under its threshold) or "backed" (some roll is
 * low but the profile total covers the threshold).
 */
export function groupReplenishment<R extends RollInput>(rolls: readonly R[], isLowRoll: (roll: R) => boolean): ProfileGroup<R>[] {
  const groups = new Map<string, ProfileGroup<R>>();
  for (const roll of rolls) {
    if (roll.status === "archived") continue;
    const key = profileKey(roll);
    const grams = Math.max(0, Number(roll.available_weight_g));
    const group: ProfileGroup<R> = groups.get(key) ?? {
      key, identity: { brand: roll.brand, material: roll.material, product_line: roll.product_line, color_name: roll.color_name, color_hex: roll.color_hex },
      rolls: [], totalGrams: 0, usableCount: 0, lowCount: 0, emptyCount: 0, thresholdGrams: 0, need: null
    };
    group.rolls.push(roll);
    group.totalGrams = round2(group.totalGrams + grams);
    if (grams > 0) group.usableCount += 1; else group.emptyCount += 1;
    if (grams > 0 && isLowRoll(roll)) group.lowCount += 1;
    group.thresholdGrams = Math.max(group.thresholdGrams, Number(roll.low_threshold_g) || 0);
    groups.set(key, group);
  }
  const result: ProfileGroup<R>[] = [];
  for (const group of groups.values()) {
    group.rolls.sort((a, b) => Number(a.available_weight_g) - Number(b.available_weight_g));
    group.need = group.totalGrams <= 0 ? "empty"
      : group.totalGrams <= group.thresholdGrams ? "low"
      : group.lowCount + group.emptyCount > 0 ? "backed"
      : null;
    if (group.need) result.push(group);
  }
  const rank: Record<ProfileNeed, number> = { empty: 0, low: 1, backed: 2 };
  return result.sort((a, b) => rank[a.need!] - rank[b.need!] || a.totalGrams - b.totalGrams || a.identity.color_name.localeCompare(b.identity.color_name));
}

/** Only logs linked by record_consumption_v2 carry project_id; older ones lack it. */
type LinkedLogInput = { roll_id: string; project_id?: string | null; project_name: string; grams_used: number; consumed_at: string };

export type LinkedProject = {
  projectId: string;
  /** Current project name; the run snapshot only when the project is gone. */
  name: string;
  archived: boolean;
  /** Recipe lines that ask for this exact profile (or prefer one of its rolls). */
  plannedGramsPerUnit: number;
  recipeLines: number;
  /** Real usage recorded by production runs with this profile's rolls. */
  usedGrams: number;
  runs: number;
  /** Grams consumed for the project without a print (#103, linked by ID). */
  extraGrams: number;
  lastUsedAt: string | null;
};

/**
 * Projects related to a profile, by project ID only: "in recipe" from
 * project_filament_requirements (exact identity or a preferred roll of the
 * profile), "used in production" from production_run_filaments of its rolls,
 * and "without a print" from consumption logs that carry a project_id (#103).
 * Free-text names in consumption logs are never treated as a confirmed link,
 * and production logs (no project_id) are never added on top of their runs.
 */
export function linkedProjects(
  key: string,
  rollIds: readonly string[],
  projects: readonly ProjectInput[],
  requirements: readonly RequirementInput[],
  runs: readonly RunInput[],
  runFilaments: readonly RunFilamentInput[],
  logs: readonly LinkedLogInput[] = []
): LinkedProject[] {
  const scope = new Set(rollIds);
  const byId = new Map<string, LinkedProject>();
  const projectsById = new Map(projects.map((project) => [project.id, project]));
  const entry = (projectId: string, fallbackName: string) => {
    let item = byId.get(projectId);
    if (!item) {
      const project = projectsById.get(projectId);
      item = { projectId, name: project?.name ?? fallbackName, archived: Boolean(project?.is_archived), plannedGramsPerUnit: 0, recipeLines: 0, usedGrams: 0, runs: 0, extraGrams: 0, lastUsedAt: null };
      byId.set(projectId, item);
    }
    return item;
  };
  for (const line of requirements) {
    const matches = profileKey(line) === key || (line.preferred_roll_id !== null && scope.has(line.preferred_roll_id));
    if (!matches) continue;
    const item = entry(line.project_id, "—");
    item.plannedGramsPerUnit = round2(item.plannedGramsPerUnit + Number(line.planned_grams));
    item.recipeLines += 1;
  }
  const runsById = new Map(runs.map((run) => [run.id, run]));
  const runsCounted = new Map<string, Set<string>>();
  for (const line of runFilaments) {
    if (!line.roll_id || !scope.has(line.roll_id)) continue;
    const run = runsById.get(line.run_id);
    if (!run?.project_id) continue;
    const item = entry(run.project_id, run.project_name);
    item.usedGrams = round2(item.usedGrams + Number(line.grams_used));
    const counted = runsCounted.get(run.project_id) ?? new Set<string>();
    if (!counted.has(run.id)) { counted.add(run.id); item.runs += 1; }
    runsCounted.set(run.project_id, counted);
    if (!item.lastUsedAt || run.produced_at > item.lastUsedAt) item.lastUsedAt = run.produced_at;
  }
  for (const log of logs) {
    if (!log.project_id || !scope.has(log.roll_id)) continue;
    const item = entry(log.project_id, log.project_name);
    item.extraGrams = round2(item.extraGrams + Number(log.grams_used));
    if (!item.lastUsedAt || log.consumed_at > item.lastUsedAt) item.lastUsedAt = log.consumed_at;
  }
  return [...byId.values()].sort((a, b) => (b.lastUsedAt ?? "").localeCompare(a.lastUsedAt ?? "") || b.usedGrams - a.usedGrams || a.name.localeCompare(b.name));
}

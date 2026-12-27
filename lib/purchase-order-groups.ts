// SIP-01a · pure helpers for multi-unit purchase lines. No persistence, network
// or database contract: a commercial line ("2 × PLA Basic Black") is expanded
// into one physical roll per unit before calling create_purchase_order_v3.
import type { PackageType } from "./types";

export const MAX_ORDER_LINES = 100;

/** Wire format accepted by create_purchase_order_v3: exactly one physical roll. */
export type NewOrderRoll = {
  line_id: string; brand: string; material: string; product_line: string;
  color_name: string; color_hex: string; quantity_g: number;
  total_price: number | ""; package_type: PackageType; spool_cost: number; location: string;
};

/**
 * Draft-only commercial line. `total_price`, `spool_cost` and `quantity_g` are
 * per roll. `unit_line_ids[0] === line_id`, so a quantity of 1 produces the same
 * payload as before SIP-01a. IDs are created once and never regenerated on save,
 * keeping retries byte-for-byte stable.
 */
export type NewOrderGroup = NewOrderRoll & { quantity: number; unit_line_ids: string[] };

export function resizeUnitIds(ids: readonly string[], quantity: number, makeId: () => string): string[] {
  const target = Math.max(1, Math.floor(quantity));
  const next = ids.slice(0, target);
  while (next.length < target) next.push(makeId());
  return next;
}

export function unitCount(groups: readonly Pick<NewOrderGroup, "unit_line_ids">[]): number {
  return groups.reduce((sum, group) => sum + group.unit_line_ids.length, 0);
}

/** Expand commercial lines into physical rolls, preserving the legacy key order. */
export function expandGroups(groups: readonly NewOrderGroup[]): NewOrderRoll[] {
  return groups.flatMap((group) => group.unit_line_ids.map((id) => ({
    line_id: id, brand: group.brand, material: group.material, product_line: group.product_line,
    color_name: group.color_name, color_hex: group.color_hex, quantity_g: group.quantity_g,
    total_price: group.total_price, package_type: group.package_type, spool_cost: group.spool_cost,
    location: group.location
  })));
}

export function toCents(value: number): number {
  return Math.round(Number(value) * 100);
}

/** Exact split in cents: every part >= 0, parts differ by at most 0.01, sum is exact. */
export function splitAmount(total: number, parts: number): number[] {
  if (!Number.isInteger(parts) || parts < 1) return [];
  const cents = toCents(total);
  if (!Number.isFinite(cents) || cents < 0) return Array(parts).fill(Number.NaN);
  const base = Math.floor(cents / parts);
  const remainder = cents - base * parts;
  return Array.from({ length: parts }, (_, index) => (base + (index < remainder ? 1 : 0)) / 100);
}

export function lineSubtotal(group: Pick<NewOrderGroup, "total_price" | "unit_line_ids">): number {
  return toCents(Number(group.total_price || 0)) * group.unit_line_ids.length / 100;
}

type ManualValue = { shipping: string; other: string };

/**
 * Manual allocation is entered once per visible line. Existing purchases keep
 * their own key; a multi-unit line is split across its rolls with splitAmount.
 */
export function expandManualDraft(
  draft: Readonly<Record<string, ManualValue>>,
  groups: readonly NewOrderGroup[]
): Record<string, ManualValue> {
  const result: Record<string, ManualValue> = { ...draft };
  for (const group of groups) {
    const value = draft[group.line_id];
    for (const id of group.unit_line_ids) delete result[id];
    if (!value) continue;
    const count = group.unit_line_ids.length;
    const field = (raw: string) => raw === "" ? Array<string>(count).fill("")
      : splitAmount(Number(raw), count).map((amount) => Number.isNaN(amount) ? raw : String(amount));
    const shipping = field(value.shipping);
    const other = field(value.other);
    group.unit_line_ids.forEach((id, index) => { result[id] = { shipping: shipping[index], other: other[index] }; });
  }
  return result;
}

// ---------------------------------------------------------------------------
// Known filaments (derived only; no persistent catalog in SIP-01a)

type IdentitySource = {
  brand: string; material: string; product_line: string | null; color_name: string; color_hex: string;
};
type RollSource = IdentitySource & { id: string; initial_weight_g: number };
type PurchaseSource = IdentitySource & {
  roll_id: string | null; supplier_name: string; purchased_at: string; package_type: PackageType;
  total_price: number; currency: string; quantity_g: number;
};

export type KnownFilament = {
  key: string;
  brand: string; material: string; product_line: string; color_name: string; color_hex: string;
  quantity_g: number;
  /** Informative only: never copied into a new purchase. */
  last_purchase: { total_price: number; currency: string; supplier_name: string; purchased_at: string } | null;
  last_seen: string;
};

function normalized(value: string | null | undefined) {
  return (value ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Same identity as filamentPurchaseKey() plus HEX: equal names with a different HEX stay separate. */
export function knownFilamentKey(source: IdentitySource): string {
  return JSON.stringify([source.brand, source.material, source.product_line, source.color_name, source.color_hex.toUpperCase()]
    .map(normalized));
}

export function buildKnownFilaments(rolls: readonly RollSource[], purchases: readonly PurchaseSource[]): KnownFilament[] {
  const found = new Map<string, KnownFilament>();
  const valid = (source: IdentitySource) => Boolean(source.brand?.trim() && source.color_name?.trim() && /^#[0-9A-Fa-f]{6}$/.test(source.color_hex));
  const ordered = [...purchases].filter(valid).sort((a, b) => b.purchased_at.localeCompare(a.purchased_at));
  for (const purchase of ordered) {
    const key = knownFilamentKey(purchase);
    if (found.has(key)) continue;
    found.set(key, {
      key, brand: purchase.brand.trim(), material: purchase.material.trim(), product_line: (purchase.product_line ?? "").trim(),
      color_name: purchase.color_name.trim(), color_hex: purchase.color_hex.toUpperCase(), quantity_g: Number(purchase.quantity_g),
      last_purchase: { total_price: Number(purchase.total_price), currency: purchase.currency, supplier_name: purchase.supplier_name.trim(), purchased_at: purchase.purchased_at },
      last_seen: purchase.purchased_at
    });
  }
  for (const roll of rolls.filter(valid)) {
    const key = knownFilamentKey(roll);
    if (found.has(key)) continue;
    found.set(key, {
      key, brand: roll.brand.trim(), material: roll.material.trim(), product_line: (roll.product_line ?? "").trim(),
      color_name: roll.color_name.trim(), color_hex: roll.color_hex.toUpperCase(), quantity_g: Number(roll.initial_weight_g),
      last_purchase: null, last_seen: ""
    });
  }
  return Array.from(found.values());
}

export function searchKnownFilaments(list: readonly KnownFilament[], query: string, limit = 6): KnownFilament[] {
  const terms = normalized(query).split(" ").filter(Boolean);
  const matches = terms.length ? list.filter((item) => {
    const text = normalized([item.brand, item.material, item.product_line, item.color_name, item.color_hex].join(" "));
    return terms.every((term) => text.includes(term));
  }) : list;
  return matches.slice(0, limit);
}

/**
 * Identity and nominal weight only: price, spool cost, presentation, supplier and
 * location stay as typed for this purchase. A filament recorded without a
 * commercial line keeps it empty (stored as null), never an invented "Genérico".
 */
export function applyKnownFilament<T extends NewOrderRoll>(line: T, filament: KnownFilament): T {
  return {
    ...line, brand: filament.brand, material: filament.material, product_line: filament.product_line,
    color_name: filament.color_name, color_hex: filament.color_hex,
    quantity_g: filament.quantity_g > 0 ? filament.quantity_g : line.quantity_g
  };
}

// ---------------------------------------------------------------------------
// Outcome of a failed create_purchase_order_v3 call

export type PurchaseOrderOutcome = "saved" | "rejected" | "uncertain";

// SQLSTATEs raised by the order functions' own validation (or by constraints)
// inside the RPC transaction: PostgREST aborts it, so nothing was committed.
const DEFINITE_REJECTIONS = new Set(["P0001", "22023", "22P02", "22003", "22007", "22008", "23502", "23503", "23505", "23514", "40001", "40P01"]);

/**
 * "rejected" only when the server answered with a validation error that rolled
 * the transaction back, so the user may correct the draft and send a new
 * operation. Anything else (network failure, timeout, 5xx, session/permission
 * errors, empty or malformed bodies, or a replay that found the operation
 * already stored with another payload) is "uncertain": the original attempt is
 * kept and only it may be retried.
 */
export function classifyOrderFailure(error: { code?: string | null; message?: string | null } | null | undefined, status: number | null | undefined): Exclude<PurchaseOrderOutcome, "saved"> {
  if (!error || !status || status < 400 || status >= 500 || [401, 403, 408, 429].includes(status)) return "uncertain";
  if (!error.code || !DEFINITE_REJECTIONS.has(error.code)) return "uncertain";
  if (/ya existe con datos diferentes/i.test(error.message ?? "")) return "uncertain";
  return "rejected";
}

/** Stable serialization (sorted keys) to compare an attempt with its stored original. */
export function canonicalPayload(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, (item as Record<string, unknown>)[key]]))
    : item);
}

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import QRCode from "qrcode";
import {
  AlertTriangle,
  Camera,
  Check,
  Filter,
  FolderKanban,
  History,
  LinkIcon,
  LogIn,
  Nfc,
  PackagePlus,
  Pencil,
  Plus,
  QrCode,
  ReceiptText,
  ScanLine,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  Store,
  UserRound,
  Weight,
  X
} from "lucide-react";
import { InventoryReportModal } from "@/components/inventory-report-modal";
import { InventoryValueCards, InventoryValueDetails, useInventoryValueSummary } from "@/components/inventory-value-summary";
import { FilamentPrintProfilesModal } from "@/components/filament-print-profiles-modal";
import { AddActionsModal } from "@/components/add-actions-modal";
import { defaultLanguage, formatNumber, translate, type MessageKey } from "@/lib/i18n";
import { ModalFrame } from "@/components/modal-frame";
import { MobileNavigation } from "@/components/mobile-navigation";
import { AppNavigation, type WorkspaceSection } from "@/components/app-navigation";
import { SuppliesModal } from "@/components/supplies-modal";
import { normalizeSupply, type Supply, type SupplyMovement, type SupplySaveValues } from "@/lib/supplies";
import { WorkspaceDashboard, ProductionOverview } from "@/components/workspace-dashboard";
import { ProperSignature, ProperWordmark } from "@/components/proper-brand";
import { brand } from "@/lib/brand";
import {
  MissingPurchaseModal,
  type MissingPurchaseValues
} from "@/components/missing-purchase-modal";
import { ProfilePanel, type ProfileValues, type ProfileView } from "@/components/profile-panel";
import type { PrinterValues } from "@/components/printer-manager";
import { TesterFirstVisit } from "@/components/tester-first-visit";
import {
  ProjectsModal,
  type ProductionRunValues,
  type ProjectCreateValues
} from "@/components/projects-modal";
import { QuotationModal } from "@/components/quotation-modal";
import { listQuotationVersions, saveQuotation } from "@/lib/quotations-client";
import { canonicalPayload, classifyOrderFailure, type PurchaseOrderOutcome } from "@/lib/purchase-order-groups";
import {
  PurchaseOrdersModal,
  newOrderPurchase,
  type NewOrderRoll,
  type PendingPurchaseOrderSummary,
  type PurchaseOrderValues
} from "@/components/purchase-orders-modal";
import {
  PurchaseCorrectionModal,
  type PurchaseCorrectionValues
} from "@/components/purchase-correction-modal";
import { RollEditModal, type EditableRollValues } from "@/components/roll-edit-modal";
import { RollBalanceModal, type BalanceOutcome } from "@/components/roll-balance-modal";
import { RollMovements } from "@/components/roll-movements";
import { ConsumptionModal, type ConsumptionOutcome } from "@/components/consumption-modal";
import { consumptionValues, pendingConsumptionKey, parsePendingConsumption, sameConsumption, type ConsumptionPayload, type PendingConsumption, type ProjectFit } from "@/lib/consumption";
import { isBalanceConflict, pendingBalanceKey, parsePendingBalance, rollShortCode, samePayload, type BalanceMode, type BalancePayload, type PendingBalance } from "@/lib/roll-balance";
import { buildRollMovements, movementTotals } from "@/lib/roll-movements";
import { groupReplenishment, linkedProjects, profileKey, type ProfileGroup } from "@/lib/replenishment";
import { demoLogs, demoRolls } from "@/lib/demo-data";
import {
  getAuthRedirectUrl,
  getSupabaseClient,
  getSupabaseConfigStatus,
  initializeSupabaseClient
} from "@/lib/supabase";
import type {
  ConsumptionLog,
  FilamentRoll,
  InventoryBalanceRow,
  PackageType,
  PrintProject,
  PrinterProfile,
  ProductionRun,
  ProductionRunComponent,
  ProductionRunCost,
  ProductionRunFilament,
  ProjectComponent,
  ProjectFilamentRequirement,
  PurchaseCorrection,
  PurchaseOrder,
  PurchaseOrderItem,
  PurchaseOrderPayment,
  PurchaseRecord,
  RollDraft,
  RollStatus,
  Spool,
  SpoolType,
  UserProfile,
  WeighingEvent,
  Supplier
} from "@/lib/types";

const LOCAL_ROLLS_KEY = "filament-vault-rolls";
const LOCAL_LOGS_KEY = "filament-vault-logs";
const LOCAL_SPOOLS_KEY = "spool-vault-spools";
const LOCAL_PURCHASES_KEY = "spool-vault-purchases";
const LOCAL_PURCHASE_CORRECTIONS_KEY = "spool-vault-purchase-corrections";
const LOCAL_PURCHASE_ORDERS_KEY = "spool-vault-purchase-orders";
const LOCAL_PURCHASE_ORDER_ITEMS_KEY = "spool-vault-purchase-order-items";
const LOCAL_PURCHASE_ORDER_PAYMENTS_KEY = "spool-vault-purchase-order-payments";
const LOCAL_PROFILE_KEY = "spool-vault-user-profile";
const LOCAL_WEIGHINGS_KEY = "spool-vault-weighings";
const LOCAL_PROJECTS_KEY = "spool-vault-projects";
const LOCAL_PROJECT_REQUIREMENTS_KEY = "spool-vault-project-requirements";
const LOCAL_PROJECT_COMPONENTS_KEY = "spool-vault-project-components";
const LOCAL_PRODUCTION_RUNS_KEY = "spool-vault-production-runs";
const LOCAL_RUN_FILAMENTS_KEY = "spool-vault-run-filaments";
const LOCAL_RUN_COMPONENTS_KEY = "spool-vault-run-components";
const LOCAL_RUN_COSTS_KEY = "spool-vault-run-costs";
const LOCAL_PRINTERS_KEY = "spool-vault-printers";
const AUTH_REQUEST_TIMEOUT_MS = 15000;
const WEIGHT_DELTA_EPSILON_G = 0.01;

type DataMode = "authenticated" | "demo" | "local" | "error";
type InventoryLevel = "available" | "low" | "almost_empty" | "residual" | "empty" | "archived";
type SpoolMutationResult = { roll: FilamentRoll | null; spool: Spool };
type AtomicRollCreationResult = {
  roll: FilamentRoll;
  supplier: Supplier | null;
  purchase: PurchaseRecord | null;
  replayed: boolean;
};
type ConsumptionMutationResult = {
  roll: FilamentRoll;
  log: ConsumptionLog;
  replayed: boolean;
};
type SpoolWriteResult = { spool: Spool; replayed: boolean };
type WeightMutationResult = { roll: FilamentRoll; event: WeighingEvent; replayed: boolean };
type RollUpdateResult = { roll: FilamentRoll; replayed: boolean };
type PurchaseCorrectionResult = {
  correction: PurchaseCorrection;
  roll: FilamentRoll | null;
  supplier?: Supplier;
  replayed: boolean;
};
type MissingPurchaseResult = {
  purchase: PurchaseRecord;
  roll: FilamentRoll;
  supplier: Supplier;
  replayed: boolean;
};
type PurchaseOrderMutationResult = {
  rolls?: FilamentRoll[];
  purchases?: PurchaseRecord[];
  suppliers?: Supplier[];
  order: PurchaseOrder;
  items: PurchaseOrderItem[];
  payment: PurchaseOrderPayment | null;
  replayed: boolean;
};
type ProjectMutationResult = {
  project: PrintProject;
  requirements: ProjectFilamentRequirement[];
  components: ProjectComponent[];
  replayed: boolean;
};
type ProductionRunMutationResult = {
  supplies: Supply[];
  supply_movements: SupplyMovement[];
  run: ProductionRun;
  filaments: ProductionRunFilament[];
  components: ProductionRunComponent[];
  costs: ProductionRunCost;
  rolls: FilamentRoll[];
  logs: ConsumptionLog[];
  replayed: boolean;
};
type PrinterMutationResult = { printer: PrinterProfile; replayed: boolean };
type PurchaseView = {
  original: PurchaseRecord;
  effective: PurchaseRecord;
  latestCorrection: PurchaseCorrection | null;
  correctionCount: number;
};
// SIP-01a: the exact operation sent to create_purchase_order_v3 is kept per
// user before sending, so a lost response survives closing the modal, reloading
// or switching accounts. Same request_id + payload replays; never a new order.
type PendingPurchaseOrder = { id: string; values: PurchaseOrderValues };
const pendingPurchaseOrderKey = (userId: string) => `proper-purchase-order-pending:${userId}`;
function readPendingPurchaseOrder(userId: string): PendingPurchaseOrder | null {
  if (!userId || typeof window === "undefined") return null;
  try {
    const item = JSON.parse(window.sessionStorage.getItem(pendingPurchaseOrderKey(userId)) ?? "null");
    return typeof item?.id === "string" && item?.values && Array.isArray(item.values.new_rolls) ? item : null;
  } catch { return null; }
}
function summarizePendingPurchaseOrder(pending: PendingPurchaseOrder | null, purchases: PurchaseRecord[]): PendingPurchaseOrderSummary | null {
  if (!pending) return null;
  const { values } = pending;
  const existing = values.purchase_ids.reduce((sum, id) => sum + Number(purchases.find((purchase) => purchase.id === id)?.total_price ?? 0), 0);
  const added = values.new_rolls.reduce((sum, line) => sum + Math.round(Number(line.total_price || 0) * 100), 0) / 100;
  return { rolls: values.new_rolls.length + values.purchase_ids.length, supplier: values.supplier_name, currency: values.currency, subtotal: existing + added };
}

function filamentPurchaseKey(filament: Pick<PurchaseRecord, "brand" | "material" | "product_line" | "color_name">) {
  return JSON.stringify([filament.brand, filament.material, filament.product_line, filament.color_name]
    .map((value) => (value ?? "").normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase()));
}

function PurchasePriceHistory({ views, currentRollId, onCorrect }: {
  views: PurchaseView[];
  currentRollId?: string;
  onCorrect?: (id: string) => void;
}) {
  return (
    <div className="history-list">
      {views.map(({ original, effective, latestCorrection, correctionCount }) => (
        <article key={original.id} className={latestCorrection ? "corrected" : ""}>
          <span className="mini-swatch" style={{ backgroundColor: original.color_hex }} />
          <div className="history-copy">
            <strong>{effective.brand} · {effective.product_line} · {effective.color_name}</strong>
            <span>{effective.supplier_name} · {effective.purchased_at} · {effective.package_type === "spooled" ? "Con spool" : "Refill"}</span>
            {currentRollId && <span>{Number(effective.quantity_g).toLocaleString("es-CR")} g{original.roll_id === currentRollId ? " · Este rollo" : ""}</span>}
            {latestCorrection && (
              <small className="correction-badge" title={latestCorrection.reason}>
                Corregida · {correctionCount} revisión{correctionCount === 1 ? "" : "es"}
              </small>
            )}
          </div>
          <div className="history-actions">
            <div className="history-price">
              <strong>{effective.currency} {Number(effective.total_price).toLocaleString("es-CR")}</strong>
              {Number(effective.quantity_g) > 0 && (
                <span>{effective.currency} {(Number(effective.filament_cost) / Number(effective.quantity_g)).toLocaleString("es-CR")} / g</span>
              )}
            </div>
            {onCorrect && (
              <button type="button" onClick={() => onCorrect(original.id)}>
                <Pencil size={15} aria-hidden="true" />
                Corregir
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}

type RollDetailTab = "summary" | "identity" | "costs" | "movements" | "labels";
const ROLL_DETAIL_TABS: readonly RollDetailTab[] = ["summary", "identity", "costs", "movements", "labels"];

const brandOptions = ["Bambu Lab", "Pritonic", "Genérico", "Creality", "Polymaker", "eSUN", "Elegoo"];
const materialOptions = ["PLA", "PETG", "ABS", "ASA", "TPU", "PA", "PC", "Resina"];
const lineOptionsByMaterial: Record<string, string[]> = {
  PLA: [
    "PLA Basic",
    "PLA Pro",
    "PLA Matte",
    "PLA Silk+",
    "PLA Silk Multicolor",
    "PLA Sparkle",
    "PLA Marble",
    "PLA Metal",
    "PLA Glow",
    "PLA Tough+",
    "PLA Translucent",
    "PLA-CF",
    "PLA Wood"
  ],
  PETG: ["PETG Basic", "PETG Translucent"],
  ABS: ["ABS"],
  ASA: ["ASA"],
  TPU: ["TPU 95A"],
  PA: ["PA"],
  PC: ["PC"],
  Resina: ["Resina estándar"]
};
const supplierOptions = ["Maker Store", "Pritonic", "Bambu Lab", "Otro"];
const colorPresets = [
  "#f7f4e8",
  "#17211d",
  "#ef4444",
  "#f97316",
  "#eab308",
  "#22c55e",
  "#06b6d4",
  "#2563eb",
  "#7c3aed",
  "#ec4899",
  "#9ca3af",
  "#92400e"
];
const statusLabels: Record<RollStatus, string> = {
  new: "Nuevo",
  open: "Abierto",
  low: "Bajo",
  empty: "Agotado",
  archived: "Archivado"
};
const inventoryLevelLabels: Record<InventoryLevel, string> = {
  available: "Disponible",
  low: "Bajo",
  almost_empty: "Casi agotado",
  residual: "Residual",
  empty: "Agotado",
  archived: "Archivado"
};
const spoolMaterialKeys = {
  "Plástico reutilizable": "spools.plastic",
  Cartón: "spools.cardboard",
  Otro: "spools.other"
} as const;
const spoolMaterials = Object.keys(spoolMaterialKeys);
type SpoolNote = {
  key: Extract<MessageKey, `spools.${string}`>;
  code?: string;
  detail?: string;
  fallback?: "spools.emptyResponse" | "spools.unexpectedError";
};
const fallbackSpoolTypes: SpoolType[] = [
  {
    id: "local-bambu-reusable",
    user_id: null,
    manufacturer: "Bambu Lab",
    name: "Reusable Spool",
    material: "Plástico reutilizable",
    spool_weight_g: 213,
    insert_weight_g: 41,
    total_tare_g: 254,
    photo_url: null,
    notes: "213 g de spool + 41 g de cartón/RFID/NFC",
    weight_source: "Medición física real",
    tare_confidence: "verified",
    is_active: true
  },
  {
    id: "local-pritonic-plastic",
    user_id: null,
    manufacturer: "Pritonic",
    name: "Spool plástico",
    material: "Plástico",
    spool_weight_g: null,
    insert_weight_g: null,
    total_tare_g: 250,
    photo_url: null,
    notes: "Pendiente de medición física individual",
    weight_source: "Referencia provisional",
    tare_confidence: "estimated",
    is_active: true
  },
  {
    id: "local-pritonic-cardboard",
    user_id: null,
    manufacturer: "Pritonic",
    name: "Spool cartón",
    material: "Cartón",
    spool_weight_g: null,
    insert_weight_g: null,
    total_tare_g: 170,
    photo_url: null,
    notes: "Pendiente de medición física individual",
    weight_source: "Referencia provisional",
    tare_confidence: "estimated",
    is_active: true
  }
];

const initialDraft: RollDraft = {
  brand: "Bambu Lab",
  product_line: "PLA Basic",
  material: "PLA",
  color_name: "",
  color_hex: "#22c55e",
  initial_weight_g: 1000,
  low_threshold_g: 200,
  location: "Gaveta seca",
  purchase_date: "",
  price_amount: null,
  currency: "CRC",
  supplier_name: "Maker Store",
  package_type: "refill",
  spool_cost_amount: 0,
  filament_cost_amount: null,
  drying_notes: "",
  photo_url: "",
  purchase_url: ""
};

function defaultUserProfile(userId = "local", email = ""): UserProfile {
  return {
    user_id: userId,
    display_name: null,
    base_currency: "CRC",
    billing_name: null,
    billing_tax_id: null,
    billing_email: email || null,
    billing_address: null,
    production_cost_currency: "CRC",
    electricity_price_per_kwh: null,
    printer_average_power_w: null,
    machine_cost_per_hour: 0,
    labor_cost_per_hour: 0,
    membership_status: "early_access"
  };
}

function normalizeUserProfile(profile: UserProfile | null, userId = "local", email = "") {
  const fallback = defaultUserProfile(userId, email);
  if (!profile) return fallback;
  return {
    ...fallback,
    ...profile,
    production_cost_currency: profile.production_cost_currency || profile.base_currency || fallback.production_cost_currency,
    electricity_price_per_kwh: profile.electricity_price_per_kwh == null ? null : Number(profile.electricity_price_per_kwh),
    printer_average_power_w: profile.printer_average_power_w == null ? null : Number(profile.printer_average_power_w),
    machine_cost_per_hour: Number(profile.machine_cost_per_hour ?? 0),
    labor_cost_per_hour: Number(profile.labor_cost_per_hour ?? 0)
  } satisfies UserProfile;
}

function normalizeProductionRunCost(cost: ProductionRunCost): ProductionRunCost {
  return {
    ...cost,
    actual_labor_minutes: cost.actual_labor_minutes == null ? null : Number(cost.actual_labor_minutes),
    electricity_price_per_kwh: cost.electricity_price_per_kwh == null ? null : Number(cost.electricity_price_per_kwh),
    printer_average_power_w: cost.printer_average_power_w == null ? null : Number(cost.printer_average_power_w),
    machine_cost_per_hour: Number(cost.machine_cost_per_hour),
    labor_cost_per_hour: Number(cost.labor_cost_per_hour),
    electricity_cost_amount: cost.electricity_cost_amount == null ? null : Number(cost.electricity_cost_amount),
    machine_cost_amount: cost.machine_cost_amount == null ? null : Number(cost.machine_cost_amount),
    labor_cost_amount: cost.labor_cost_amount == null ? null : Number(cost.labor_cost_amount),
    failure_cost_amount: Number(cost.failure_cost_amount),
    printer_id: cost.printer_id ?? null,
    printer_name: cost.printer_name ?? null,
    printer_manufacturer: cost.printer_manufacturer ?? null,
    printer_model: cost.printer_model ?? null
  };
}

function normalizePrinter(printer: PrinterProfile): PrinterProfile {
  return {
    ...printer,
    last_update_request_id: printer.last_update_request_id ?? null,
    machine_cost_currency: printer.machine_cost_currency ?? null,
    nozzle_diameter_mm: printer.nozzle_diameter_mm == null ? null : Number(printer.nozzle_diameter_mm),
    average_power_w: printer.average_power_w == null ? null : Number(printer.average_power_w),
    machine_cost_per_hour: printer.machine_cost_per_hour == null ? null : Number(printer.machine_cost_per_hour)
  };
}

function parseNumber(value: FormDataEntryValue | null, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function formatMoney(currency: string, value: number) {
  return new Intl.NumberFormat("es-CR", {
    style: "currency",
    currency,
    maximumFractionDigits: currency === "CRC" ? 0 : 2
  }).format(value);
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function withTimeout<T>(promise: Promise<T>, timeoutMessage: string) {
  return new Promise<T>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      reject(new Error(timeoutMessage));
    }, AUTH_REQUEST_TIMEOUT_MS);

    promise
      .then(resolve)
      .catch(reject)
      .finally(() => window.clearTimeout(timeoutId));
  });
}

function payloadForRoll(roll: Pick<FilamentRoll, "id" | "qr_payload">) {
  if (roll.qr_payload) return roll.qr_payload;
  if (typeof window === "undefined") return `filament-roll:${roll.id}`;
  return `${window.location.origin}/?roll=${encodeURIComponent(roll.id)}`;
}

function rollIdFromPayload(payload: string) {
  const cleaned = payload.trim();

  try {
    const url = new URL(cleaned, typeof window === "undefined" ? "https://spool-vault.local" : window.location.origin);
    const rollId = url.searchParams.get("roll");
    if (rollId) return rollId;
  } catch {
    // QR payloads may also be plain text.
  }

  const plainMatch = cleaned.match(/filament-roll:([a-z0-9-]+)/i);
  if (plainMatch?.[1]) return plainMatch[1];

  return cleaned;
}

function payloadMatchesRoll(roll: Pick<FilamentRoll, "id" | "qr_payload">, payload: string) {
  const cleaned = payload.trim();
  const storedPayload = roll.qr_payload?.trim();
  const scannedId = rollIdFromPayload(cleaned);

  return (
    roll.id === scannedId ||
    cleaned.includes(roll.id) ||
    Boolean(storedPayload && (cleaned === storedPayload || cleaned.includes(storedPayload)))
  );
}

function hasManualOpeningBalance(roll: FilamentRoll, weighingCount: number, consumptionCount: number) {
  return (
    weighingCount === 0 &&
    consumptionCount === 0 &&
    Number(roll.initial_weight_g) - Number(roll.available_weight_g) > WEIGHT_DELTA_EPSILON_G
  );
}

async function detectQrPayload(video: HTMLVideoElement, detector: BarcodeDetector | null) {
  if (detector) {
    const barcodes = await detector.detect(video);
    const nativePayload = barcodes[0]?.rawValue;
    if (nativePayload) return nativePayload;
  }

  if (!video.videoWidth || !video.videoHeight) return "";

  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;

  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return "";

  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height);
  const code = jsQR(imageData.data, imageData.width, imageData.height, {
    inversionAttempts: "attemptBoth"
  });

  return code?.data ?? "";
}

function normalizeStatus(available: number, threshold: number, current: RollStatus = "open"): RollStatus {
  if (available <= 0) return "empty";
  if (available <= threshold) return "low";
  if (current === "new") return "new";
  return "open";
}

function statusClass(status: RollStatus) {
  return `status status-${status}`;
}

function inventoryLevelForRoll(roll: FilamentRoll): InventoryLevel {
  if (roll.status === "archived") return "archived";

  const available = Number(roll.available_weight_g);
  const initial = Number(roll.initial_weight_g);
  const remainingPercent = initial > 0 ? (available / initial) * 100 : 0;

  if (available <= 0 || roll.status === "empty") return "empty";
  if (available <= 25 || remainingPercent <= 2.5) return "residual";
  if (available <= 75 || remainingPercent <= 7.5) return "almost_empty";
  if (available <= Number(roll.low_threshold_g) || remainingPercent <= 20 || roll.status === "low") return "low";
  return "available";
}

function inventoryLevelClass(level: InventoryLevel) {
  return `inventory-level inventory-level-${level}`;
}

function shouldReorderRoll(roll: FilamentRoll) {
  const level = inventoryLevelForRoll(roll);
  return level === "low" || level === "almost_empty" || level === "residual" || level === "empty";
}

function readLocal<T>(key: string, fallback: T) {
  if (typeof window === "undefined") return fallback;
  const stored = window.localStorage.getItem(key);
  if (!stored) return fallback;
  try {
    return JSON.parse(stored) as T;
  } catch {
    return fallback;
  }
}

function saveLocal<T>(key: string, value: T) {
  if (typeof window !== "undefined") {
    window.localStorage.setItem(key, JSON.stringify(value));
  }
}

function normalizeRollData(roll: FilamentRoll): FilamentRoll {
  return {
    ...roll,
    supplier_id: roll.supplier_id ?? null,
    package_type: roll.package_type ?? "spooled",
    spool_id: roll.spool_id ?? null,
    spool_cost_amount: Number(roll.spool_cost_amount ?? 0),
    filament_cost_amount: roll.filament_cost_amount ?? null
  };
}

function buildLocalBalanceReport(rolls: FilamentRoll[], spools: Spool[]): InventoryBalanceRow[] {
  return rolls.map((roll) => {
    const initialWeight = Number(roll.initial_weight_g);
    const availableWeight = Number(roll.available_weight_g);
    const filamentCost = roll.filament_cost_amount == null ? null : Number(roll.filament_cost_amount);
    const spool = spools.find((item) => item.id === roll.spool_id);
    return {
      roll_id: roll.id,
      brand: roll.brand,
      material: roll.material,
      product_line: roll.product_line,
      color_name: roll.color_name,
      color_hex: roll.color_hex,
      initial_weight_g: initialWeight,
      available_weight_g: availableWeight,
      remaining_percent: initialWeight > 0 ? Math.round(availableWeight / initialWeight * 10000) / 100 : 0,
      low_threshold_g: Number(roll.low_threshold_g),
      status: roll.status,
      location: roll.location,
      package_type: roll.package_type,
      supplier_name: roll.supplier_name ?? null,
      purchase_date: roll.purchase_date,
      purchase_total: roll.price_amount,
      spool_cost_amount: Number(roll.spool_cost_amount),
      filament_cost_amount: filamentCost,
      currency: roll.currency,
      filament_cost_per_g: filamentCost == null || initialWeight <= 0 ? null : filamentCost / initialWeight,
      remaining_filament_value: filamentCost == null || initialWeight <= 0 ? null : availableWeight / initialWeight * filamentCost,
      cost_status: filamentCost == null ? "incomplete" : "recorded",
      spool_code: spool?.code ?? null,
      spool_tare_weight_g: spool?.tare_weight_g ?? null,
      spool_status: spool?.status ?? null,
      qr_payload: roll.qr_payload,
      nfc_tag_id: roll.nfc_tag_id,
      created_at: roll.created_at,
      updated_at: roll.updated_at
    };
  });
}

function allocateLocalOrderCharge(
  total: number,
  purchases: PurchaseRecord[],
  method: PurchaseOrderValues["allocation_method"],
  manual: PurchaseOrderValues["manual_allocations"],
  field: "shipping" | "other"
) {
  const allocations = new Map<string, number>();
  const subtotal = purchases.reduce((sum, purchase) => sum + Number(purchase.total_price), 0);
  let running = 0;
  purchases.forEach((purchase, index) => {
    let amount = 0;
    if (method === "manual") amount = Number(manual[purchase.id]?.[field] ?? 0);
    else if (index === purchases.length - 1) amount = Math.round((total - running) * 100) / 100;
    else if (method === "by_value" && subtotal > 0) amount = Math.round(total * Number(purchase.total_price) / subtotal * 100) / 100;
    else amount = Math.round(total / purchases.length * 100) / 100;
    running += amount;
    allocations.set(purchase.id, amount);
  });
  return allocations;
}

function buildLocalPurchaseOrder(
  requestId: string,
  values: PurchaseOrderValues,
  purchases: PurchaseRecord[]
): PurchaseOrderMutationResult {
  const orderId = crypto.randomUUID();
  const subtotal = purchases.reduce((sum, purchase) => sum + Number(purchase.total_price), 0);
  const shipping = allocateLocalOrderCharge(values.shipping_amount, purchases, values.allocation_method, values.manual_allocations, "shipping");
  const other = allocateLocalOrderCharge(values.other_charges_amount, purchases, values.allocation_method, values.manual_allocations, "other");
  const order: PurchaseOrder = {
    id: orderId,
    request_id: requestId,
    supplier_id: purchases[0]?.supplier_id ?? null,
    supplier_name: purchases[0]?.supplier_name.trim() || "Sin proveedor",
    purchased_at: values.purchased_at,
    currency: purchases[0]?.currency ?? "CRC",
    subtotal_amount: subtotal,
    shipping_amount: values.shipping_amount,
    other_charges_amount: values.other_charges_amount,
    total_amount: subtotal + values.shipping_amount + values.other_charges_amount,
    allocation_method: values.allocation_method,
    cost_confidence: values.cost_confidence,
    notes: values.notes.trim() || null,
    created_at: new Date().toISOString()
  };
  const items = purchases.map((purchase) => {
    const allocatedShipping = shipping.get(purchase.id) ?? 0;
    const allocatedOther = other.get(purchase.id) ?? 0;
    return {
      id: crypto.randomUUID(),
      order_id: orderId,
      purchase_history_id: purchase.id,
      roll_id: purchase.roll_id,
      brand: purchase.brand,
      material: purchase.material,
      product_line: purchase.product_line,
      color_name: purchase.color_name,
      color_hex: purchase.color_hex,
      package_type: purchase.package_type,
      quantity_g: Number(purchase.quantity_g),
      base_amount: Number(purchase.total_price),
      spool_cost: Number(purchase.spool_cost),
      filament_base_cost: Number(purchase.filament_cost),
      allocated_shipping: allocatedShipping,
      allocated_other_charges: allocatedOther,
      landed_total: Number(purchase.total_price) + allocatedShipping + allocatedOther,
      filament_landed_cost: Number(purchase.filament_cost) + allocatedShipping + allocatedOther,
      currency: purchase.currency,
      cost_confidence: values.cost_confidence,
      created_at: new Date().toISOString()
    } satisfies PurchaseOrderItem;
  });
  const payment = values.paid_amount !== null
    && values.paid_currency
    && values.exchange_rate !== null
    && values.exchange_rate_date
    && values.exchange_rate_kind
    ? {
        order_id: orderId,
        paid_amount: values.paid_amount,
        paid_currency: values.paid_currency,
        exchange_rate: values.exchange_rate,
        exchange_rate_date: values.exchange_rate_date,
        exchange_rate_kind: values.exchange_rate_kind,
        exchange_rate_source: values.exchange_rate_source.trim() || null,
        created_at: new Date().toISOString()
      } satisfies PurchaseOrderPayment
    : null;
  return { order, items, payment, replayed: false };
}

export default function Home() {
  const [rolls, setRolls] = useState<FilamentRoll[]>([]);
  const [logs, setLogs] = useState<ConsumptionLog[]>([]);
  const [spools, setSpools] = useState<Spool[]>([]);
  const [spoolTypes, setSpoolTypes] = useState<SpoolType[]>([]);
  const [weighingEvents, setWeighingEvents] = useState<WeighingEvent[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [purchaseCorrections, setPurchaseCorrections] = useState<PurchaseCorrection[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [purchaseOrderItems, setPurchaseOrderItems] = useState<PurchaseOrderItem[]>([]);
  const [purchaseOrderPayments, setPurchaseOrderPayments] = useState<PurchaseOrderPayment[]>([]);
  const [printers, setPrinters] = useState<PrinterProfile[]>([]);
  const [projects, setProjects] = useState<PrintProject[]>([]);
  const [supplies, setSupplies] = useState<Supply[]>([]);
  const [supplyMovements, setSupplyMovements] = useState<SupplyMovement[]>([]);
  const [showSupplies, setShowSupplies] = useState(false);
  const [projectRequirements, setProjectRequirements] = useState<ProjectFilamentRequirement[]>([]);
  const [projectComponents, setProjectComponents] = useState<ProjectComponent[]>([]);
  const [productionRuns, setProductionRuns] = useState<ProductionRun[]>([]);
  const [productionRunFilaments, setProductionRunFilaments] = useState<ProductionRunFilament[]>([]);
  const [productionRunComponents, setProductionRunComponents] = useState<ProductionRunComponent[]>([]);
  const [productionRunCosts, setProductionRunCosts] = useState<ProductionRunCost[]>([]);
  const [userProfile, setUserProfile] = useState<UserProfile>(() => defaultUserProfile());
  const [selectedId, setSelectedId] = useState<string>("");
  const [query, setQuery] = useState("");
  const [brandFilter, setBrandFilter] = useState("Todos");
  const [materialFilter, setMaterialFilter] = useState("Todos");
  const [lowOnly, setLowOnly] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showAddActions, setShowAddActions] = useState(false);
  const [showWorkspaceMenu, setShowWorkspaceMenu] = useState(false);
  const [workspaceView, setWorkspaceView] = useState<"home" | "inventory" | "production">("home");
  const [profileInitialView, setProfileInitialView] = useState<ProfileView>("home");
  const [spoolView, setSpoolView] = useState<"create" | "assign" | "inventory">("inventory");
  // INV-REC-01a (#101): contextual balance update and the filament details modal.
  const [balanceRollId, setBalanceRollId] = useState("");
  const [balanceMode, setBalanceMode] = useState<BalanceMode>("net");
  const [showRollDetail, setShowRollDetail] = useState(false);
  const [rollDetailTab, setRollDetailTab] = useState<RollDetailTab>("summary");
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [scanActionRollId, setScanActionRollId] = useState("");
  const [editingRollId, setEditingRollId] = useState("");
  const [printProfileRollId, setPrintProfileRollId] = useState("");
  const [correctingPurchaseId, setCorrectingPurchaseId] = useState("");
  const [purchaseHistoryRollId, setPurchaseHistoryRollId] = useState("");
  const [missingPurchaseRollId, setMissingPurchaseRollId] = useState("");
  const [showSpools, setShowSpools] = useState(false);
  const [showReport, setShowReport] = useState(false);
  const [showValueDetails, setShowValueDetails] = useState(false);
  const [showPurchaseOrders, setShowPurchaseOrders] = useState(false);
  const [showProjects, setShowProjects] = useState(false);
  // INV-REPL-01 (#102): profile-level views opened from «Por comprar».
  const [restockView, setRestockView] = useState<{ kind: "history" | "projects"; key: string } | null>(null);
  const [projectFocusId, setProjectFocusId] = useState("");
  const [showBackedRestock, setShowBackedRestock] = useState(false);
  const [reportRows, setReportRows] = useState<InventoryBalanceRow[]>([]);
  const [isLoadingReport, setIsLoadingReport] = useState(false);
  const [reportError, setReportError] = useState("");
  const [editingSpoolId, setEditingSpoolId] = useState("");
  const [showProfile, setShowProfile] = useState(false);
  const [showLogin, setShowLogin] = useState(false);
  const [draft, setDraft] = useState<RollDraft>(initialDraft);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const [syncMessage, setSyncNote] = useState<string | SpoolNote>("Modo demo local");
  const spoolLanguage = defaultLanguage;
  const spoolText = (key: MessageKey, values?: Readonly<Record<string, string | number>>) => translate(spoolLanguage, key, values);
  const spoolAmount = (value: number) => spoolLanguage === "es" ? String(value) : formatNumber(Number(value), spoolLanguage, { maximumFractionDigits: 20 });
  const spoolCost = (currency: string) => spoolLanguage === "es" ? spoolText("spools.cost") : spoolText("spools.costCurrency", { currency });
  const spoolBrand = (brand: string | null) => !brand ? spoolText("spools.noBrand") : brand === "Genérico" ? spoolText("spools.genericBrand") : brand;
  const spoolMaterial = (material: string) => {
    const key = spoolMaterialKeys[material as keyof typeof spoolMaterialKeys];
    return Object.hasOwn(spoolMaterialKeys, material) ? spoolText(key) : material;
  };
  const spoolNoteText = typeof syncMessage === "string" ? syncMessage : spoolText(syncMessage.key, { code: syncMessage.code ?? "" });
  const spoolNoteDetail = typeof syncMessage === "string" ? undefined : syncMessage.detail ?? (syncMessage.fallback ? spoolText(syncMessage.fallback) : undefined);
  const syncNote = spoolNoteDetail === undefined ? spoolNoteText : `${spoolNoteText}: ${spoolNoteDetail}`;
  const [authEmail, setAuthEmail] = useState("");
  const [authNote, setAuthNote] = useState("");
  const [authRedirectUrl, setAuthRedirectUrl] = useState("");
  const [signedInEmail, setSignedInEmail] = useState("");
  const [signedInUserId, setSignedInUserId] = useState("");
  const [authVersion, setAuthVersion] = useState(0);
  const [nfcNote, setNfcNote] = useState("");
  const [qrScanNote, setQrScanNote] = useState("");
  const [manualQrPayload, setManualQrPayload] = useState("");
  const [pendingQrPayload, setPendingQrPayload] = useState("");
  const [newSpoolTypeId, setNewSpoolTypeId] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [dataMode, setDataMode] = useState<DataMode>("demo");
  const [isAddingRoll, setIsAddingRoll] = useState(false);
  const [isUpdatingRoll, setIsUpdatingRoll] = useState(false);
  const [isCorrectingPurchase, setIsCorrectingPurchase] = useState(false);
  const [isAddingMissingPurchase, setIsAddingMissingPurchase] = useState(false);
  // Owner of the order being saved ("local" without a session); the busy state is
  // shown only to that account, never to another one that signs in meanwhile.
  const [savingOrderOwner, setSavingOrderOwner] = useState<string | null>(null);
  const savingOrderOwnerRef = useRef<string | null>(null);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [isSavingProductionRun, setIsSavingProductionRun] = useState(false);
  const [isSavingPrinter, setIsSavingPrinter] = useState(false);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  // CONS-CTX-01 (#103): one consumption modal; a pending attempt per account.
  const [consumeRollId, setConsumeRollId] = useState("");
  const [pendingConsumption, setPendingConsumption] = useState<PendingConsumption | null>(null);
  const [savingConsumptionOwner, setSavingConsumptionOwner] = useState<string | null>(null);
  const savingConsumptionOwnerRef = useRef<string | null>(null);
  const [consumeRun, setConsumeRun] = useState<{ projectId: string; rollId: string; requirementId: string } | null>(null);
  // Owner of the balance being saved and its pending attempt (per account).
  const [savingBalanceOwner, setSavingBalanceOwner] = useState<string | null>(null);
  const savingBalanceOwnerRef = useRef<string | null>(null);
  const [pendingBalance, setPendingBalance] = useState<PendingBalance | null>(null);
  const [isSendingMagicLink, setIsSendingMagicLink] = useState(false);
  const [pendingSpoolAction, setPendingSpoolAction] = useState("");
  const addRollRequestId = useRef<string | null>(null);
  const updateRollRequests = useRef<Record<string, string>>({});
  const purchaseCorrectionRequests = useRef<Record<string, { id: string; fingerprint: string }>>({});
  const missingPurchaseRequests = useRef<Record<string, { id: string; fingerprint: string }>>({});
  const [pendingPurchaseOrder, setPendingPurchaseOrder] = useState<PendingPurchaseOrder | null>(null);
  const [reorderSeed, setReorderSeed] = useState<Partial<NewOrderRoll> | null>(null);
  const activeUserId = useRef("");
  const projectRequest = useRef<{ id: string; projectId: string; fingerprint: string; filePath: string | null } | null>(null);
  const productionRunRequest = useRef<{ id: string; projectId: string; fingerprint: string } | null>(null);
  const printerRequests = useRef<Record<string, { id: string; fingerprint: string }>>({});
  const createSpoolRequestId = useRef<string | null>(null);
  const previousUserId = useRef("");
  const updateSpoolRequests = useRef<Record<string, string>>({});
  const qrVideoRef = useRef<HTMLVideoElement | null>(null);
  const qrStreamRef = useRef<MediaStream | null>(null);
  const qrFrameRef = useRef<number | null>(null);

  const [supabase, setSupabase] = useState(() => getSupabaseClient());
  const [supabaseConfig, setSupabaseConfig] = useState(() => getSupabaseConfigStatus());
  const usingSupabase = Boolean(supabase && signedInEmail);

  useEffect(() => {
    setAuthRedirectUrl(getAuthRedirectUrl());
    setSupabaseConfig(getSupabaseConfigStatus());

    let isActive = true;

    initializeSupabaseClient().then((client) => {
      if (!isActive) return;
      setSupabase(client);
      setSupabaseConfig(getSupabaseConfigStatus());
      setAuthRedirectUrl(getAuthRedirectUrl());
    });

    return () => {
      isActive = false;
    };
  }, []);

  function activateLocalMode() {
    if (!usingSupabase) {
      setDataMode("local");
      setSyncNote("Modo local · estos cambios no están sincronizados");
    }
  }

  useEffect(() => {
    async function loadData() {
      setSupplies([]);
      setSupplyMovements([]);
      if (supabase) {
        const {
          data: { user },
          error: userError
        } = await supabase.auth.getUser();

        const sessionIsSimplyMissing = userError?.name === "AuthSessionMissingError"
          || userError?.message === "Auth session missing!";

        if (userError && !sessionIsSimplyMissing) {
          setRolls([]);
          setLogs([]);
          setSpools([]);
          setSpoolTypes([]);
          setWeighingEvents([]);
          setSuppliers([]);
          setPurchases([]);
          setPurchaseCorrections([]);
          setPurchaseOrders([]);
          setPurchaseOrderItems([]);
          setPurchaseOrderPayments([]);
          setPrinters([]);
          setProjects([]);
          setProjectRequirements([]);
          setProjectComponents([]);
          setProductionRuns([]);
          setProductionRunFilaments([]);
          setProductionRunComponents([]);
          setProductionRunCosts([]);
          setUserProfile(defaultUserProfile());
          setSignedInUserId("");
          setSelectedId("");
          setDataMode("error");
          setSyncNote("No se pudo comprobar la sesión. No se muestran datos demo.");
          setIsLoading(false);
          return;
        }

        if (!user) {
          const hasLocalInventory = window.localStorage.getItem(LOCAL_ROLLS_KEY) !== null;
          const localRolls = readLocal<FilamentRoll[]>(LOCAL_ROLLS_KEY, demoRolls).map(normalizeRollData);
          const localLogs = readLocal<ConsumptionLog[]>(LOCAL_LOGS_KEY, demoLogs);
          const localSpools = readLocal<Spool[]>(LOCAL_SPOOLS_KEY, []);
          const localPurchases = readLocal<PurchaseRecord[]>(LOCAL_PURCHASES_KEY, []);
          const localPurchaseCorrections = readLocal<PurchaseCorrection[]>(LOCAL_PURCHASE_CORRECTIONS_KEY, []);
          const localPurchaseOrders = readLocal<PurchaseOrder[]>(LOCAL_PURCHASE_ORDERS_KEY, []);
          const localPurchaseOrderItems = readLocal<PurchaseOrderItem[]>(LOCAL_PURCHASE_ORDER_ITEMS_KEY, []);
          const localPurchaseOrderPayments = readLocal<PurchaseOrderPayment[]>(LOCAL_PURCHASE_ORDER_PAYMENTS_KEY, []);
          const localPrinters = readLocal<PrinterProfile[]>(LOCAL_PRINTERS_KEY, []).map(normalizePrinter);
          const localProjects = readLocal<PrintProject[]>(LOCAL_PROJECTS_KEY, []);
          const localProjectRequirements = readLocal<ProjectFilamentRequirement[]>(LOCAL_PROJECT_REQUIREMENTS_KEY, []);
          const localProjectComponents = readLocal<ProjectComponent[]>(LOCAL_PROJECT_COMPONENTS_KEY, []);
          const localProductionRuns = readLocal<ProductionRun[]>(LOCAL_PRODUCTION_RUNS_KEY, []);
          const localProductionRunFilaments = readLocal<ProductionRunFilament[]>(LOCAL_RUN_FILAMENTS_KEY, []);
          const localProductionRunComponents = readLocal<ProductionRunComponent[]>(LOCAL_RUN_COMPONENTS_KEY, []);
          const localProductionRunCosts = readLocal<ProductionRunCost[]>(LOCAL_RUN_COSTS_KEY, []);
          const localProfile = readLocal<UserProfile>(LOCAL_PROFILE_KEY, defaultUserProfile());
          const localWeighings = readLocal<WeighingEvent[]>(LOCAL_WEIGHINGS_KEY, []);
          setSignedInEmail("");
          setSignedInUserId("");
          setRolls(localRolls);
          setLogs(localLogs);
          setSpools(localSpools);
          setSpoolTypes(fallbackSpoolTypes);
          setWeighingEvents(localWeighings);
          setPurchases(localPurchases);
          setPurchaseCorrections(localPurchaseCorrections);
          setPurchaseOrders(localPurchaseOrders);
          setPurchaseOrderItems(localPurchaseOrderItems);
          setPurchaseOrderPayments(localPurchaseOrderPayments);
          setPrinters(localPrinters);
          setProjects(localProjects);
          setProjectRequirements(localProjectRequirements);
          setProjectComponents(localProjectComponents);
          setProductionRuns(localProductionRuns);
          setProductionRunFilaments(localProductionRunFilaments);
          setProductionRunComponents(localProductionRunComponents);
          setProductionRunCosts(localProductionRunCosts);
          setUserProfile(normalizeUserProfile(localProfile));
          setSelectedId((current) => localRolls.some((roll) => roll.id === current) ? current : localRolls[0]?.id ?? "");
          setDataMode(hasLocalInventory ? "local" : "demo");
          setSyncNote(
            hasLocalInventory
              ? "Modo local · estos datos no están sincronizados"
              : "Modo demostración · iniciá sesión para ver tu inventario real"
          );
          setIsLoading(false);
          return;
        }

        setSignedInEmail(user.email ?? "Sesión activa");
        setSignedInUserId(user.id);

        const [
          { data: rollData, error: rollError },
          { data: logData, error: logError },
          { data: spoolData, error: spoolError },
          { data: spoolTypeData, error: spoolTypeError },
          { data: weighingData, error: weighingError },
          { data: supplierData, error: supplierError },
          { data: purchaseData, error: purchaseError },
          { data: purchaseCorrectionData, error: purchaseCorrectionError },
          { data: purchaseOrderData, error: purchaseOrderError },
          { data: purchaseOrderItemData, error: purchaseOrderItemError },
          { data: purchaseOrderPaymentData, error: purchaseOrderPaymentError },
          { data: printerData, error: printerError },
          { data: profileData, error: profileError },
          { data: projectData, error: projectError },
          { data: projectRequirementData, error: projectRequirementError },
          { data: projectComponentData, error: projectComponentError },
          { data: productionRunData, error: productionRunError },
          { data: productionRunFilamentData, error: productionRunFilamentError },
          { data: productionRunComponentData, error: productionRunComponentError },
          { data: productionRunCostData, error: productionRunCostError },
          { data: supplyData, error: supplyError },
          { data: supplyMovementData, error: supplyMovementError }
        ] =
          await Promise.all([
            supabase.from("filament_rolls").select("*").order("updated_at", { ascending: false }),
            supabase.from("consumption_logs").select("*").order("consumed_at", { ascending: false }),
            supabase.from("spools").select("*").order("code"),
            supabase.from("spool_types").select("*").eq("is_active", true).order("manufacturer").order("name"),
            supabase.from("weighing_events").select("*").order("measured_at", { ascending: false }),
            supabase.from("suppliers").select("*").order("name"),
            supabase.from("purchase_history").select("*").order("purchased_at", { ascending: false }),
            supabase.from("purchase_corrections").select("*").order("corrected_at", { ascending: false }),
            supabase.from("purchase_orders").select("*").order("purchased_at", { ascending: false }),
            supabase.from("purchase_order_items").select("*").order("created_at", { ascending: false }),
            supabase.from("purchase_order_payments").select("*").order("created_at", { ascending: false }),
            supabase.from("printers").select("*").order("is_active", { ascending: false }).order("name"),
            supabase.from("user_profiles").select("*").maybeSingle(),
            supabase.from("print_projects").select("*").order("created_at", { ascending: false }),
            supabase.from("project_filament_requirements").select("*").order("position"),
            supabase.from("project_components").select("*").order("position"),
            supabase.from("production_runs").select("*").order("produced_at", { ascending: false }),
            supabase.from("production_run_filaments").select("*").order("created_at", { ascending: false }),
            supabase.from("production_run_components").select("*").order("created_at", { ascending: false }),
            supabase.from("production_run_costs").select("*").order("created_at", { ascending: false }),
            supabase.from("supply_stock").select("*").eq("user_id", user.id).order("name"),
            supabase.from("supply_movements").select("*").eq("user_id", user.id).order("created_at", { ascending: false })
          ]);

        if (
          !rollError && !logError && !spoolError && !spoolTypeError && !weighingError
          && !supplierError && !purchaseError && !purchaseCorrectionError
          && !purchaseOrderError && !purchaseOrderItemError && !purchaseOrderPaymentError && !printerError
          && !profileError && !projectError && !projectRequirementError && !projectComponentError
          && !productionRunError && !productionRunFilamentError && !productionRunComponentError && !productionRunCostError
          && !supplyError && !supplyMovementError
          && rollData
        ) {
          const loadedSuppliers = (supplierData ?? []) as Supplier[];
          const loadedRolls = (rollData as FilamentRoll[]).map((roll) => ({
            ...normalizeRollData(roll),
            supplier_name: loadedSuppliers.find((supplier) => supplier.id === roll.supplier_id)?.name ?? null
          }));
          setRolls(loadedRolls);
          setLogs((logData ?? []) as ConsumptionLog[]);
          setSpools((spoolData ?? []) as Spool[]);
          setSpoolTypes((spoolTypeData ?? []) as SpoolType[]);
          setWeighingEvents((weighingData ?? []) as WeighingEvent[]);
          setSuppliers(loadedSuppliers);
          setPurchases((purchaseData ?? []) as PurchaseRecord[]);
          setPurchaseCorrections((purchaseCorrectionData ?? []) as PurchaseCorrection[]);
          setPurchaseOrders((purchaseOrderData ?? []) as PurchaseOrder[]);
          setPurchaseOrderItems((purchaseOrderItemData ?? []) as PurchaseOrderItem[]);
          setPurchaseOrderPayments((purchaseOrderPaymentData ?? []) as PurchaseOrderPayment[]);
          setPrinters(((printerData ?? []) as PrinterProfile[]).map(normalizePrinter));
          setProjects((projectData ?? []) as PrintProject[]);
          setSupplies(((supplyData ?? []) as Supply[]).map(normalizeSupply));
          setSupplyMovements((supplyMovementData ?? []) as SupplyMovement[]);
          setProjectRequirements((projectRequirementData ?? []) as ProjectFilamentRequirement[]);
          setProjectComponents((projectComponentData ?? []) as ProjectComponent[]);
          setProductionRuns((productionRunData ?? []) as ProductionRun[]);
          setProductionRunFilaments((productionRunFilamentData ?? []) as ProductionRunFilament[]);
          setProductionRunComponents((productionRunComponentData ?? []) as ProductionRunComponent[]);
          setProductionRunCosts(((productionRunCostData ?? []) as ProductionRunCost[]).map(normalizeProductionRunCost));
          setUserProfile(normalizeUserProfile(profileData as UserProfile | null, user.id, user.email ?? ""));
          // Keep a deep-linked or chosen roll when it exists in the loaded data (#101).
          setSelectedId((current) => loadedRolls.some((roll) => roll.id === current) ? current : loadedRolls[0]?.id ?? "");
          setDataMode("authenticated");
          setSyncNote("Conectado a Supabase · inventario real");
          setIsLoading(false);
          return;
        }

        setRolls([]);
        setLogs([]);
        setSpools([]);
        setSpoolTypes([]);
        setWeighingEvents([]);
        setSuppliers([]);
        setPurchases([]);
        setPurchaseCorrections([]);
        setPurchaseOrders([]);
        setPurchaseOrderItems([]);
        setPurchaseOrderPayments([]);
        setPrinters([]);
        setProjects([]);
        setProjectRequirements([]);
        setProjectComponents([]);
        setProductionRuns([]);
        setProductionRunFilaments([]);
        setProductionRunComponents([]);
        setProductionRunCosts([]);
        setUserProfile(defaultUserProfile(user.id, user.email ?? ""));
        setSelectedId("");
        setDataMode("error");
        setSyncNote("No se pudo cargar el inventario real. No se muestran datos demo.");
        setIsLoading(false);
        return;
      }

      const hasLocalInventory = window.localStorage.getItem(LOCAL_ROLLS_KEY) !== null;
      const localRolls = readLocal<FilamentRoll[]>(LOCAL_ROLLS_KEY, demoRolls).map(normalizeRollData);
      const localLogs = readLocal<ConsumptionLog[]>(LOCAL_LOGS_KEY, demoLogs);
      const localSpools = readLocal<Spool[]>(LOCAL_SPOOLS_KEY, []);
      const localPurchases = readLocal<PurchaseRecord[]>(LOCAL_PURCHASES_KEY, []);
      const localPurchaseCorrections = readLocal<PurchaseCorrection[]>(LOCAL_PURCHASE_CORRECTIONS_KEY, []);
      const localPurchaseOrders = readLocal<PurchaseOrder[]>(LOCAL_PURCHASE_ORDERS_KEY, []);
      const localPurchaseOrderItems = readLocal<PurchaseOrderItem[]>(LOCAL_PURCHASE_ORDER_ITEMS_KEY, []);
      const localPurchaseOrderPayments = readLocal<PurchaseOrderPayment[]>(LOCAL_PURCHASE_ORDER_PAYMENTS_KEY, []);
      const localPrinters = readLocal<PrinterProfile[]>(LOCAL_PRINTERS_KEY, []).map(normalizePrinter);
      const localProjects = readLocal<PrintProject[]>(LOCAL_PROJECTS_KEY, []);
      const localProjectRequirements = readLocal<ProjectFilamentRequirement[]>(LOCAL_PROJECT_REQUIREMENTS_KEY, []);
      const localProjectComponents = readLocal<ProjectComponent[]>(LOCAL_PROJECT_COMPONENTS_KEY, []);
      const localProductionRuns = readLocal<ProductionRun[]>(LOCAL_PRODUCTION_RUNS_KEY, []);
      const localProductionRunFilaments = readLocal<ProductionRunFilament[]>(LOCAL_RUN_FILAMENTS_KEY, []);
      const localProductionRunComponents = readLocal<ProductionRunComponent[]>(LOCAL_RUN_COMPONENTS_KEY, []);
      const localProductionRunCosts = readLocal<ProductionRunCost[]>(LOCAL_RUN_COSTS_KEY, []);
      const localProfile = readLocal<UserProfile>(LOCAL_PROFILE_KEY, defaultUserProfile());
      const localWeighings = readLocal<WeighingEvent[]>(LOCAL_WEIGHINGS_KEY, []);
      setRolls(localRolls);
      setLogs(localLogs);
      setSpools(localSpools);
      setSpoolTypes(fallbackSpoolTypes);
      setWeighingEvents(localWeighings);
      setPurchases(localPurchases);
      setPurchaseCorrections(localPurchaseCorrections);
      setPurchaseOrders(localPurchaseOrders);
      setPurchaseOrderItems(localPurchaseOrderItems);
      setPurchaseOrderPayments(localPurchaseOrderPayments);
      setPrinters(localPrinters);
      setProjects(localProjects);
      setProjectRequirements(localProjectRequirements);
      setProjectComponents(localProjectComponents);
      setProductionRuns(localProductionRuns);
      setProductionRunFilaments(localProductionRunFilaments);
      setProductionRunComponents(localProductionRunComponents);
      setProductionRunCosts(localProductionRunCosts);
      setUserProfile(normalizeUserProfile(localProfile));
      setSelectedId((current) => localRolls.some((roll) => roll.id === current) ? current : localRolls[0]?.id ?? "");
      setDataMode(hasLocalInventory ? "local" : "demo");
      setSyncNote(
        hasLocalInventory
          ? "Modo local · Supabase no está configurado"
          : "Modo demostración · Supabase no está configurado"
      );
      setIsLoading(false);
    }

    loadData();
  }, [authVersion, supabase]);

  useEffect(() => {
    if (!supabase) return;

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedInEmail(session?.user.email ?? "");
      setSignedInUserId(session?.user.id ?? "");
      if (session?.user) setShowLogin(false);
      setAuthVersion((value) => value + 1);
    });

    return () => subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    // A pending operation belongs to the account that started it: never reuse
    // another account's request ID or show its draft.
    activeUserId.current = signedInUserId;
    setPendingPurchaseOrder(readPendingPurchaseOrder(signedInUserId));
    let balanceAttempt: PendingBalance | null = null;
    try { balanceAttempt = signedInUserId ? parsePendingBalance(window.sessionStorage.getItem(pendingBalanceKey(signedInUserId))) : null; } catch { balanceAttempt = null; }
    setPendingBalance(balanceAttempt);
    let consumptionAttempt: PendingConsumption | null = null;
    try { consumptionAttempt = signedInUserId ? parsePendingConsumption(window.sessionStorage.getItem(pendingConsumptionKey(signedInUserId))) : null; } catch { consumptionAttempt = null; }
    setPendingConsumption(consumptionAttempt);
    // Roll modals belong to the account that opened them (#101). The first
    // sign-in of the page keeps a QR deep link open; any later change closes them.
    if (previousUserId.current && previousUserId.current !== signedInUserId) {
      setConsumeRollId("");
      setConsumeRun(null);
      setBalanceRollId("");
      setShowRollDetail(false);
      setRestockView(null);
    }
    previousUserId.current = signedInUserId;
  }, [signedInUserId]);

  useEffect(() => {
    // The usage was committed before its response was lost: its log was loaded
    // normally, so the pending attempt is resolved (#103).
    if (!pendingConsumption || !signedInUserId || !logs.some((log) => log.request_id === pendingConsumption.id)) return;
    try { window.sessionStorage.removeItem(pendingConsumptionKey(signedInUserId)); } catch { /* storage unavailable */ }
    setPendingConsumption(null);
  }, [logs, pendingConsumption, signedInUserId]);

  useEffect(() => {
    // The adjustment was committed before its response was lost: its weighing
    // event was loaded normally, so the pending attempt is resolved (#101).
    if (!pendingBalance || !signedInUserId || !weighingEvents.some((event) => event.request_id === pendingBalance.id)) return;
    try { window.sessionStorage.removeItem(pendingBalanceKey(signedInUserId)); } catch { /* storage unavailable */ }
    setPendingBalance(null);
  }, [pendingBalance, signedInUserId, weighingEvents]);

  useEffect(() => {
    // The order already exists (e.g. committed before the response was lost):
    // its data was loaded normally, so the pending attempt is resolved.
    if (!pendingPurchaseOrder || !purchaseOrders.some((order) => order.request_id === pendingPurchaseOrder.id)) return;
    try { window.sessionStorage.removeItem(pendingPurchaseOrderKey(signedInUserId)); } catch { /* storage unavailable */ }
    setPendingPurchaseOrder(null);
    setSyncNote("La orden pendiente ya estaba guardada; recuperamos su resultado sin duplicarla.");
  }, [pendingPurchaseOrder, purchaseOrders, signedInUserId]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local" && rolls.length) saveLocal(LOCAL_ROLLS_KEY, rolls);
  }, [dataMode, rolls, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local" && logs.length) saveLocal(LOCAL_LOGS_KEY, logs);
  }, [dataMode, logs, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_SPOOLS_KEY, spools);
  }, [dataMode, spools, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_PURCHASES_KEY, purchases);
  }, [dataMode, purchases, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") {
      saveLocal(LOCAL_PURCHASE_CORRECTIONS_KEY, purchaseCorrections);
    }
  }, [dataMode, purchaseCorrections, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_PURCHASE_ORDERS_KEY, purchaseOrders);
  }, [dataMode, purchaseOrders, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_PURCHASE_ORDER_ITEMS_KEY, purchaseOrderItems);
  }, [dataMode, purchaseOrderItems, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_PURCHASE_ORDER_PAYMENTS_KEY, purchaseOrderPayments);
  }, [dataMode, purchaseOrderPayments, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_PROFILE_KEY, userProfile);
  }, [dataMode, userProfile, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_PRINTERS_KEY, printers);
  }, [dataMode, printers, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_WEIGHINGS_KEY, weighingEvents);
  }, [dataMode, usingSupabase, weighingEvents]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_PROJECTS_KEY, projects);
  }, [dataMode, projects, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_PROJECT_REQUIREMENTS_KEY, projectRequirements);
  }, [dataMode, projectRequirements, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_PROJECT_COMPONENTS_KEY, projectComponents);
  }, [dataMode, projectComponents, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_PRODUCTION_RUNS_KEY, productionRuns);
  }, [dataMode, productionRuns, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_RUN_FILAMENTS_KEY, productionRunFilaments);
  }, [dataMode, productionRunFilaments, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_RUN_COMPONENTS_KEY, productionRunComponents);
  }, [dataMode, productionRunComponents, usingSupabase]);

  useEffect(() => {
    if (!usingSupabase && dataMode === "local") saveLocal(LOCAL_RUN_COSTS_KEY, productionRunCosts);
  }, [dataMode, productionRunCosts, usingSupabase]);

  const printProfileRoll = rolls.find(roll => roll.id === printProfileRollId);
  const hasPrintProfile = Boolean(printProfileRoll);
  const inventoryValue = useInventoryValueSummary(rolls, supplies, dataMode, signedInUserId);
  const hasValueDetails = showValueDetails && dataMode === "authenticated";

  useEffect(() => {
    document.body.style.overflow = hasValueDetails || hasPrintProfile || showAdd || showAddActions || Boolean(balanceRollId) || showRollDetail || Boolean(restockView) || showQrScanner || Boolean(scanActionRollId)
      || showSpools || showReport || showPurchaseOrders || showProjects || showSupplies || showProfile || showWorkspaceMenu
      || Boolean(editingRollId) || Boolean(correctingPurchaseId) || Boolean(missingPurchaseRollId) || Boolean(consumeRollId) ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [
    hasPrintProfile,
    hasValueDetails,
    correctingPurchaseId,
    editingRollId,
    consumeRollId,
    missingPurchaseRollId,
    showAdd,
    showAddActions,
    showWorkspaceMenu,
    showPurchaseOrders,
    showProfile,
    showProjects,
    showSupplies,
    showQrScanner,
    balanceRollId,
    showRollDetail,
    restockView,
    showReport,
    showSpools,
    scanActionRollId
  ]);

  const selectedRoll = rolls.find((roll) => roll.id === selectedId) ?? rolls[0];
  // The details and balance modals open only for an exact roll, never a fallback (#101).
  const detailRoll = rolls.find((roll) => roll.id === selectedId);
  const balanceRoll = rolls.find((roll) => roll.id === balanceRollId);
  const consumeRoll = rolls.find((roll) => roll.id === consumeRollId);
  const pendingBalanceRoll = pendingBalance ? rolls.find((roll) => roll.id === pendingBalance.payload.p_roll_id) : undefined;
  const scanActionRoll = rolls.find((roll) => roll.id === scanActionRollId);
  const editingRoll = rolls.find((roll) => roll.id === editingRollId);
  const purchaseViews = useMemo<PurchaseView[]>(() => purchases.map((purchase) => {
    const relatedCorrections = purchaseCorrections
      .filter((correction) => correction.purchase_id === purchase.id)
      .sort((a, b) => b.corrected_at.localeCompare(a.corrected_at));
    const latestCorrection = relatedCorrections[0] ?? null;
    const effective = latestCorrection
      ? {
          ...purchase,
          supplier_id: latestCorrection.supplier_id,
          supplier_name: latestCorrection.supplier_name,
          purchased_at: latestCorrection.purchased_at,
          package_type: latestCorrection.package_type,
          total_price: Number(latestCorrection.total_price),
          spool_cost: Number(latestCorrection.spool_cost),
          filament_cost: Number(latestCorrection.filament_cost),
          currency: latestCorrection.currency,
          quantity_g: Number(latestCorrection.quantity_g)
        }
      : purchase;

    return {
      original: purchase,
      effective,
      latestCorrection,
      correctionCount: relatedCorrections.length
    };
  }), [purchaseCorrections, purchases]);
  const effectivePurchases = useMemo(
    () => purchaseViews.map((view) => view.effective),
    [purchaseViews]
  );
  const correctingPurchase = purchaseViews.find((view) => view.original.id === correctingPurchaseId);
  const missingPurchaseRoll = rolls.find((roll) => roll.id === missingPurchaseRollId);
  const selectedRollPurchase = purchaseViews.find((view) => view.original.roll_id === selectedRoll?.id);
  const purchaseHistoryRoll = rolls.find((roll) => roll.id === purchaseHistoryRollId);
  const filamentPurchaseViews = useMemo(() => {
    if (!purchaseHistoryRoll) return [];
    const filamentKey = filamentPurchaseKey(purchaseHistoryRoll);
    return purchaseViews
      .filter(({ original }) => original.roll_id === purchaseHistoryRoll.id || filamentPurchaseKey(original) === filamentKey)
      .sort((a, b) => b.effective.purchased_at.localeCompare(a.effective.purchased_at));
  }, [purchaseHistoryRoll, purchaseViews]);
  const selectedSpool = spools.find((spool) => spool.id === selectedRoll?.spool_id);
  const weighingCountByRoll = useMemo(() => {
    const counts = new Map<string, number>();
    weighingEvents.forEach((event) => counts.set(event.roll_id, (counts.get(event.roll_id) ?? 0) + 1));
    return counts;
  }, [weighingEvents]);
  const consumptionCountByRoll = useMemo(() => {
    const counts = new Map<string, number>();
    logs.forEach((log) => counts.set(log.roll_id, (counts.get(log.roll_id) ?? 0) + 1));
    return counts;
  }, [logs]);
  const manualOpeningBalanceRollIds = useMemo(() => new Set(
    rolls
      .filter((roll) => hasManualOpeningBalance(
        roll,
        weighingCountByRoll.get(roll.id) ?? 0,
        consumptionCountByRoll.get(roll.id) ?? 0
      ))
      .map((roll) => roll.id)
  ), [consumptionCountByRoll, rolls, weighingCountByRoll]);
  // One history for the selected roll: production and individual usage from
  // consumption_logs, physical measurements from weighing_events (#101).
  const selectedMovements = useMemo(
    () => selectedRoll ? buildRollMovements([selectedRoll.id], logs, weighingEvents, productionRuns) : [],
    [logs, productionRuns, selectedRoll, weighingEvents]
  );
  const selectedHasManualOpeningBalance = selectedRoll ? manualOpeningBalanceRollIds.has(selectedRoll.id) : false;
  const selectedInventoryLevel = selectedRoll ? inventoryLevelForRoll(selectedRoll) : null;

  // Default tare for the scale: the roll's spool type, else the Bambu reference
  // for Bambu rolls, else the tare stored on its spool. Only active types exist here.
  function balanceDefaults(roll: FilamentRoll) {
    const spool = spools.find((item) => item.id === roll.spool_id);
    const type = spoolTypes.find((item) => item.id === spool?.spool_type_id)
      ?? (roll.brand === "Bambu Lab" ? spoolTypes.find((item) => item.manufacturer === "Bambu Lab") : undefined);
    return {
      spoolTypeId: type?.id ?? "",
      tare: type ? String(type.total_tare_g) : spool?.tare_weight_g ? String(spool.tare_weight_g) : ""
    };
  }

  useEffect(() => {
    if (!selectedRoll) return;

    QRCode.toDataURL(payloadForRoll(selectedRoll), {
      margin: 1,
      scale: 7,
      color: {
        dark: "#1e2b26",
        light: "#fffaf0"
      }
    }).then(setQrDataUrl);
  }, [selectedRoll]);

  useEffect(() => {
    if (!showQrScanner) return;

    let isActive = true;

    async function startQrScanner() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setQrScanNote("Este navegador no permite abrir la cámara desde la app.");
        return;
      }

      try {
        const detector = "BarcodeDetector" in window ? new BarcodeDetector({ formats: ["qr_code"] }) : null;
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: "environment" }
          }
        });

        if (!isActive) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        qrStreamRef.current = stream;

        const video = qrVideoRef.current;
        if (!video) return;

        video.srcObject = stream;
        await video.play();
        setQrScanNote(
          detector
            ? "Apuntá la cámara al QR del rollo."
            : "Apuntá la cámara al QR. Usando lector compatible con iPhone."
        );

        const scanFrame = async () => {
          if (!isActive || !qrVideoRef.current) return;

          try {
            const payload = await detectQrPayload(qrVideoRef.current, detector);

            if (payload && selectRollFromScannedPayload(payload)) {
              return;
            }
          } catch {
            setQrScanNote("No pude leer ese cuadro. Mové un poco el cel o acercá el QR.");
          }

          qrFrameRef.current = window.requestAnimationFrame(scanFrame);
        };

        qrFrameRef.current = window.requestAnimationFrame(scanFrame);
      } catch (error) {
        setQrScanNote(error instanceof Error ? error.message : "No pude abrir la cámara para escanear.");
      }
    }

    startQrScanner();

    return () => {
      isActive = false;
      stopQrScanner();
    };
  }, [showQrScanner, rolls]);

  // INV-REPL-01 (#102): one entry per exact profile, decided on its total.
  const restockGroups = useMemo(() => groupReplenishment(rolls, shouldReorderRoll), [rolls]);
  const restockNeeded = restockGroups.filter((group) => group.need !== "backed");
  const restockBacked = restockGroups.filter((group) => group.need === "backed");

  const dashboard = useMemo(() => {
    const totalWeight = rolls.reduce((sum, roll) => sum + Number(roll.available_weight_g), 0);
    const materials = new Set(rolls.map((roll) => roll.material));

    return {
      rollCount: rolls.length,
      totalWeight,
      restockCount: restockNeeded.length,
      materialCount: materials.size,
      manualOpeningBalanceCount: manualOpeningBalanceRollIds.size
    };
  }, [manualOpeningBalanceRollIds.size, restockNeeded.length, rolls]);

  const filteredRolls = useMemo(() => {
    const cleanQuery = query.trim().toLowerCase();

    return rolls.filter((roll) => {
      const searchable = [
        roll.brand,
        roll.product_line,
        roll.material,
        roll.color_name,
        roll.location,
        roll.drying_notes
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const matchesQuery = !cleanQuery || searchable.includes(cleanQuery);
      const matchesBrand = brandFilter === "Todos" || roll.brand === brandFilter;
      const matchesMaterial = materialFilter === "Todos" || roll.material === materialFilter;
      const matchesLow = !lowOnly || shouldReorderRoll(roll);

      return matchesQuery && matchesBrand && matchesMaterial && matchesLow;
    });
  }, [brandFilter, lowOnly, materialFilter, query, rolls]);

  const restockViewRolls = useMemo(
    () => restockView ? rolls.filter((roll) => profileKey(roll) === restockView.key) : [],
    [restockView, rolls]
  );
  const restockViewMovements = useMemo(
    () => restockView?.kind === "history" ? buildRollMovements(restockViewRolls.map((roll) => roll.id), logs, weighingEvents, productionRuns) : [],
    [logs, productionRuns, restockView, restockViewRolls, weighingEvents]
  );
  const restockViewProjects = useMemo(
    () => restockView?.kind === "projects"
      ? linkedProjects(restockView.key, restockViewRolls.map((roll) => roll.id), projects, projectRequirements, productionRuns, productionRunFilaments, logs)
      : [],
    [productionRunFilaments, productionRuns, projectRequirements, projects, restockView, restockViewRolls]
  );
  const emptySpools = spools.filter((spool) => spool.status === "empty");
  const unassignedRolls = rolls.filter(
    (roll) => !roll.spool_id && roll.status !== "archived" && roll.status !== "empty"
  );

  async function openReport() {
    setShowReport(true);
    setReportError("");
    if (!usingSupabase || !supabase) {
      setReportRows(buildLocalBalanceReport(rolls, spools));
      return;
    }

    setIsLoadingReport(true);
    const { data, error } = await supabase
      .from("filament_balance_report")
      .select("*")
      .order("available_weight_g", { ascending: true });
    setIsLoadingReport(false);
    if (error) {
      setReportRows([]);
      setReportError("No se pudo cargar el reporte. Tu inventario principal no fue modificado.");
      return;
    }
    setReportRows((data ?? []) as InventoryBalanceRow[]);
  }

  async function createPurchaseOrder(values: PurchaseOrderValues): Promise<PurchaseOrderOutcome> {
    const owner = signedInUserId || "local";
    if (savingOrderOwnerRef.current === owner || dataMode === "error") return "uncertain";
    activateLocalMode();
    const selectedPurchases = values.purchase_ids
      .map((id) => effectivePurchases.find((purchase) => purchase.id === id))
      .filter(Boolean) as PurchaseRecord[];
    const newPurchases = values.new_rolls.map((line) => newOrderPurchase(line, values.supplier_name, values.currency, values.purchased_at));
    const allPurchases = [...selectedPurchases, ...newPurchases];
    if (!allPurchases.length || selectedPurchases.length !== values.purchase_ids.length) {
      setSyncNote("Seleccioná al menos una compra para crear la orden.");
      return "rejected";
    }
    const supplierKey = allPurchases[0].supplier_name.trim().toLowerCase();
    const currency = allPurchases[0].currency;
    if (allPurchases.some((purchase) => purchase.supplier_name.trim().toLowerCase() !== supplierKey || purchase.currency !== currency)) {
      setSyncNote("Una orden solo puede agrupar compras del mismo proveedor y moneda.");
      return "rejected";
    }

    savingOrderOwnerRef.current = owner;
    setSavingOrderOwner(owner);
    const ownerId = signedInUserId;
    try {
      if (usingSupabase && supabase) {
        if (!ownerId) {
          setSyncNote("Iniciá sesión de nuevo para guardar la orden.");
          return "rejected";
        }
        // The stored attempt is immutable while its outcome is uncertain: only
        // its original request_id and payload may be sent again, whatever the
        // draft says now. Read it from storage, the single source of truth.
        const stored = readPendingPurchaseOrder(ownerId);
        if (stored && canonicalPayload(stored.values) !== canonicalPayload(values)) {
          setPendingPurchaseOrder(stored);
          setSyncNote("Hay una orden sin confirmar. Reintentala con sus datos originales antes de registrar otra.");
          return "uncertain";
        }
        const attempt: PendingPurchaseOrder = stored ?? { id: crypto.randomUUID(), values };
        if (!stored) {
          try {
            window.sessionStorage.setItem(pendingPurchaseOrderKey(ownerId), JSON.stringify(attempt));
          } catch {
            setSyncNote("No pudimos preparar un reintento seguro en este navegador. No se envió la orden.");
            return "rejected";
          }
        }
        setPendingPurchaseOrder(attempt);
        let response: { data: unknown; error: { code?: string; message?: string } | null; status: number } | null = null;
        try {
          response = await supabase.rpc("create_purchase_order_v3", { p_request_id: attempt.id, p_order: attempt.values });
        } catch { response = null; }
        // The account changed while saving: keep the attempt for its owner and do
        // not show its result, messages or data to the current account.
        if (activeUserId.current !== ownerId) return "uncertain";
        const { data, error, status } = response ?? { data: null, error: null, status: 0 };
        if (error || !data) {
          if (classifyOrderFailure(error, status) === "rejected") {
            try { window.sessionStorage.removeItem(pendingPurchaseOrderKey(ownerId)); } catch { /* storage unavailable */ }
            setPendingPurchaseOrder(null);
            setSyncNote(error?.message ?? "Orden rechazada");
            return "rejected";
          }
          setSyncNote(error?.message ?? "Sin respuesta del servidor.");
          return "uncertain";
        }
        const result = data as PurchaseOrderMutationResult;
        if (!result.order?.id || !Array.isArray(result.items) || !Array.isArray(result.rolls) || !Array.isArray(result.purchases)) {
          setSyncNote("La respuesta de la orden llegó incompleta.");
          return "uncertain";
        }
        const savedRolls = result.rolls.map(normalizeRollData);
        setRolls((current) => [...savedRolls, ...current.filter((roll) => !savedRolls.some((saved) => saved.id === roll.id))]);
        setPurchases((current) => [...result.purchases!, ...current.filter((purchase) => !result.purchases!.some((saved) => saved.id === purchase.id))]);
        if (result.suppliers) setSuppliers((current) => [...result.suppliers!, ...current.filter((supplier) => !result.suppliers!.some((saved) => saved.id === supplier.id))]);
        setPurchaseOrders((current) => [result.order, ...current.filter((order) => order.id !== result.order.id)]);
        setPurchaseOrderItems((current) => [
          ...result.items,
          ...current.filter((item) => !result.items.some((saved) => saved.id === item.id))
        ]);
        if (result.payment) {
          setPurchaseOrderPayments((current) => [
            result.payment as PurchaseOrderPayment,
            ...current.filter((payment) => payment.order_id !== result.payment?.order_id)
          ]);
        }
        try { window.sessionStorage.removeItem(pendingPurchaseOrderKey(ownerId)); } catch { /* storage unavailable */ }
        setPendingPurchaseOrder(null);
        setSyncNote(result.replayed ? "Esta orden ya estaba guardada; recuperamos su resultado." : "Orden y prorrateo guardados correctamente.");
        return "saved";
      }

      const requestId = crypto.randomUUID();
      const localRolls: FilamentRoll[] = values.new_rolls.map((line) => ({
        id: crypto.randomUUID(), brand: line.brand, material: line.material, product_line: line.product_line,
        color_name: line.color_name, color_hex: line.color_hex, initial_weight_g: line.quantity_g,
        available_weight_g: line.quantity_g, low_threshold_g: 200, status: line.quantity_g <= 200 ? "low" : "new",
        location: line.location || null, purchase_date: values.purchased_at, price_amount: Number(line.total_price),
        currency: values.currency, supplier_id: null, supplier_name: values.supplier_name, package_type: line.package_type,
        spool_id: null, spool_cost_amount: line.spool_cost, filament_cost_amount: Number(line.total_price) - line.spool_cost,
        drying_notes: null, photo_url: null, purchase_url: null, nfc_tag_id: null, qr_payload: null
      }));
      const localPurchases = newPurchases.map((purchase, index) => ({ ...purchase, roll_id: localRolls[index].id }));
      const result = buildLocalPurchaseOrder(requestId, values, [...selectedPurchases, ...localPurchases]);
      setRolls((current) => [...localRolls, ...current]);
      setPurchases((current) => [...localPurchases, ...current]);
      setPurchaseOrders((current) => [result.order, ...current]);
      setPurchaseOrderItems((current) => [...result.items, ...current]);
      if (result.payment) setPurchaseOrderPayments((current) => [result.payment as PurchaseOrderPayment, ...current]);
      setSyncNote("Orden guardada en este dispositivo.");
      return "saved";
    } catch (error) {
      if (activeUserId.current !== ownerId) return "uncertain";
      const message = error instanceof Error ? error.message : "error inesperado";
      setSyncNote(message);
      return "uncertain";
    } finally {
      if (savingOrderOwnerRef.current === owner) savingOrderOwnerRef.current = null;
      setSavingOrderOwner((current) => current === owner ? null : current);
    }
  }

  async function retryPendingPurchaseOrder(): Promise<PurchaseOrderOutcome> {
    // Always the stored original, never the current draft.
    const pending = readPendingPurchaseOrder(signedInUserId);
    if (!pending) return "uncertain";
    return createPurchaseOrder(pending.values);
  }

  function discardPendingPurchaseOrder() {
    // Local only: stops tracking the attempt on this device. It does not cancel
    // anything on the server; a committed order still appears after reloading.
    try { window.sessionStorage.removeItem(pendingPurchaseOrderKey(signedInUserId)); } catch { /* storage unavailable */ }
    setPendingPurchaseOrder(null);
  }

  async function saveProfile(values: ProfileValues) {
    if (isSavingProfile) return false;
    setIsSavingProfile(true);

    try {
      if (usingSupabase && supabase) {
        const { data, error } = await supabase.rpc("save_user_profile_v2", {
          p_display_name: values.display_name || null,
          p_base_currency: values.base_currency,
          p_billing_name: values.billing_name || null,
          p_billing_tax_id: values.billing_tax_id || null,
          p_billing_email: values.billing_email || null,
          p_billing_address: values.billing_address || null,
          p_production_cost_currency: values.production_cost_currency,
          p_electricity_price_per_kwh: values.electricity_price_per_kwh === "" ? null : Number(values.electricity_price_per_kwh),
          p_printer_average_power_w: values.printer_average_power_w === "" ? null : Number(values.printer_average_power_w),
          p_machine_cost_per_hour: Number(values.machine_cost_per_hour || 0),
          p_labor_cost_per_hour: Number(values.labor_cost_per_hour || 0)
        });

        if (error || !data) {
          setSyncNote(`No se pudo guardar el perfil: ${error?.message ?? "respuesta vacía"}`);
          return false;
        }

        setUserProfile(normalizeUserProfile(data as UserProfile, signedInUserId, signedInEmail));
        setSyncNote("Perfil, moneda y tarifas productivas guardados.");
        return true;
      }

      const localProfile: UserProfile = {
        ...userProfile,
        user_id: signedInUserId || "local",
        display_name: values.display_name.trim() || null,
        base_currency: values.base_currency,
        billing_name: values.billing_name.trim() || null,
        billing_tax_id: values.billing_tax_id.trim() || null,
        billing_email: values.billing_email.trim() || null,
        billing_address: values.billing_address.trim() || null,
        production_cost_currency: values.production_cost_currency,
        electricity_price_per_kwh: values.electricity_price_per_kwh === "" ? null : Number(values.electricity_price_per_kwh),
        printer_average_power_w: values.printer_average_power_w === "" ? null : Number(values.printer_average_power_w),
        machine_cost_per_hour: Number(values.machine_cost_per_hour || 0),
        labor_cost_per_hour: Number(values.labor_cost_per_hour || 0),
        updated_at: new Date().toISOString()
      };
      setUserProfile(normalizeUserProfile(localProfile));
      setDataMode("local");
      setSyncNote("Perfil guardado en este dispositivo.");
      return true;
    } catch (error) {
      setSyncNote(`No se pudo guardar el perfil: ${error instanceof Error ? error.message : "error inesperado"}`);
      return false;
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function addRoll(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isAddingRoll) return;
    activateLocalMode();

    const form = new FormData(event.currentTarget);
    const initialWeight = parseNumber(form.get("initial_weight_g"), 1000);
    const availableWeight = parseNumber(form.get("available_weight_g"), initialWeight);
    const threshold = parseNumber(form.get("low_threshold_g"), 200);
    const packageType = String(form.get("package_type") || "refill") as PackageType;
    const totalPrice = form.get("price_amount") ? parseNumber(form.get("price_amount")) : null;
    const spoolCost = packageType === "spooled" ? parseNumber(form.get("spool_cost_amount"), 1000) : 0;
    const filamentCost = totalPrice === null ? null : Math.max(0, totalPrice - spoolCost);
    const supplierName = String(form.get("supplier_name") || "Sin proveedor").trim() || "Sin proveedor";
    const scannedQrPayload = pendingQrPayload.trim();

    if (availableWeight < 0 || availableWeight > initialWeight) {
      setSyncNote("El peso disponible debe estar entre cero y el peso inicial.");
      return;
    }

    if (totalPrice !== null && spoolCost > totalPrice) {
      setSyncNote("El precio total debe cubrir el costo del spool.");
      return;
    }

    const newRoll: FilamentRoll = {
      id: crypto.randomUUID(),
      brand: String(form.get("brand") || "Bambu Lab"),
      product_line: String(form.get("product_line") || "Genérico"),
      material: String(form.get("material") || "PLA"),
      color_name: String(form.get("color_name") || "Sin nombre"),
      color_hex: String(form.get("color_hex") || "#999999"),
      initial_weight_g: initialWeight,
      available_weight_g: availableWeight,
      low_threshold_g: threshold,
      status: normalizeStatus(availableWeight, threshold, availableWeight < initialWeight ? "open" : "new"),
      location: String(form.get("location") || ""),
      purchase_date: String(form.get("purchase_date") || ""),
      price_amount: totalPrice,
      currency: String(form.get("currency") || "CRC"),
      supplier_id: null,
      supplier_name: supplierName,
      package_type: packageType,
      spool_id: null,
      spool_cost_amount: spoolCost,
      filament_cost_amount: filamentCost,
      drying_notes: String(form.get("drying_notes") || ""),
      photo_url: String(form.get("photo_url") || ""),
      purchase_url: String(form.get("purchase_url") || ""),
      nfc_tag_id: null,
      qr_payload: scannedQrPayload || null
    };

    setIsAddingRoll(true);

    try {
      if (usingSupabase && supabase) {
        const requestId = addRollRequestId.current ?? crypto.randomUUID();
        addRollRequestId.current = requestId;

        const { data, error } = await supabase.rpc("create_roll_with_purchase", {
          p_request_id: requestId,
          p_brand: newRoll.brand,
          p_product_line: newRoll.product_line,
          p_material: newRoll.material,
          p_color_name: newRoll.color_name,
          p_color_hex: newRoll.color_hex,
          p_initial_weight_g: newRoll.initial_weight_g,
          p_available_weight_g: newRoll.available_weight_g,
          p_low_threshold_g: newRoll.low_threshold_g,
          p_location: newRoll.location || null,
          p_purchase_date: newRoll.purchase_date || null,
          p_total_price: newRoll.price_amount,
          p_currency: newRoll.currency,
          p_supplier_name: supplierName,
          p_package_type: newRoll.package_type,
          p_spool_cost: newRoll.spool_cost_amount,
          p_drying_notes: newRoll.drying_notes || null,
          p_photo_url: newRoll.photo_url || null,
          p_purchase_url: newRoll.purchase_url || null
        });

        if (error || !data) {
          setSyncNote(
            `No se pudo confirmar el alta. Podés reintentar sin duplicar datos: ${error?.message ?? "respuesta vacía"}`
          );
          return;
        }

        const result = data as AtomicRollCreationResult;
        let savedRoll = normalizeRollData(result.roll);
        let tagErrorMessage = "";

        if (scannedQrPayload) {
          const { data: taggedRoll, error: tagError } = await supabase
            .from("filament_rolls")
            .update({ qr_payload: scannedQrPayload })
            .eq("id", savedRoll.id)
            .select("*")
            .single();

          if (tagError) {
            tagErrorMessage = `Rollo guardado, pero no pude vincular la etiqueta QR: ${tagError.message}`;
          } else if (taggedRoll) {
            savedRoll = normalizeRollData(taggedRoll as FilamentRoll);
          }
        }

        setRolls((current) => [savedRoll, ...current.filter((roll) => roll.id !== savedRoll.id)]);
        setSelectedId(savedRoll.id);

        if (result.supplier) {
          setSuppliers((current) =>
            [result.supplier as Supplier, ...current.filter((supplier) => supplier.id !== result.supplier?.id)]
              .sort((a, b) => a.name.localeCompare(b.name))
          );
        }

        if (result.purchase) {
          setPurchases((current) => [
            result.purchase as PurchaseRecord,
            ...current.filter((purchase) => purchase.id !== result.purchase?.id)
          ]);
        }

        setSyncNote(
          tagErrorMessage ||
          (result.replayed
            ? "Esta operación ya estaba guardada; recuperamos el rollo y su compra."
            : scannedQrPayload
              ? "Rollo, proveedor, compra y etiqueta QR guardados correctamente."
              : "Rollo, proveedor y compra guardados correctamente.")
        );
        addRollRequestId.current = null;
      } else {
        setRolls((current) => [newRoll, ...current]);
        setSelectedId(newRoll.id);
        if (totalPrice !== null) {
          setPurchases((current) => [
            {
              id: crypto.randomUUID(),
              roll_id: newRoll.id,
              supplier_id: null,
              supplier_name: supplierName,
              brand: newRoll.brand,
              material: newRoll.material,
              product_line: newRoll.product_line,
              color_name: newRoll.color_name,
              color_hex: newRoll.color_hex,
              purchased_at: newRoll.purchase_date || todayIso(),
              package_type: packageType,
              total_price: totalPrice,
              spool_cost: spoolCost,
              filament_cost: filamentCost ?? totalPrice,
              currency: newRoll.currency,
              quantity_g: initialWeight
            },
            ...current
          ]);
        }
        setSyncNote(scannedQrPayload ? "Rollo y etiqueta QR guardados en el inventario local." : "Rollo guardado en el inventario local.");
      }

      setDraft(initialDraft);
      setPendingQrPayload("");
      setShowAdd(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "error inesperado";
      setSyncNote(`No se pudo confirmar el alta. Podés reintentar sin duplicar datos: ${message}`);
    } finally {
      setIsAddingRoll(false);
    }
  }

  async function updateRoll(values: EditableRollValues) {
    const roll = rolls.find((item) => item.id === editingRollId);
    if (!roll || isUpdatingRoll) return;
    activateLocalMode();

    if (values.initial_weight_g < Number(roll.available_weight_g)) {
      setSyncNote(`El peso inicial no puede ser menor a los ${roll.available_weight_g} g disponibles.`);
      return;
    }
    if (values.low_threshold_g < 0 || values.low_threshold_g > values.initial_weight_g) {
      setSyncNote("El umbral bajo debe estar entre cero y el peso inicial.");
      return;
    }

    setIsUpdatingRoll(true);
    try {
      if (usingSupabase && supabase) {
        const requestId = updateRollRequests.current[roll.id] ?? crypto.randomUUID();
        updateRollRequests.current[roll.id] = requestId;
        const { data, error } = await supabase.rpc("update_filament_roll", {
          p_request_id: requestId,
          p_roll_id: roll.id,
          p_brand: values.brand,
          p_product_line: values.product_line || null,
          p_material: values.material,
          p_color_name: values.color_name,
          p_color_hex: values.color_hex,
          p_initial_weight_g: values.initial_weight_g,
          p_low_threshold_g: values.low_threshold_g,
          p_location: values.location || null,
          p_drying_notes: values.drying_notes || null,
          p_photo_url: values.photo_url || null,
          p_purchase_url: values.purchase_url || null
        });

        if (error || !data) {
          setSyncNote(
            `No se pudo confirmar la edición. Podés reintentar sin repetirla: ${error?.message ?? "respuesta vacía"}`
          );
          return;
        }

        const result = data as RollUpdateResult;
        const savedRoll = normalizeRollData(result.roll);
        setRolls((current) => current.map((item) => item.id === savedRoll.id ? savedRoll : item));
        setSyncNote(result.replayed
          ? "Esta edición ya estaba guardada; recuperamos su resultado."
          : `Filamento ${savedRoll.color_name} actualizado correctamente.`);
        delete updateRollRequests.current[roll.id];
      } else {
        const nextStatus = roll.status === "archived"
          ? "archived"
          : normalizeStatus(Number(roll.available_weight_g), values.low_threshold_g,
            Number(roll.available_weight_g) < values.initial_weight_g ? "open" : "new");
        setRolls((current) => current.map((item) => item.id === roll.id
          ? { ...item, ...values, product_line: values.product_line || null, status: nextStatus }
          : item));
        setSyncNote(`Filamento ${values.color_name} actualizado en el inventario local.`);
      }

      setEditingRollId("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "error inesperado";
      setSyncNote(`No se pudo confirmar la edición. Podés reintentar sin repetirla: ${message}`);
    } finally {
      setIsUpdatingRoll(false);
    }
  }

  async function correctPurchase(values: PurchaseCorrectionValues) {
    if (!correctingPurchase || isCorrectingPurchase) return;
    activateLocalMode();

    if (!values.supplier_name.trim()) {
      setSyncNote("El proveedor es requerido para corregir la compra.");
      return;
    }
    if (!values.purchased_at) {
      setSyncNote("La fecha de compra es requerida.");
      return;
    }
    if (values.total_price < 0 || values.spool_cost < 0 || values.spool_cost > values.total_price) {
      setSyncNote("El costo del spool debe estar entre cero y el precio total.");
      return;
    }
    if (values.reason.trim().length < 3) {
      setSyncNote("Indicá brevemente por qué se corrige esta compra.");
      return;
    }

    const purchase = correctingPurchase.original;
    const fingerprint = JSON.stringify(values);
    setIsCorrectingPurchase(true);

    try {
      if (usingSupabase && supabase) {
        const pending = purchaseCorrectionRequests.current[purchase.id];
        const request = pending?.fingerprint === fingerprint
          ? pending
          : { id: crypto.randomUUID(), fingerprint };
        purchaseCorrectionRequests.current[purchase.id] = request;

        const { data, error } = await supabase.rpc("correct_purchase", {
          p_request_id: request.id,
          p_purchase_id: purchase.id,
          p_supplier_name: values.supplier_name.trim(),
          p_purchased_at: values.purchased_at,
          p_package_type: values.package_type,
          p_total_price: values.total_price,
          p_spool_cost: values.spool_cost,
          p_currency: values.currency,
          p_reason: values.reason.trim()
        });

        if (error || !data) {
          setSyncNote(
            `No se pudo confirmar la corrección. Podés reintentar sin duplicarla: ${error?.message ?? "respuesta vacía"}`
          );
          return;
        }

        const result = data as PurchaseCorrectionResult;
        const savedCorrection = {
          ...result.correction,
          total_price: Number(result.correction.total_price),
          spool_cost: Number(result.correction.spool_cost),
          filament_cost: Number(result.correction.filament_cost),
          quantity_g: Number(result.correction.quantity_g)
        };
        setPurchaseCorrections((current) => [
          savedCorrection,
          ...current.filter((correction) => correction.id !== savedCorrection.id)
        ]);

        if (result.roll) {
          const savedRoll = normalizeRollData({
            ...result.roll,
            supplier_name: result.supplier?.name ?? values.supplier_name.trim()
          });
          setRolls((current) => current.map((roll) => roll.id === savedRoll.id ? savedRoll : roll));
        }
        if (result.supplier) {
          setSuppliers((current) => [
            result.supplier as Supplier,
            ...current.filter((supplier) => supplier.id !== result.supplier?.id)
          ]);
        }

        setSyncNote(result.replayed
          ? "Esta corrección ya estaba guardada; recuperamos el resultado sin duplicarla."
          : "Compra corregida y costo vigente actualizado en una sola operación.");
        delete purchaseCorrectionRequests.current[purchase.id];
      } else {
        const requestId = crypto.randomUUID();
        const correction: PurchaseCorrection = {
          id: crypto.randomUUID(),
          request_id: requestId,
          purchase_id: purchase.id,
          roll_id: purchase.roll_id,
          supplier_id: null,
          supplier_name: values.supplier_name.trim(),
          purchased_at: values.purchased_at,
          package_type: values.package_type,
          total_price: values.total_price,
          spool_cost: values.spool_cost,
          filament_cost: values.total_price - values.spool_cost,
          currency: values.currency,
          quantity_g: Number(correctingPurchase.effective.quantity_g),
          reason: values.reason.trim(),
          corrected_at: new Date().toISOString()
        };
        setPurchaseCorrections((current) => [correction, ...current]);
        if (purchase.roll_id) {
          setRolls((current) => current.map((roll) => roll.id === purchase.roll_id
            ? {
                ...roll,
                supplier_name: correction.supplier_name,
                supplier_id: correction.supplier_id,
                purchase_date: correction.purchased_at,
                price_amount: correction.total_price,
                currency: correction.currency,
                package_type: correction.package_type,
                spool_cost_amount: correction.spool_cost,
                filament_cost_amount: correction.filament_cost
              }
            : roll));
        }
        setSyncNote("Compra corregida en el inventario local con su registro de auditoría.");
      }

      setCorrectingPurchaseId("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "error inesperado";
      setSyncNote(`No se pudo confirmar la corrección. Podés reintentar sin duplicarla: ${message}`);
    } finally {
      setIsCorrectingPurchase(false);
    }
  }

  async function registerMissingPurchase(values: MissingPurchaseValues) {
    if (!missingPurchaseRoll || isAddingMissingPurchase) return;
    activateLocalMode();

    if (!values.supplier_name.trim()) {
      setSyncNote("El proveedor es requerido para registrar la compra.");
      return;
    }
    if (!values.purchased_at) {
      setSyncNote("La fecha de compra es requerida.");
      return;
    }
    if (values.total_price < 0 || values.spool_cost < 0 || values.spool_cost > values.total_price) {
      setSyncNote("El costo del spool debe estar entre cero y el precio total.");
      return;
    }

    const roll = missingPurchaseRoll;
    const fingerprint = JSON.stringify(values);
    setIsAddingMissingPurchase(true);

    try {
      if (usingSupabase && supabase) {
        const pending = missingPurchaseRequests.current[roll.id];
        const request = pending?.fingerprint === fingerprint
          ? pending
          : { id: crypto.randomUUID(), fingerprint };
        missingPurchaseRequests.current[roll.id] = request;

        const { data, error } = await supabase.rpc("register_missing_purchase", {
          p_request_id: request.id,
          p_roll_id: roll.id,
          p_supplier_name: values.supplier_name.trim(),
          p_purchased_at: values.purchased_at,
          p_package_type: values.package_type,
          p_total_price: values.total_price,
          p_spool_cost: values.spool_cost,
          p_currency: values.currency
        });

        if (error || !data) {
          setSyncNote(
            `No se pudo confirmar la compra faltante. Podés reintentar sin duplicarla: ${error?.message ?? "respuesta vacía"}`
          );
          return;
        }

        const result = data as MissingPurchaseResult;
        const savedPurchase = {
          ...result.purchase,
          total_price: Number(result.purchase.total_price),
          spool_cost: Number(result.purchase.spool_cost),
          filament_cost: Number(result.purchase.filament_cost),
          quantity_g: Number(result.purchase.quantity_g)
        };
        const savedRoll = normalizeRollData({
          ...result.roll,
          supplier_name: result.supplier.name
        });

        setPurchases((current) => [
          savedPurchase,
          ...current.filter((purchase) => purchase.id !== savedPurchase.id)
        ]);
        setRolls((current) => current.map((item) => item.id === savedRoll.id ? savedRoll : item));
        setSuppliers((current) => [
          result.supplier,
          ...current.filter((supplier) => supplier.id !== result.supplier.id)
        ].sort((a, b) => a.name.localeCompare(b.name)));
        setSyncNote(result.replayed
          ? "Esta compra ya estaba guardada; recuperamos el resultado sin duplicarla."
          : "Compra faltante registrada y costo vigente actualizado en una sola operación.");
        delete missingPurchaseRequests.current[roll.id];
      } else {
        const purchase: PurchaseRecord = {
          id: crypto.randomUUID(),
          roll_id: roll.id,
          supplier_id: null,
          supplier_name: values.supplier_name.trim(),
          brand: roll.brand,
          material: roll.material,
          product_line: roll.product_line,
          color_name: roll.color_name,
          color_hex: roll.color_hex,
          purchased_at: values.purchased_at,
          package_type: values.package_type,
          total_price: values.total_price,
          spool_cost: values.spool_cost,
          filament_cost: values.total_price - values.spool_cost,
          currency: values.currency,
          quantity_g: Number(roll.initial_weight_g)
        };
        setPurchases((current) => [purchase, ...current]);
        setRolls((current) => current.map((item) => item.id === roll.id
          ? {
              ...item,
              supplier_id: null,
              supplier_name: purchase.supplier_name,
              purchase_date: purchase.purchased_at,
              price_amount: purchase.total_price,
              currency: purchase.currency,
              package_type: purchase.package_type,
              spool_cost_amount: purchase.spool_cost,
              filament_cost_amount: purchase.filament_cost
            }
          : item));
        setSyncNote("Compra faltante registrada en el inventario local.");
      }

      setMissingPurchaseRollId("");
    } catch (error) {
      const message = error instanceof Error ? error.message : "error inesperado";
      setSyncNote(`No se pudo confirmar la compra faltante. Podés reintentar sin duplicarla: ${message}`);
    } finally {
      setIsAddingMissingPurchase(false);
    }
  }

  async function saveSupply(values: SupplySaveValues, requestId: string): Promise<{error: string; uncertain: boolean}> {
    if (!usingSupabase || !supabase || dataMode !== "authenticated") return {error:"Iniciá sesión para guardar insumos.",uncertain:false};
    try {
      const {data,error}=await supabase.rpc(values.kind === "catalog" ? "create_supply" : "record_supply_movement",{p_request_id:requestId,p_values:values});
      if(error || !data) return {error:`No se confirmó ${values.kind === "catalog" ? "la ficha" : "el movimiento"}: ${error?.message ?? "respuesta vacía"}`,uncertain:!error?.code || !/^(22|23|P0001)/.test(error.code)};
      const result=data as {supply:Supply;movements:SupplyMovement[]};
      const saved=normalizeSupply(result.supply);
      setSupplies(current=>[saved,...current.filter(s=>s.id!==saved.id)]);
      setSupplyMovements(current=>[...result.movements,...current.filter(m=>m.supply_id!==saved.id)]);
      return {error:"",uncertain:false};
    } catch { return {error:"No pudimos confirmar la respuesta. Reintentá la misma operación sin duplicarla.",uncertain:true}; }
  }

  async function createProject(values: ProjectCreateValues, file: File | null) {
    if (isSavingProject) return false;
    activateLocalMode();

    const extension = file?.name.split(".").pop()?.toLowerCase() ?? "";
    if (file && !["stl", "3mf"].includes(extension)) {
      setSyncNote("El archivo del proyecto debe ser STL o 3MF.");
      return false;
    }
    if (file && file.size > 50 * 1024 * 1024) {
      setSyncNote("El archivo del proyecto no puede superar 50 MB.");
      return false;
    }
    if (!values.requirements.length) {
      setSyncNote("Agregá al menos un filamento a la receta.");
      return false;
    }

    const fingerprint = JSON.stringify({
      ...values,
      file: file ? { name: file.name, size: file.size, type: file.type } : null
    });
    setIsSavingProject(true);

    try {
      if (!usingSupabase && values.components.some(item => item.supply_id)) throw new Error("Iniciá sesión para vincular existencias de insumos.");
      if (usingSupabase && supabase) {
        const pending = projectRequest.current;
        const request = pending?.fingerprint === fingerprint
          ? pending
          : {
              id: crypto.randomUUID(),
              projectId: crypto.randomUUID(),
              fingerprint,
              filePath: null
            };
        projectRequest.current = request;

        let filePath = request.filePath;
        if (file && signedInUserId) {
          filePath = `${signedInUserId}/${request.projectId}/${request.id}.${extension}`;
          const { error: uploadError } = await supabase.storage
            .from("project-files")
            .upload(filePath, file, {
              contentType: file.type || "application/octet-stream",
              upsert: true
            });

          if (uploadError) {
            setSyncNote(`No se pudo guardar el archivo privado: ${uploadError.message}`);
            return false;
          }
          projectRequest.current = { ...request, filePath };
        }

        const { data, error } = await supabase.rpc("create_print_project", {
          p_project_id: request.projectId,
          p_request_id: request.id,
          p_name: values.name,
          p_description: values.description || null,
          p_version: values.version || null,
          p_file_path: filePath,
          p_file_name: file?.name ?? null,
          p_file_size_bytes: file?.size ?? null,
          p_license_name: values.license_name || null,
          p_commercial_use_allowed: values.commercial_use_allowed,
          p_estimated_minutes: values.estimated_minutes,
          p_requirements: values.requirements,
          p_components: values.components
        });

        if (error || !data) {
          setSyncNote(`No se pudo confirmar el proyecto. Podés reintentar sin duplicarlo: ${error?.message ?? "respuesta vacía"}`);
          return false;
        }

        const result = data as ProjectMutationResult;
        const savedRequirements = result.requirements.map((item) => ({
          ...item,
          position: Number(item.position),
          planned_grams: Number(item.planned_grams)
        }));
        const savedComponents = result.components.map((item) => ({
          ...item,
          position: Number(item.position),
          quantity: Number(item.quantity),
          unit_cost: Number(item.unit_cost)
        }));
        setProjects((current) => [result.project, ...current.filter((item) => item.id !== result.project.id)]);
        setProjectRequirements((current) => [
          ...savedRequirements,
          ...current.filter((item) => item.project_id !== result.project.id)
        ]);
        setProjectComponents((current) => [
          ...savedComponents,
          ...current.filter((item) => item.project_id !== result.project.id)
        ]);
        setSyncNote(result.replayed
          ? "Este proyecto ya estaba guardado; recuperamos la receta sin duplicarla."
          : `Proyecto ${result.project.name} guardado con su receta${file ? " y archivo privado" : ""}.`);
        projectRequest.current = null;
        return true;
      }

      const projectId = crypto.randomUUID();
      const now = new Date().toISOString();
      const project: PrintProject = {
        id: projectId,
        creation_request_id: crypto.randomUUID(),
        name: values.name,
        description: values.description || null,
        version: values.version || null,
        file_path: null,
        file_name: file?.name ?? null,
        file_size_bytes: file?.size ?? null,
        license_name: values.license_name || null,
        commercial_use_allowed: values.commercial_use_allowed,
        estimated_minutes: values.estimated_minutes,
        is_archived: false,
        created_at: now,
        updated_at: now
      };
      const localRequirements = values.requirements.map((item, index) => {
        const roll = rolls.find((candidate) => candidate.id === item.roll_id);
        if (!roll) throw new Error("Uno de los rollos de la receta no existe.");
        return {
          id: crypto.randomUUID(),
          project_id: projectId,
          position: index + 1,
          label: item.label || null,
          preferred_roll_id: roll.id,
          brand: roll.brand,
          material: roll.material,
          product_line: roll.product_line,
          color_name: roll.color_name,
          color_hex: roll.color_hex,
          planned_grams: item.planned_grams,
          created_at: now
        } satisfies ProjectFilamentRequirement;
      });
      const localComponents = values.components.map((item, index) => ({
        id: crypto.randomUUID(),
        project_id: projectId,
        position: index + 1,
        name: item.name,
        unit: item.unit,
        quantity: item.quantity,
        unit_cost: item.unit_cost,
        currency: item.currency,
        supplier_name: item.supplier_name || null,
        notes: item.notes || null,
        created_at: now
      } satisfies ProjectComponent));
      setProjects((current) => [project, ...current]);
      setProjectRequirements((current) => [...localRequirements, ...current]);
      setProjectComponents((current) => [...localComponents, ...current]);
      setSyncNote(`Proyecto ${project.name} guardado localmente${file ? "; el archivo solo se sincroniza al iniciar sesión" : ""}.`);
      return true;
    } catch (error) {
      setSyncNote(`No se pudo guardar el proyecto: ${error instanceof Error ? error.message : "error inesperado"}`);
      return false;
    } finally {
      setIsSavingProject(false);
    }
  }

  async function savePrinter(values: PrinterValues) {
    if (isSavingPrinter) return false;
    activateLocalMode();
    const requestKey = values.printer_id ?? "new";
    const fingerprint = JSON.stringify(values);
    const pending = printerRequests.current[requestKey];
    const requestId = pending?.fingerprint === fingerprint ? pending.id : crypto.randomUUID();
    printerRequests.current[requestKey] = { id: requestId, fingerprint };
    setIsSavingPrinter(true);

    try {
      if (usingSupabase && supabase) {
        const { data, error } = await supabase.rpc("save_printer_v2", {
          p_request_id: requestId,
          p_printer_id: values.printer_id,
          p_name: values.name.trim(),
          p_manufacturer: values.manufacturer.trim() || null,
          p_model: values.model.trim() || null,
          p_nozzle_diameter_mm: values.nozzle_diameter_mm === "" ? null : Number(values.nozzle_diameter_mm),
          p_location: values.location.trim() || null,
          p_average_power_w: values.average_power_w === "" ? null : Number(values.average_power_w),
          p_machine_cost_per_hour: values.machine_cost_per_hour === "" ? null : Number(values.machine_cost_per_hour),
          p_machine_cost_currency: values.machine_cost_currency,
          p_notes: values.notes.trim() || null,
          p_is_active: values.is_active
        });

        if (error || !data) {
          setSyncNote(`No se pudo guardar la impresora. Podés reintentar sin duplicarla: ${error?.message ?? "respuesta vacía"}`);
          return false;
        }

        const result = data as PrinterMutationResult;
        const savedPrinter = normalizePrinter(result.printer);
        setPrinters((current) => [savedPrinter, ...current.filter((printer) => printer.id !== savedPrinter.id)]);
        delete printerRequests.current[requestKey];
        setSyncNote(result.replayed
          ? `La impresora ${savedPrinter.name} ya estaba guardada; recuperamos el resultado.`
          : `Impresora ${savedPrinter.name} guardada.`);
        return true;
      }

      const now = new Date().toISOString();
      if (values.printer_id) {
        const existing = printers.find((printer) => printer.id === values.printer_id);
        if (!existing) throw new Error("Impresora no encontrada.");
        const updated = normalizePrinter({
          ...existing,
          last_update_request_id: requestId,
          name: values.name.trim(),
          manufacturer: values.manufacturer.trim() || null,
          model: values.model.trim() || null,
          nozzle_diameter_mm: values.nozzle_diameter_mm === "" ? null : Number(values.nozzle_diameter_mm),
          location: values.location.trim() || null,
          average_power_w: values.average_power_w === "" ? null : Number(values.average_power_w),
          machine_cost_per_hour: values.machine_cost_per_hour === "" ? null : Number(values.machine_cost_per_hour),
          machine_cost_currency: values.machine_cost_currency,
          notes: values.notes.trim() || null,
          is_active: values.is_active,
          updated_at: now
        });
        setPrinters((current) => [updated, ...current.filter((printer) => printer.id !== updated.id)]);
      } else {
        const created: PrinterProfile = {
          id: crypto.randomUUID(),
          creation_request_id: requestId,
          last_update_request_id: null,
          name: values.name.trim(),
          manufacturer: values.manufacturer.trim() || null,
          model: values.model.trim() || null,
          nozzle_diameter_mm: values.nozzle_diameter_mm === "" ? null : Number(values.nozzle_diameter_mm),
          location: values.location.trim() || null,
          average_power_w: values.average_power_w === "" ? null : Number(values.average_power_w),
          machine_cost_per_hour: values.machine_cost_per_hour === "" ? null : Number(values.machine_cost_per_hour),
          machine_cost_currency: values.machine_cost_currency,
          notes: values.notes.trim() || null,
          is_active: values.is_active,
          created_at: now,
          updated_at: now
        };
        setPrinters((current) => [created, ...current]);
      }
      delete printerRequests.current[requestKey];
      setDataMode("local");
      setSyncNote(`Impresora ${values.name.trim()} guardada en este dispositivo.`);
      return true;
    } catch (error) {
      setSyncNote(`No se pudo guardar la impresora: ${error instanceof Error ? error.message : "error inesperado"}`);
      return false;
    } finally {
      setIsSavingPrinter(false);
    }
  }

  async function completeProductionRun(values: ProductionRunValues) {
    if (isSavingProductionRun) return false;
    activateLocalMode();
    const fingerprint = JSON.stringify(values);
    const ownerId = signedInUserId;
    setIsSavingProductionRun(true);

    try {
      if (usingSupabase && supabase) {
        const pending = productionRunRequest.current;
        const request = pending?.fingerprint === fingerprint && pending.projectId === values.project_id
          ? pending
          : { id: crypto.randomUUID(), projectId: values.project_id, fingerprint };
        productionRunRequest.current = request;

        const { data, error } = await supabase.rpc("complete_production_run_v4", {
          p_request_id: request.id, p_values: values
        });
        // PROD-SAFE-01: a response that arrives after an account switch belongs to the
        // account that sent it; never merge it into another account's inventory.
        // The request ID stays in memory, so the same account can retry without duplicates.
        if (activeUserId.current !== ownerId) return false;

        if (error || !data) {
          setSyncNote(`No se pudo cerrar la corrida. Podés reintentar sin duplicar consumos: ${error?.message ?? "respuesta vacía"}`);
          return false;
        }

        const result = data as ProductionRunMutationResult;
        setSupplies(result.supplies.map(normalizeSupply));
        setSupplyMovements(result.supply_movements);
        const savedRun = {
          ...result.run,
          quantity: Number(result.run.quantity),
          actual_minutes: result.run.actual_minutes == null ? null : Number(result.run.actual_minutes),
          sale_amount: result.run.sale_amount == null ? null : Number(result.run.sale_amount)
        };
        const savedFilaments = result.filaments.map((line) => ({
          ...line,
          grams_used: Number(line.grams_used),
          unit_cost_per_g: line.unit_cost_per_g == null ? null : Number(line.unit_cost_per_g),
          cost_amount: line.cost_amount == null ? null : Number(line.cost_amount)
        }));
        const savedComponents = result.components.map((line) => ({
          ...line,
          quantity: Number(line.quantity),
          unit_cost: Number(line.unit_cost),
          cost_amount: Number(line.cost_amount)
        }));
        setProductionRuns((current) => [savedRun, ...current.filter((run) => run.id !== savedRun.id)]);
        setProductionRunFilaments((current) => [
          ...savedFilaments,
          ...current.filter((line) => line.run_id !== savedRun.id)
        ]);
        setProductionRunComponents((current) => [
          ...savedComponents,
          ...current.filter((line) => line.run_id !== savedRun.id)
        ]);
        const savedCosts = normalizeProductionRunCost(result.costs);
        setProductionRunCosts((current) => [
          savedCosts,
          ...current.filter((cost) => cost.run_id !== savedRun.id)
        ]);
        setLogs((current) => [
          ...result.logs.map((log) => ({
            ...log,
            grams_used: Number(log.grams_used),
            cost_amount: log.cost_amount == null ? null : Number(log.cost_amount)
          })),
          ...current.filter((log) => !result.logs.some((saved) => saved.id === log.id))
        ]);
        setRolls((current) => current.map((roll) => {
          const updated = result.rolls.find((item) => item.id === roll.id);
          return updated ? { ...normalizeRollData(updated), supplier_name: roll.supplier_name } : roll;
        }));
        setSyncNote(result.replayed
          ? "Esta corrida ya estaba guardada; recuperamos sus consumos sin duplicarlos."
          : `Producción de ${savedRun.project_name} registrada y descontada del inventario.`);
        productionRunRequest.current = null;
        return true;
      }

      const project = projects.find((item) => item.id === values.project_id);
      if (!project) throw new Error("Proyecto no encontrado.");
      if (projectComponents.some(item => item.project_id === project.id && item.supply_id)) throw new Error("Iniciá sesión para consumir insumos del inventario.");
      const usageByRoll = new Map<string, number>();
      values.filaments.forEach((item) => usageByRoll.set(item.roll_id, (usageByRoll.get(item.roll_id) ?? 0) + item.grams_used));
      usageByRoll.forEach((grams, rollId) => {
        const roll = rolls.find((item) => item.id === rollId);
        if (!roll || grams > Number(roll.available_weight_g)) throw new Error(`Saldo insuficiente en ${roll?.color_name ?? "un rollo"}.`);
      });

      const runId = crypto.randomUUID();
      const now = new Date().toISOString();
      const run: ProductionRun = {
        id: runId,
        request_id: crypto.randomUUID(),
        project_id: project.id,
        project_name: project.name,
        produced_at: values.produced_at,
        quantity: values.quantity,
        status: values.status,
        actual_minutes: values.actual_minutes,
        sale_amount: values.sale_amount,
        sale_currency: values.sale_currency,
        notes: values.notes || null,
        created_at: now
      };
      const localFilaments = values.filaments.map((item) => {
        const roll = rolls.find((candidate) => candidate.id === item.roll_id);
        if (!roll) throw new Error("Rollo no encontrado.");
        const unitCost = roll.filament_cost_amount == null ? null : Number(roll.filament_cost_amount) / Number(roll.initial_weight_g);
        return {
          id: crypto.randomUUID(),
          run_id: runId,
          project_requirement_id: item.requirement_id,
          roll_id: roll.id,
          brand: roll.brand,
          material: roll.material,
          product_line: roll.product_line,
          color_name: roll.color_name,
          color_hex: roll.color_hex,
          grams_used: item.grams_used,
          unit_cost_per_g: unitCost,
          cost_amount: unitCost == null ? null : unitCost * item.grams_used,
          currency: unitCost == null ? null : roll.currency,
          created_at: now
        } satisfies ProductionRunFilament;
      });
      const localComponents = values.components.map((item) => {
        const component = projectComponents.find((candidate) => candidate.id === item.component_id);
        if (!component) throw new Error("Insumo no encontrado.");
        return {
          id: crypto.randomUUID(),
          run_id: runId,
          project_component_id: component.id,
          name: component.name,
          unit: component.unit,
          quantity: item.quantity,
          unit_cost: component.unit_cost,
          cost_amount: item.quantity * component.unit_cost,
          currency: component.currency,
          supplier_name: component.supplier_name,
          created_at: now
        } satisfies ProductionRunComponent;
      });
      const actualHours = values.actual_minutes == null ? null : values.actual_minutes / 60;
      const laborHours = values.actual_labor_minutes == null ? null : values.actual_labor_minutes / 60;
      const selectedPrinter = printers.find((printer) => printer.id === values.printer_id);
      if (values.printer_id && (!selectedPrinter || !selectedPrinter.is_active)) throw new Error("Elegí una impresora activa.");
      if (selectedPrinter?.machine_cost_per_hour != null && selectedPrinter.machine_cost_currency !== userProfile.production_cost_currency) throw new Error("La moneda de la tarifa de impresora no coincide con Perfil.");
      const resolvedPower = selectedPrinter?.average_power_w ?? userProfile.printer_average_power_w;
      const resolvedMachineRate = selectedPrinter?.machine_cost_per_hour ?? userProfile.machine_cost_per_hour;
      const electricityCost = actualHours == null
        || userProfile.electricity_price_per_kwh == null
        || resolvedPower == null
        ? null
        : actualHours * (Number(resolvedPower) / 1000) * Number(userProfile.electricity_price_per_kwh);
      const localCosts: ProductionRunCost = {
        run_id: runId,
        actual_labor_minutes: values.actual_labor_minutes,
        currency: userProfile.production_cost_currency || userProfile.base_currency,
        electricity_price_per_kwh: userProfile.electricity_price_per_kwh,
        printer_average_power_w: resolvedPower,
        machine_cost_per_hour: Number(resolvedMachineRate),
        labor_cost_per_hour: Number(userProfile.labor_cost_per_hour),
        electricity_cost_amount: electricityCost,
        machine_cost_amount: actualHours == null ? null : actualHours * Number(resolvedMachineRate),
        labor_cost_amount: laborHours == null ? null : laborHours * Number(userProfile.labor_cost_per_hour),
        failure_cost_amount: values.failure_cost_amount,
        printer_id: selectedPrinter?.id ?? null,
        printer_name: selectedPrinter?.name ?? null,
        printer_manufacturer: selectedPrinter?.manufacturer ?? null,
        printer_model: selectedPrinter?.model ?? null,
        created_at: now
      };
      const localLogs = localFilaments.map((line) => ({
        id: crypto.randomUUID(),
        roll_id: line.roll_id as string,
        project_name: project.name,
        grams_used: line.grams_used,
        consumed_at: values.produced_at,
        notes: `production-run:${runId}`,
        cost_amount: line.cost_amount,
        currency: line.currency,
        request_id: crypto.randomUUID()
      } satisfies ConsumptionLog));
      setProductionRuns((current) => [run, ...current]);
      setProductionRunFilaments((current) => [...localFilaments, ...current]);
      setProductionRunComponents((current) => [...localComponents, ...current]);
      setProductionRunCosts((current) => [localCosts, ...current]);
      setLogs((current) => [...localLogs, ...current]);
      setRolls((current) => current.map((roll) => {
        const used = usageByRoll.get(roll.id) ?? 0;
        if (!used) return roll;
        const available = Number(roll.available_weight_g) - used;
        return { ...roll, available_weight_g: available, status: normalizeStatus(available, Number(roll.low_threshold_g), roll.status) };
      }));
      setSyncNote(`Producción de ${project.name} guardada localmente y descontada del inventario.`);
      return true;
    } catch (error) {
      if (activeUserId.current === ownerId) setSyncNote(`No se pudo cerrar la corrida: ${error instanceof Error ? error.message : "error inesperado"}`);
      return false;
    } finally {
      setIsSavingProductionRun(false);
    }
  }

  async function openProjectFile(project: PrintProject) {
    if (!project.file_path || !supabase || !usingSupabase) {
      setSyncNote("Este proyecto no tiene un archivo sincronizado para abrir.");
      return;
    }

    const popup = window.open("", "_blank");
    const { data, error } = await supabase.storage
      .from("project-files")
      .createSignedUrl(project.file_path, 60);

    if (error || !data?.signedUrl) {
      popup?.close();
      setSyncNote(`No se pudo abrir el archivo privado: ${error?.message ?? "enlace vacío"}`);
      return;
    }

    if (popup) {
      popup.opener = null;
      popup.location.href = data.signedUrl;
    } else {
      window.location.href = data.signedUrl;
    }
  }

  // CONS-CTX-01 (#103): individual use and project consumption without a print
  // go through record_consumption_v2 (additive; v1 stays for older clients),
  // which links the project by ID and compares retries. Like #101, the exact payload is stored per account before
  // sending; while the outcome is uncertain only that payload may be retried,
  // and a definite rejection frees the user to correct it.
  async function saveConsumption(payload: ConsumptionPayload, before: number): Promise<ConsumptionOutcome> {
    const owner = signedInUserId || "local";
    if (savingConsumptionOwnerRef.current === owner || dataMode === "error") return "uncertain";
    const roll = rolls.find((item) => item.id === payload.p_roll_id);
    if (!roll) {
      setSyncNote("No encontramos ese rollo en tu inventario.");
      return "rejected";
    }
    activateLocalMode();
    savingConsumptionOwnerRef.current = owner;
    setSavingConsumptionOwner(owner);
    const ownerId = signedInUserId;
    const savedNote = `${payload.p_grams_used} g descontados de ${roll.color_name} · ${payload.p_project_name}.`;
    try {
      if (usingSupabase && supabase) {
        if (!ownerId) {
          setSyncNote("Iniciá sesión de nuevo para registrar el consumo.");
          return "rejected";
        }
        let stored: PendingConsumption | null = null;
        try { stored = parsePendingConsumption(window.sessionStorage.getItem(pendingConsumptionKey(ownerId))); } catch { stored = null; }
        if (stored && !sameConsumption(stored.payload, payload)) {
          setPendingConsumption(stored);
          setSyncNote("Hay un consumo sin confirmar. Reintentalo con sus datos originales antes de registrar otro.");
          return "uncertain";
        }
        let attempt = stored;
        if (!attempt) {
          attempt = { id: crypto.randomUUID(), payload, before, startedAt: new Date().toISOString() };
          try {
            window.sessionStorage.setItem(pendingConsumptionKey(ownerId), JSON.stringify(attempt));
          } catch {
            setSyncNote("No pudimos preparar un reintento seguro en este navegador. No se registró el consumo.");
            return "rejected";
          }
        }
        setPendingConsumption(attempt);
        let response: { data: unknown; error: { code?: string; message?: string } | null; status: number } | null = null;
        try {
          response = await supabase.rpc("record_consumption_v2", { p_request_id: attempt.id, p_values: consumptionValues(attempt.payload) });
        } catch { response = null; }
        // The account changed while saving: keep the attempt for its owner and
        // show nothing of it to the current account.
        if (activeUserId.current !== ownerId) return "uncertain";
        const { data, error, status } = response ?? { data: null, error: null, status: 0 };
        if (error || !data) {
          if (classifyOrderFailure(error, status) === "rejected") {
            try { window.sessionStorage.removeItem(pendingConsumptionKey(ownerId)); } catch { /* storage unavailable */ }
            setPendingConsumption(null);
            setSyncNote(error?.message ?? "El consumo fue rechazado.");
            return "rejected";
          }
          setSyncNote(`No pudimos confirmar el consumo: ${error?.message ?? "sin respuesta del servidor"}. Reintentalo sin descontar dos veces.`);
          return "uncertain";
        }
        const result = data as ConsumptionMutationResult;
        if (!result.roll || !result.log) {
          setSyncNote("La respuesta del consumo llegó incompleta. Reintentalo sin descontar dos veces.");
          return "uncertain";
        }
        const savedRoll = normalizeRollData(result.roll);
        setRolls((current) => current.map((item) => (item.id === savedRoll.id ? savedRoll : item)));
        setLogs((current) => [result.log, ...current.filter((item) => item.id !== result.log.id)]);
        try { window.sessionStorage.removeItem(pendingConsumptionKey(ownerId)); } catch { /* storage unavailable */ }
        setPendingConsumption(null);
        setSyncNote(result.replayed ? "Este consumo ya estaba registrado; recuperamos su resultado sin descontar de nuevo." : savedNote);
        return "saved";
      }

      const costPerGram = roll.filament_cost_amount != null && Number(roll.initial_weight_g) > 0
        ? Number(roll.filament_cost_amount) / Number(roll.initial_weight_g)
        : null;
      const log: ConsumptionLog = {
        id: crypto.randomUUID(),
        roll_id: roll.id,
        project_id: payload.p_project_id,
        project_name: payload.p_project_name,
        grams_used: payload.p_grams_used,
        consumed_at: payload.p_consumed_at,
        notes: payload.p_notes,
        cost_amount: costPerGram === null ? null : payload.p_grams_used * costPerGram,
        currency: costPerGram === null ? null : roll.currency,
        request_id: crypto.randomUUID()
      };
      const nextWeight = Math.round((Number(roll.available_weight_g) - payload.p_grams_used) * 100) / 100;
      setRolls((current) => current.map((item) => item.id === roll.id
        ? { ...item, available_weight_g: nextWeight, status: normalizeStatus(nextWeight, item.low_threshold_g, item.status) }
        : item));
      setLogs((current) => [log, ...current]);
      setSyncNote(`${savedNote} Guardado en este dispositivo.`);
      return "saved";
    } catch (error) {
      if (activeUserId.current !== ownerId) return "uncertain";
      setSyncNote(`No pudimos confirmar el consumo: ${error instanceof Error ? error.message : "error inesperado"}.`);
      return "uncertain";
    } finally {
      if (savingConsumptionOwnerRef.current === owner) savingConsumptionOwnerRef.current = null;
      setSavingConsumptionOwner((current) => current === owner ? null : current);
    }
  }

  async function retryConsumption(): Promise<ConsumptionOutcome> {
    if (!pendingConsumption) return "rejected";
    const outcome = await saveConsumption(pendingConsumption.payload, pendingConsumption.before);
    if (outcome === "saved") setConsumeRollId("");
    return outcome;
  }

  function discardConsumption() {
    // Forgets the local attempt only; nothing is cancelled on the server.
    if (signedInUserId) {
      try { window.sessionStorage.removeItem(pendingConsumptionKey(signedInUserId)); } catch { /* storage unavailable */ }
    }
    setPendingConsumption(null);
    setSyncNote("Descartamos el estado local del consumo. No se canceló nada en el servidor: si se guardó, aparecerá al recargar.");
  }

  function openConsumption(rollId: string) {
    setSelectedId(rollId);
    setConsumeRollId(rollId);
  }

  useEffect(() => {
    // The roll hint lives only while the projects modal it opened is shown.
    if (!showProjects) setConsumeRun(null);
  }, [showProjects]);

  function continueConsumptionProject(projectId: string, fit: Extract<ProjectFit, { requirementId: string }>) {
    // The usage of a project is a production run: it is the only contract that
    // stores project_id, and it subtracts the grams once (#103).
    const rollId = consumeRollId;
    setConsumeRollId("");
    setShowRollDetail(false);
    setConsumeRun({ projectId, rollId, requirementId: fit.requirementId });
    setShowProjects(true);
  }

  // INV-REC-01a (#101): every balance correction (typed net grams or scale) goes
  // through record_roll_weight_v2 (additive; v1 stays for older clients). The exact payload is stored per account
  // before sending; while its outcome is uncertain only that payload may be
  // retried, and a definite validation rejection frees the user to correct it.
  async function saveRollBalance(payload: BalancePayload, before: number): Promise<BalanceOutcome> {
    const owner = signedInUserId || "local";
    if (savingBalanceOwnerRef.current === owner || dataMode === "error") return "uncertain";
    const roll = rolls.find((item) => item.id === payload.p_roll_id);
    if (!roll) {
      setSyncNote("No encontramos ese rollo en tu inventario.");
      return "rejected";
    }
    activateLocalMode();
    savingBalanceOwnerRef.current = owner;
    setSavingBalanceOwner(owner);
    const ownerId = signedInUserId;
    const delta = Math.round((payload.p_available_weight_g - before) * 100) / 100;
    const savedNote = `Saldo de ${roll.color_name} actualizado: ${before} → ${payload.p_available_weight_g} g (${delta > 0 ? "+" : ""}${delta} g). Es un ajuste físico, no un consumo.`;
    try {
      if (usingSupabase && supabase) {
        if (!ownerId) {
          setSyncNote("Iniciá sesión de nuevo para guardar el saldo.");
          return "rejected";
        }
        let stored: PendingBalance | null = null;
        try { stored = parsePendingBalance(window.sessionStorage.getItem(pendingBalanceKey(ownerId))); } catch { stored = null; }
        if (stored && !samePayload(stored.payload, payload)) {
          setPendingBalance(stored);
          setSyncNote("Hay un ajuste de saldo sin confirmar. Reintentalo con sus datos originales antes de guardar otro.");
          return "uncertain";
        }
        let attempt = stored;
        if (!attempt) {
          // Narrow the window for a stale measurement: if production or another
          // session changed the balance since the modal opened, show it first.
          const { data: fresh, error: freshError } = await supabase.from("filament_rolls").select("*").eq("id", roll.id).limit(1);
          if (activeUserId.current !== ownerId) return "uncertain";
          const current = Array.isArray(fresh) ? fresh[0] as FilamentRoll | undefined : undefined;
          if (freshError || !current) {
            setSyncNote("No pudimos comprobar el saldo actual. No se guardó nada; reintentá.");
            return "rejected";
          }
          const freshRoll = normalizeRollData(current);
          if (Math.round(Number(freshRoll.available_weight_g) * 100) !== Math.round(before * 100) || freshRoll.status !== roll.status) {
            setRolls((items) => items.map((item) => item.id === freshRoll.id ? freshRoll : item));
            setSyncNote(`El saldo de este rollo cambió a ${Number(freshRoll.available_weight_g)} g mientras lo ajustabas. Revisá el nuevo valor; no se guardó nada.`);
            return "rejected";
          }
          attempt = { id: crypto.randomUUID(), payload, before, startedAt: new Date().toISOString() };
          try {
            window.sessionStorage.setItem(pendingBalanceKey(ownerId), JSON.stringify(attempt));
          } catch {
            setSyncNote("No pudimos preparar un reintento seguro en este navegador. No se guardó el saldo.");
            return "rejected";
          }
        }
        setPendingBalance(attempt);
        let response: { data: unknown; error: { code?: string; message?: string; hint?: string } | null; status: number } | null = null;
        try {
          // v2 compares the balance the user saw with the registered one under the
          // roll lock, so a measurement can never overwrite a concurrent consumption.
          response = await supabase.rpc("record_roll_weight_v2", {
            p_request_id: attempt.id,
            p_expected_available_weight_g: attempt.before,
            ...attempt.payload
          });
        } catch { response = null; }
        // The account changed while saving: keep the attempt for its owner and
        // show nothing of it to the current account.
        if (activeUserId.current !== ownerId) return "uncertain";
        const { data, error, status } = response ?? { data: null, error: null, status: 0 };
        if (error || !data) {
          if (classifyOrderFailure(error, status) === "rejected") {
            try { window.sessionStorage.removeItem(pendingBalanceKey(ownerId)); } catch { /* storage unavailable */ }
            setPendingBalance(null);
            if (isBalanceConflict(error)) {
              // Nothing was written. Show the registered balance; a new
              // measurement is a new operation with a new request id.
              const { data: fresh } = await supabase.from("filament_rolls").select("*").eq("id", roll.id).limit(1);
              if (activeUserId.current !== ownerId) return "rejected";
              const current = Array.isArray(fresh) ? fresh[0] as FilamentRoll | undefined : undefined;
              if (current) {
                const freshRoll = normalizeRollData(current);
                setRolls((items) => items.map((item) => item.id === freshRoll.id ? freshRoll : item));
                setSyncNote(`El saldo de este rollo cambió a ${Number(freshRoll.available_weight_g)} g mientras lo ajustabas. Revisá el nuevo valor; no se guardó nada.`);
              } else {
                setSyncNote("El saldo de este rollo cambió mientras lo ajustabas. Recargá para ver el valor actual; no se guardó nada.");
              }
              return "rejected";
            }
            setSyncNote(error?.message ?? "El saldo fue rechazado.");
            return "rejected";
          }
          setSyncNote(`No pudimos confirmar el saldo: ${error?.message ?? "sin respuesta del servidor"}. Reintentalo sin duplicar el pesaje.`);
          return "uncertain";
        }
        const result = data as WeightMutationResult;
        if (!result.roll || !result.event) {
          setSyncNote("La respuesta del saldo llegó incompleta. Reintentalo sin duplicar el pesaje.");
          return "uncertain";
        }
        const savedRoll = normalizeRollData(result.roll);
        setRolls((current) => current.map((item) => (item.id === savedRoll.id ? savedRoll : item)));
        setWeighingEvents((current) => [result.event, ...current.filter((event) => event.id !== result.event.id)]);
        try { window.sessionStorage.removeItem(pendingBalanceKey(ownerId)); } catch { /* storage unavailable */ }
        setPendingBalance(null);
        setSyncNote(result.replayed ? "Este ajuste ya estaba guardado; recuperamos su resultado sin duplicarlo." : savedNote);
        return "saved";
      }

      const localEvent: WeighingEvent = {
        id: crypto.randomUUID(),
        request_id: crypto.randomUUID(),
        roll_id: roll.id,
        spool_id: roll.spool_id,
        spool_type_id: payload.p_spool_type_id,
        measurement_kind: payload.p_measurement_kind,
        gross_weight_g: payload.p_gross_weight_g,
        tare_weight_g: payload.p_tare_weight_g,
        available_weight_g: payload.p_available_weight_g,
        tare_confidence: payload.p_tare_confidence,
        weight_source: payload.p_weight_source,
        notes: payload.p_notes,
        measured_at: new Date().toISOString()
      };
      setRolls((current) => current.map((item) => item.id === roll.id
        ? { ...item, available_weight_g: payload.p_available_weight_g, status: normalizeStatus(payload.p_available_weight_g, item.low_threshold_g, item.status) }
        : item));
      setWeighingEvents((current) => [localEvent, ...current]);
      setSyncNote(`${savedNote} Guardado en este dispositivo.`);
      return "saved";
    } catch (error) {
      if (activeUserId.current !== ownerId) return "uncertain";
      setSyncNote(`No pudimos confirmar el saldo: ${error instanceof Error ? error.message : "error inesperado"}.`);
      return "uncertain";
    } finally {
      if (savingBalanceOwnerRef.current === owner) savingBalanceOwnerRef.current = null;
      setSavingBalanceOwner((current) => current === owner ? null : current);
    }
  }

  async function retryRollBalance(): Promise<BalanceOutcome> {
    if (!pendingBalance) return "rejected";
    const outcome = await saveRollBalance(pendingBalance.payload, pendingBalance.before);
    if (outcome === "saved") closeBalance();
    return outcome;
  }

  function discardRollBalance() {
    // Forgets the local attempt only; nothing is cancelled on the server.
    if (signedInUserId) {
      try { window.sessionStorage.removeItem(pendingBalanceKey(signedInUserId)); } catch { /* storage unavailable */ }
    }
    setPendingBalance(null);
    setSyncNote("Descartamos el estado local del ajuste. No se canceló nada en el servidor: si se guardó, aparecerá al recargar.");
  }

  function openBalance(rollId: string, mode: BalanceMode = "net") {
    setSelectedId(rollId);
    setBalanceMode(mode);
    setBalanceRollId(rollId);
  }

  function closeBalance() {
    setBalanceRollId("");
  }

  function reorderFromRoll(roll: FilamentRoll) {
    // The purchase flow replaces the details view instead of stacking on it.
    setShowRollDetail(false);
    // Identity and nominal weight only, exactly as recorded (SIP-01b, #94);
    // price and presentation are typed for the new purchase.
    const nominal = Number(roll.initial_weight_g);
    setReorderSeed({ brand: roll.brand, material: roll.material, product_line: roll.product_line ?? "",
      color_name: roll.color_name, color_hex: roll.color_hex, ...(nominal > 0 ? { quantity_g: nominal } : {}) });
    setShowPurchaseOrders(true);
  }

  function openRollDetail(rollId: string, tab: RollDetailTab = "summary") {
    setSelectedId(rollId);
    setRollDetailTab(tab);
    setShowRollDetail(true);
  }

  function closeRollDetail() {
    setShowRollDetail(false);
    // The list stays mounted, so filters and scroll are kept; return focus to the card.
    window.setTimeout(() => document.querySelector<HTMLElement>(`[data-roll-open="${CSS.escape(selectedId)}"]`)?.focus(), 0);
  }

  async function addSpool(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingSpoolAction) return;
    activateLocalMode();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const spoolTypeId = String(form.get("spool_type_id") || "");
    const spoolType = spoolTypes.find((type) => type.id === spoolTypeId);
    const spool: Spool = {
      id: crypto.randomUUID(),
      code: String(form.get("code") || `SP-${String(spools.length + 1).padStart(3, "0")}`),
      brand: spoolType?.manufacturer ?? String(form.get("brand") || "Bambu Lab"),
      spool_material: spoolType?.material ?? String(form.get("spool_material") || "Plástico reutilizable"),
      tare_weight_g: spoolType?.total_tare_g ?? (form.get("tare_weight_g") ? parseNumber(form.get("tare_weight_g")) : null),
      acquisition_cost: parseNumber(form.get("acquisition_cost"), 1000),
      currency: String(form.get("currency") || "CRC"),
      status: "empty",
      notes: String(form.get("notes") || ""),
      spool_type_id: spoolTypeId || null
    };

    setPendingSpoolAction("create");
    try {
      if (usingSupabase && supabase) {
        const requestId = createSpoolRequestId.current ?? crypto.randomUUID();
        createSpoolRequestId.current = requestId;
        const { data, error } = await supabase.rpc("create_spool", {
          p_request_id: requestId,
          p_code: spool.code,
          p_spool_type_id: spool.spool_type_id || null,
          p_brand: spool.brand,
          p_spool_material: spool.spool_material,
          p_tare_weight_g: spool.tare_weight_g,
          p_acquisition_cost: spool.acquisition_cost,
          p_currency: spool.currency,
          p_notes: spool.notes || null
        });

        if (error || !data) {
          setSyncNote({ key: "spools.createUnconfirmed", detail: error?.message, fallback: "spools.emptyResponse" });
          return;
        }
        const result = data as SpoolWriteResult;
        setSpools((current) => [
          result.spool,
          ...current.filter((item) => item.id !== result.spool.id)
        ].sort((a, b) => a.code.localeCompare(b.code)));
        setSyncNote({ key: result.replayed ? "spools.createRecovered" : "spools.created", code: result.spool.code });
        createSpoolRequestId.current = null;
      } else {
        setSpools((current) => [...current, spool].sort((a, b) => a.code.localeCompare(b.code)));
        setSyncNote({ key: "spools.created", code: spool.code });
      }

      formElement.reset();
      setNewSpoolTypeId("");
    } catch (error) {
      const message = error instanceof Error ? error.message : undefined;
      setSyncNote({ key: "spools.createUnconfirmed", detail: message, fallback: "spools.unexpectedError" });
    } finally {
      setPendingSpoolAction("");
    }
  }

  async function assignSpool(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingSpoolAction) return;
    activateLocalMode();
    const form = new FormData(event.currentTarget);
    const rollId = String(form.get("roll_id") || "");
    const spoolId = String(form.get("spool_id") || "");
    if (!rollId || !spoolId) return;

    setPendingSpoolAction("assign");
    try {
      if (usingSupabase && supabase) {
        const { data, error } = await supabase.rpc("assign_spool_to_roll", {
          p_roll_id: rollId,
          p_spool_id: spoolId
        });
        if (error) {
          setSyncNote({ key: "spools.assignError", detail: error.message });
          return;
        }

        const result = data as SpoolMutationResult;
        setRolls((current) => current.map((roll) => roll.id === rollId ? result.roll ?? roll : roll));
        setSpools((current) => current.map((spool) => spool.id === spoolId ? result.spool : spool));
      } else {
        setRolls((current) => current.map((roll) => roll.id === rollId ? { ...roll, spool_id: spoolId } : roll));
        setSpools((current) => current.map((spool) => spool.id === spoolId ? { ...spool, status: "in_use" } : spool));
      }

      const assignedSpool = spools.find((spool) => spool.id === spoolId);
      setSyncNote({ key: "spools.assigned", code: assignedSpool?.code });
    } catch (error) {
      const message = error instanceof Error ? error.message : undefined;
      setSyncNote({ key: "spools.assignError", detail: message, fallback: "spools.unexpectedError" });
    } finally {
      setPendingSpoolAction("");
    }
  }

  async function releaseSpool(roll: FilamentRoll) {
    if (!roll.spool_id || pendingSpoolAction) return;
    activateLocalMode();
    const spoolId = roll.spool_id;

    setPendingSpoolAction(`release:${spoolId}`);
    try {
      if (usingSupabase && supabase) {
        const { data, error } = await supabase.rpc("release_spool_from_roll", {
          p_roll_id: roll.id,
          p_retire: false
        });
        if (error) {
          setSyncNote({ key: "spools.releaseError", detail: error.message });
          return;
        }
        const result = data as SpoolMutationResult;
        setRolls((current) => current.map((item) => item.id === roll.id ? result.roll ?? item : item));
        setSpools((current) => current.map((spool) => spool.id === spoolId ? result.spool : spool));
      } else {
        setRolls((current) => current.map((item) => item.id === roll.id ? { ...item, spool_id: null } : item));
        setSpools((current) => current.map((spool) => spool.id === spoolId ? { ...spool, status: "empty" } : spool));
      }
      setSyncNote({ key: "spools.released" });
    } catch (error) {
      const message = error instanceof Error ? error.message : undefined;
      setSyncNote({ key: "spools.releaseError", detail: message, fallback: "spools.unexpectedError" });
    } finally {
      setPendingSpoolAction("");
    }
  }

  async function updateSpool(event: React.FormEvent<HTMLFormElement>, spool: Spool) {
    event.preventDefault();
    if (pendingSpoolAction) return;
    activateLocalMode();
    const form = new FormData(event.currentTarget);
    const spoolTypeId = String(form.get("spool_type_id") || "");
    const spoolType = spoolTypes.find((type) => type.id === spoolTypeId);
    const updates: Partial<Spool> = {
      code: String(form.get("code") || spool.code).trim(),
      brand: spoolType?.manufacturer ?? (String(form.get("brand") || "").trim() || null),
      spool_material: spoolType?.material ?? String(form.get("spool_material") || spool.spool_material),
      tare_weight_g: spoolType?.total_tare_g ?? (form.get("tare_weight_g") ? parseNumber(form.get("tare_weight_g")) : null),
      acquisition_cost: parseNumber(form.get("acquisition_cost"), 0),
      currency: String(form.get("currency") || spool.currency),
      notes: String(form.get("notes") || "").trim() || null,
      spool_type_id: spoolTypeId || null
    };

    setPendingSpoolAction(`update:${spool.id}`);
    try {
      if (usingSupabase && supabase) {
        const requestId = updateSpoolRequests.current[spool.id] ?? crypto.randomUUID();
        updateSpoolRequests.current[spool.id] = requestId;
        const { data, error } = await supabase.rpc("update_spool", {
          p_request_id: requestId,
          p_spool_id: spool.id,
          p_code: updates.code,
          p_spool_type_id: updates.spool_type_id || null,
          p_brand: updates.brand,
          p_spool_material: updates.spool_material,
          p_tare_weight_g: updates.tare_weight_g,
          p_acquisition_cost: updates.acquisition_cost,
          p_currency: updates.currency,
          p_notes: updates.notes
        });
        if (error || !data) {
          setSyncNote({ key: "spools.editUnconfirmed", detail: error?.message, fallback: "spools.emptyResponse" });
          return;
        }
        const result = data as SpoolWriteResult;
        setSpools((current) => current
          .map((item) => item.id === spool.id ? result.spool : item)
          .sort((a, b) => a.code.localeCompare(b.code)));
        setSyncNote({ key: result.replayed ? "spools.editRecovered" : "spools.edited", code: result.spool.code });
        delete updateSpoolRequests.current[spool.id];
      } else {
        setSpools((current) => current
          .map((item) => item.id === spool.id ? { ...item, ...updates } : item)
          .sort((a, b) => a.code.localeCompare(b.code)));
        setSyncNote({ key: "spools.edited", code: updates.code });
      }

      setEditingSpoolId("");
    } catch (error) {
      const message = error instanceof Error ? error.message : undefined;
      setSyncNote({ key: "spools.editUnconfirmed", detail: message, fallback: "spools.unexpectedError" });
    } finally {
      setPendingSpoolAction("");
    }
  }

  async function toggleSpoolRetired(spool: Spool) {
    if (pendingSpoolAction) return;
    activateLocalMode();
    const retiring = spool.status !== "retired";
    const assignedRoll = rolls.find((roll) => roll.spool_id === spool.id);

    setPendingSpoolAction(`retire:${spool.id}`);
    try {
      if (usingSupabase && supabase) {
        const { data, error } = await supabase.rpc("set_spool_retired", {
          p_spool_id: spool.id,
          p_retired: retiring
        });
        if (error) {
          setSyncNote({ key: retiring ? "spools.retireError" : "spools.reactivateError", detail: error.message });
          return;
        }
        const result = data as SpoolMutationResult;
        setSpools((current) => current.map((item) => item.id === spool.id ? result.spool : item));
        if (result.roll) {
          setRolls((current) => current.map((roll) => roll.id === result.roll?.id ? result.roll : roll));
        }
      } else {
        if (assignedRoll) {
          setRolls((current) => current.map((roll) => roll.id === assignedRoll.id ? { ...roll, spool_id: null } : roll));
        }
        setSpools((current) => current.map((item) => item.id === spool.id
          ? { ...item, status: retiring ? "retired" : "empty" }
          : item));
      }

      setEditingSpoolId("");
      const key = retiring ? (assignedRoll ? "spools.retiredWithRoll" : "spools.retired") : "spools.reactivated";
      setSyncNote({ key, code: spool.code });
    } catch (error) {
      const message = error instanceof Error ? error.message : undefined;
      setSyncNote({ key: retiring ? "spools.retireError" : "spools.reactivateError", detail: message, fallback: "spools.unexpectedError" });
    } finally {
      setPendingSpoolAction("");
    }
  }

  function stopQrScanner() {
    if (qrFrameRef.current) {
      window.cancelAnimationFrame(qrFrameRef.current);
      qrFrameRef.current = null;
    }

    qrStreamRef.current?.getTracks().forEach((track) => track.stop());
    qrStreamRef.current = null;

    if (qrVideoRef.current) {
      qrVideoRef.current.srcObject = null;
    }
  }

  function closeQrScanner() {
    stopQrScanner();
    setShowQrScanner(false);
  }

  function closeAddRoll() {
    if (isAddingRoll) return;
    setShowAdd(false);
    setPendingQrPayload("");
  }

  function selectRollFromScannedPayload(payload: string) {
    const found = rolls.find((roll) => payloadMatchesRoll(roll, payload));

    if (!found) {
      stopQrScanner();
      setPendingQrPayload(payload.trim());
      setQrScanNote("Leí una etiqueta nueva. Podés crear un rollo y dejarla vinculada.");
      return false;
    }

    setSelectedId(found.id);
    setQrScanNote(`Rollo detectado: ${found.brand} ${found.color_name}.`);
    setSyncNote(`Rollo detectado por QR: ${found.brand} ${found.color_name}`);
    closeQrScanner();
    setScanActionRollId(found.id);
    return true;
  }

  function addRollFromScannedPayload() {
    stopQrScanner();
    setShowQrScanner(false);
    setScanActionRollId("");
    setShowAdd(true);
    setSyncNote("Etiqueta QR lista para vincularse al nuevo rollo.");
  }

  function closeScanActions() {
    setScanActionRollId("");
  }

  function showScannedRollDetail() {
    const rollId = scanActionRollId;
    closeScanActions();
    setWorkspaceView("inventory");
    if (rollId) openRollDetail(rollId);
  }

  function weighScannedRoll() {
    const rollId = scanActionRollId;
    closeScanActions();
    if (rollId) openBalance(rollId, "scale");
  }

  function consumeScannedRoll() {
    const rollId = scanActionRollId;
    closeScanActions();
    setWorkspaceView("inventory");
    if (rollId) openConsumption(rollId);
  }

  async function copyScannedRollLink() {
    if (!scanActionRoll) return;
    const url = `${window.location.origin}/?roll=${encodeURIComponent(scanActionRoll.id)}`;

    try {
      await navigator.clipboard.writeText(url);
      setSyncNote(`Link copiado para ${scanActionRoll.color_name}`);
    } catch {
      setSyncNote(`Link del rollo: ${url}`);
    }
  }

  async function copySelectedRollPayload() {
    if (!selectedRoll) return;
    const payload = payloadForRoll(selectedRoll);

    try {
      await navigator.clipboard.writeText(payload);
      setNfcNote("Contenido de etiqueta copiado.");
    } catch {
      setNfcNote(`Contenido de etiqueta: ${payload}`);
    }
  }

  function openQrScanner() {
    setManualQrPayload("");
    setPendingQrPayload("");
    setQrScanNote("Preparando cámara...");
    setShowQrScanner(true);
  }

  function submitManualQrPayload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!manualQrPayload.trim()) {
      setQrScanNote("Pegá el texto o link del QR para buscar el rollo.");
      return;
    }

    selectRollFromScannedPayload(manualQrPayload);
  }

  async function writeNfcTag() {
    if (!selectedRoll) return;
    if (!("NDEFReader" in window)) {
      setNfcNote("Este navegador no soporta Web NFC. Usá el QR como respaldo.");
      return;
    }

    try {
      const ndef = new NDEFReader();
      const rollPayload = payloadForRoll(selectedRoll);
      const urlPayload = `${window.location.origin}/?roll=${encodeURIComponent(selectedRoll.id)}`;
      await ndef.write({
        records: [
          { recordType: "url", data: urlPayload },
          { recordType: "text", data: rollPayload }
        ]
      });
      setNfcNote(`Etiqueta NFC escrita para ${selectedRoll.color_name}.`);
    } catch (error) {
      setNfcNote(error instanceof Error ? error.message : "No se pudo escribir la etiqueta NFC.");
    }
  }

  async function scanNfcTag() {
    if (!("NDEFReader" in window)) {
      const message = "Este navegador no soporta Web NFC. Probá con Android + Chrome o escaneá el QR.";
      setNfcNote(message);
      if (showQrScanner) setQrScanNote(message);
      return;
    }

    try {
      const ndef = new NDEFReader();
      await ndef.scan();
      setNfcNote("Acercá la etiqueta NFC al celular.");
      if (showQrScanner) setQrScanNote("Acercá la etiqueta NFC al celular.");

      ndef.onreading = (event) => {
        const decoder = new TextDecoder();
        const readable = event.message.records
          .map((record) => (record.data ? decoder.decode(record.data) : ""))
          .join(" ");
        const found = rolls.find((roll) => payloadMatchesRoll(roll, readable));
        if (found) {
          setSelectedId(found.id);
          const message = `Rollo detectado: ${found.brand} ${found.color_name}.`;
          setNfcNote(message);
          if (showQrScanner) {
            setQrScanNote(message);
            closeQrScanner();
            setScanActionRollId(found.id);
          }
        } else {
          const message = "Leí la etiqueta, pero no encontré ese rollo en el inventario.";
          setNfcNote(message);
          if (showQrScanner) {
            setPendingQrPayload(readable.trim());
            setQrScanNote("Leí una etiqueta NFC nueva. Podés crear un rollo y dejarla vinculada.");
          }
        }
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo leer la etiqueta NFC.";
      setNfcNote(message);
      if (showQrScanner) setQrScanNote(message);
    }
  }

  async function sendMagicLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSendingMagicLink) return;

    const email = authEmail.trim();

    if (!isValidEmail(email)) {
      setAuthNote("Escribí un correo válido para enviarte el enlace.");
      return;
    }

    setIsSendingMagicLink(true);
    setAuthNote("Enviando enlace seguro...");

    try {
      const client = supabase ?? await initializeSupabaseClient();
      setSupabase(client);
      setSupabaseConfig(getSupabaseConfigStatus());

      if (!client) {
        setAuthNote("Supabase no está configurado en este deployment.");
        return;
      }

      const emailRedirectTo = getAuthRedirectUrl();
      setAuthRedirectUrl(emailRedirectTo);

      const { error } = await withTimeout(
        client.auth.signInWithOtp({
          email,
          options: {
            emailRedirectTo
          }
        }),
        "Supabase no respondió a tiempo. Revisá conexión o probá abrir la app fuera de WhatsApp."
      );

      setAuthNote(
        error
          ? `No se pudo enviar el enlace: ${error.message}`
          : `Listo. Revisá tu correo. El enlace vuelve a ${emailRedirectTo}`
      );
    } catch (error) {
      setAuthNote(error instanceof Error ? error.message : "No se pudo enviar el enlace seguro.");
    } finally {
      setIsSendingMagicLink(false);
    }
  }

  async function signOut() {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSignedInEmail("");
    setSignedInUserId("");
    setUserProfile(defaultUserProfile());
    setSyncNote("Sesión cerrada");
    setShowProfile(false);
  }

  function goToWeighing() {
    // Archived rolls are excluded: saving a balance would reactivate them.
    const target = (selectedRoll && selectedRoll.status !== "archived" ? selectedRoll : undefined)
      ?? rolls.find((roll) => roll.status !== "archived");
    if (!target) {
      setSyncNote("Agregá o seleccioná un rollo antes de pesar.");
      return;
    }
    openBalance(target.id, "scale");
  }

  function openAccount() {
    setProfileInitialView("home");
    if (signedInEmail) {
      setShowProfile(true);
      return;
    }

    if (showLogin) {
      setShowLogin(false);
      return;
    }

    setShowLogin(true);
    window.setTimeout(() => {
      document.getElementById("auth-email")?.focus();
    }, 100);
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const rollId = params.get("roll");
    // QR / NFC deep link: open that roll's details directly (#101).
    if (rollId) { setSelectedId(rollId); setWorkspaceView("inventory"); setShowRollDetail(true); }
  }, []);

  const brands = ["Todos", ...Array.from(new Set([...brandOptions, ...rolls.map((roll) => roll.brand)]))];
  const materials = [
    "Todos",
    ...Array.from(new Set([...materialOptions, ...rolls.map((roll) => roll.material)]))
  ];
  const availableLineOptions = lineOptionsByMaterial[draft.material] ?? ["Genérico"];
  const selectedCostPerGram = selectedRoll?.filament_cost_amount && selectedRoll.initial_weight_g
    ? Number(selectedRoll.filament_cost_amount) / Number(selectedRoll.initial_weight_g)
    : null;
  const selectedRemainingValue = selectedRoll?.filament_cost_amount != null && selectedRoll.initial_weight_g
    ? Number(selectedRoll.available_weight_g) / Number(selectedRoll.initial_weight_g) * Number(selectedRoll.filament_cost_amount)
    : null;
  // "Consumido" is the recorded usage cost (production + individual) in the roll's
  // own currency; what the original cost does not explain is shown apart as
  // adjustments, never labelled as consumption (#101).
  const selectedMovementTotals = movementTotals(selectedMovements);
  const selectedConsumedValue = selectedRoll && selectedRoll.filament_cost_amount != null
    ? selectedMovementTotals.costByCurrency[selectedRoll.currency] ?? 0
    : null;
  const selectedAdjustedValue = selectedRoll?.filament_cost_amount != null && selectedRemainingValue !== null && selectedConsumedValue !== null
    ? Math.round((Number(selectedRoll.filament_cost_amount) - selectedRemainingValue - selectedConsumedValue) * 100) / 100
    : null;
  const isDemoMode = dataMode === "demo";
  const workspaceSection: WorkspaceSection = showSupplies ? "supplies" : showProjects ? "projects" : showPurchaseOrders ? "purchases"
    : showSpools ? "spools" : showReport ? "reports" : showProfile ? profileInitialView === "production" ? "costs" : "account" : showLogin ? "account"
    : showQrScanner ? "scan" : balanceRollId ? "weigh" : workspaceView;
  function navigateWorkspace(section: WorkspaceSection) {
    setShowWorkspaceMenu(false);
    if (section === "supplies") setShowSupplies(true);
    else if (section === "projects") setShowProjects(true);
    else if (section === "purchases") setShowPurchaseOrders(true);
    else if (section === "spools") { setSpoolView("inventory"); setShowSpools(true); }
    else if (section === "reports") void openReport();
    else if (section === "account") openAccount();
    else if (section === "costs") { setProfileInitialView("production"); setShowProfile(true); }
    else if (section === "scan") openQrScanner();
    else if (section === "weigh") goToWeighing();
    else {
      setWorkspaceView(section === "home" ? "home" : section === "production" ? "production" : "inventory");
      document.getElementById("inicio")?.scrollIntoView({ block: "start" });
    }
  }
  const isAuthRedirectLocal =
    authRedirectUrl.includes("localhost") || authRedirectUrl.includes("127.0.0.1");

  if (isLoading) {
    return (
      <main className="app-shell">
        <section className="hero">
          <ProperSignature />
          <p className="eyebrow">Inventario 3D</p>
          <h1>Cargando filamentos...</h1>
        </section>
      </main>
    );
  }

  function newestRoll<R extends FilamentRoll>(items: readonly R[]) {
    return items.reduce((latest, roll) => (roll.created_at ?? "") > (latest.created_at ?? "") ? roll : latest, items[0]);
  }

  function openProjectFromRestock(projectId: string) {
    setRestockView(null);
    setProjectFocusId(projectId);
    setShowProjects(true);
  }

  function openRollFromRestock(rollId: string) {
    setRestockView(null);
    openRollDetail(rollId);
  }

  // INV-REPL-01 (#102): one compact card per exact filament profile.
  function renderRestockCard(group: ProfileGroup<FilamentRoll>) {
    const latest = newestRoll(group.rolls);
    const name = `${latest.brand} ${latest.color_name}`;
    const grams = (value: number) => formatNumber(value, spoolLanguage, { maximumFractionDigits: 0 });
    const need = group.need ?? "backed";
    return (
      <article className={`restock-card restock-${need}`} key={group.key} data-profile-key={group.key}>
        <div className="restock-card-main">
          <span className="restock-swatch" style={{ backgroundColor: latest.color_hex }} aria-hidden="true" />
          <div className="restock-identity">
            <h4>{latest.color_name}</h4>
            <p>{latest.brand} · {latest.material} · {latest.product_line || spoolText("restock.noLine")}</p>
          </div>
          <span className={`restock-status restock-status-${need}`}>{spoolText(`restock.status.${need}`)}</span>
        </div>
        <div className="restock-facts">
          <strong>{spoolText("restock.total", { grams: grams(group.totalGrams) })}</strong>
          <span>{spoolText("restock.threshold", { grams: grams(group.thresholdGrams) })}</span>
          <span className="restock-hex">{latest.color_hex.toUpperCase()}</span>
          <span>{group.rolls.length === 1
            ? spoolText("restock.rollsOne")
            : spoolText("restock.rolls", { count: group.rolls.length, low: group.lowCount, empty: group.emptyCount })}</span>
        </div>
        <details className="restock-rolls">
          <summary>{spoolText("restock.showRolls", { count: group.rolls.length })}</summary>
          <ul>
            {group.rolls.map((roll) => {
              const level = inventoryLevelForRoll(roll);
              return (
                <li key={roll.id}>
                  <button type="button" onClick={() => openRollDetail(roll.id)} aria-label={spoolText("restock.rollOpen", { code: rollShortCode(roll.id) })}>
                    <span className="roll-code">{rollShortCode(roll.id)}</span>
                    <span>{grams(Number(roll.available_weight_g))} g</span>
                    <small className={inventoryLevelClass(level)}>{inventoryLevelLabels[level]}</small>
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
        <div className="restock-actions">
          <button className="primary-action" type="button" aria-label={spoolText("restock.reorderLabel", { name })} onClick={() => reorderFromRoll(latest)}>
            <ShoppingCart size={15} aria-hidden="true" /><span>{spoolText("restock.reorder")}</span>
          </button>
          <button className="secondary-action" type="button" aria-label={spoolText("restock.historyLabel", { name })} onClick={() => setRestockView({ kind: "history", key: group.key })}>
            <History size={15} aria-hidden="true" /><span>{spoolText("restock.history")}</span>
          </button>
          <button className="secondary-action" type="button" aria-label={spoolText("restock.projectsLabel", { name })} onClick={() => setRestockView({ kind: "projects", key: group.key })}>
            <FolderKanban size={15} aria-hidden="true" /><span>{spoolText("restock.projects")}</span>
          </button>
          <button className="secondary-action restock-where" type="button" disabled title={spoolText("restock.whereHelp")} aria-describedby="restock-where-help">
            <Store size={15} aria-hidden="true" /><span>{spoolText("restock.where")}</span>
          </button>
        </div>
      </article>
    );
  }

  return (
    <div className="app-shell workspace-shell" id="inicio">
      <header className="account-strip">
        <a className="account-brand" href="#inicio" aria-label="Ir al inicio" onClick={() => navigateWorkspace("home")}>
          <ProperWordmark />
        </a>
        <form className="workspace-search" role="search" onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          setQuery(String(data.get("search") || "")); setBrandFilter("Todos"); setMaterialFilter("Todos"); setLowOnly(false);
          setWorkspaceView("inventory");
        }}>
          <Search size={18} aria-hidden="true" />
          <input name="search" aria-label="Buscar en inventario" placeholder="Buscar filamento…" />
          <button type="submit" aria-label="Buscar"><Search size={17} aria-hidden="true" /></button>
        </form>
        <div className="account-menu">
          <button
            className="account-access"
            type="button"
            onClick={openAccount}
            aria-expanded={!signedInEmail && showLogin}
            aria-controls={!signedInEmail ? "login-panel" : undefined}
          >
            {signedInEmail ? <UserRound size={18} aria-hidden="true" /> : <LogIn size={18} aria-hidden="true" />}
            <span>
              <strong>{signedInEmail ? "Perfil" : "Iniciar sesión"}</strong>
              <small>{signedInEmail || "Sincronizá tu inventario"}</small>
            </span>
          </button>

          {!signedInEmail && showLogin && (
            <section className="panel auth-panel auth-popover" id="login-panel" aria-label="Iniciar sesión">
              <div className="auth-panel-head">
                <div>
                  <p className="eyebrow">{supabaseConfig.isConfigured ? "Cuenta segura" : "Configuración"}</p>
                  <h2>{supabaseConfig.isConfigured ? "Entrá a Proper" : "Conectá Supabase"}</h2>
                </div>
                <button className="modal-close" type="button" onClick={() => setShowLogin(false)} aria-label="Cerrar inicio de sesión">
                  <X size={17} aria-hidden="true" />
                </button>
              </div>
              <ProperSignature />
              {supabaseConfig.isConfigured ? (
                <form onSubmit={sendMagicLink} noValidate>
                  <label htmlFor="auth-email">Correo electrónico</label>
                  <input
                    id="auth-email"
                    type="email"
                    value={authEmail}
                    onChange={(event) => setAuthEmail(event.target.value)}
                    placeholder="nombre@correo.com"
                    autoComplete="email"
                    disabled={isSendingMagicLink}
                    required
                  />
                  <button type="submit" disabled={isSendingMagicLink} aria-busy={isSendingMagicLink}>
                    {isSendingMagicLink ? "Enviando..." : "Enviar enlace seguro"}
                  </button>
                  <p className="auth-help">Enlace de un solo uso. Sin contraseña.</p>
                  <p className="auth-redirect">
                    El enlace vuelve a <code>{authRedirectUrl || "detectando URL..."}</code>
                  </p>
                  {isAuthRedirectLocal && (
                    <p className="auth-warning">
                      Desde celular no usés localhost. Abrí el preview de Vercel para que el enlace vuelva al teléfono.
                    </p>
                  )}
                  {authNote && <p className="auth-result" role="status">{authNote}</p>}
                </form>
              ) : (
                <div className="auth-config-missing">
                  <p>Supabase no está configurado para este deployment.</p>
                  <ul>
                    {!supabaseConfig.hasUrl && <li>Falta URL: NEXT_PUBLIC_SUPABASE_URL o SUPABASE_URL</li>}
                    {!supabaseConfig.hasPublishableKey && (
                      <li>Falta public key: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, NEXT_PUBLIC_SUPABASE_ANON_KEY o SUPABASE_ANON_KEY</li>
                    )}
                  </ul>
                  <p>
                    Para magic links desde el cel, el redirect autorizado debe incluir el dominio donde abriste la app.
                  </p>
                  <p className="auth-redirect">
                    URL actual: <code>{authRedirectUrl || "detectando URL..."}</code>
                  </p>
                </div>
              )}
            </section>
          )}
        </div>
      </header>

      <div className="workspace-layout">
      <aside className="workspace-sidebar" aria-label="Navegación lateral">
        <AppNavigation active={workspaceSection} onSelect={navigateWorkspace} />
      </aside>
      <main className="workspace-content" data-view={workspaceView}>
      {workspaceView === "home" && <WorkspaceDashboard displayName={userProfile.display_name || ""} rolls={rolls} projects={projects} runs={productionRuns} orders={purchaseOrders} onNavigate={navigateWorkspace}
        inventoryValue={<InventoryValueCards {...inventoryValue} mode={dataMode} onRefresh={inventoryValue.refresh} onDetails={() => setShowValueDetails(true)} />} />}
      {workspaceView === "production" && <ProductionOverview runs={productionRuns} onProjects={() => setShowProjects(true)} />}
      <section className="hero">
        <div>
          <p className="eyebrow">Inventario 3D</p>
          <h1 id="workspace-title" tabIndex={-1}>Tu inventario</h1>
          <p className="hero-copy">
            Materiales en orden, para crear y producir.
          </p>
        </div>
        <div className="hero-actions">
          <button className="icon-action" type="button" aria-haspopup="dialog" onClick={() => setShowAddActions(true)}>
            <Plus size={22} aria-hidden="true" />
            <span>Agregar</span>
          </button>
        </div>
      </section>

      {workspaceView === "inventory" && <InventoryValueCards {...inventoryValue} mode={dataMode} onRefresh={inventoryValue.refresh} onDetails={() => setShowValueDetails(true)} />}
      <section className="metrics" aria-label="Resumen">
        <article>
          <PackagePlus size={18} aria-hidden="true" />
          <strong>{dashboard.rollCount}</strong>
          <span>rollos</span>
        </article>
        <article>
          <Weight size={18} aria-hidden="true" />
          <strong>{Math.round(dashboard.totalWeight)} g</strong>
          <span>disponibles</span>
        </article>
        <article>
          <AlertTriangle size={18} aria-hidden="true" />
          <strong>{dashboard.manualOpeningBalanceCount}</strong>
          <span>saldo inicial</span>
        </article>
        <article>
          <AlertTriangle size={18} aria-hidden="true" />
          <strong>{dashboard.restockCount}</strong>
          <span>{spoolText("restock.metric")}</span>
        </article>
        <article>
          <Sparkles size={18} aria-hidden="true" />
          <strong>{dashboard.materialCount}</strong>
          <span>materiales</span>
        </article>
        <article>
          <PackagePlus size={18} aria-hidden="true" />
          <strong>{emptySpools.length}</strong>
          <span>spools vacíos</span>
        </article>
      </section>

      <p className={`sync-note sync-${dataMode}`} role={dataMode === "error" ? "alert" : "status"}>
        {dataMode === "error" || dataMode === "demo" ? (
          <AlertTriangle size={15} aria-hidden="true" />
        ) : (
          <Check size={15} aria-hidden="true" />
        )}
        {syncNote}
      </p>

      {isDemoMode && (
        <section className="panel demo-banner" aria-label="Datos de demostración">
          <div>
            <strong>Datos de muestra</strong>
            <p>Estos rollos son ejemplos para probar la app. Al iniciar sesión, se carga solamente tu inventario real de Supabase.</p>
          </div>
          <button type="button" onClick={openAccount}>
            {supabaseConfig.isConfigured ? "Entrar" : "Configurar Supabase"}
          </button>
        </section>
      )}

      {dataMode === "error" && (
        <section className="panel data-error" aria-label="Error de conexión">
          <div>
            <strong>Tu inventario está protegido</strong>
            <p>No cargamos ejemplos ni copias antiguas mientras tu sesión está activa.</p>
          </div>
          <button type="button" onClick={() => setAuthVersion((value) => value + 1)}>Reintentar</button>
        </section>
      )}

      {showAddActions && <AddActionsModal onClose={() => setShowAddActions(false)} onSelect={(action) => {
        setShowAddActions(false);
        if (action === "filament") setShowAdd(true);
        else {
          setSpoolView(action === "create-spool" ? "create" : action === "assign-spool" ? "assign" : "inventory");
          setShowSpools(true);
        }
      }} />}

      {showAdd && (
        <ModalFrame className="add-panel" title="Nuevo rollo" titleId="add-roll-title" eyebrow="Inventario"
          busy={isAddingRoll} onClose={closeAddRoll}>
            <form className="form-grid" onSubmit={addRoll} aria-busy={isAddingRoll}>
            {pendingQrPayload && (
              <div className="pending-qr-banner wide">
                <strong>Etiqueta QR lista</strong>
                <span>Este rollo quedará vinculado al QR escaneado.</span>
              </div>
            )}
            <label>
              Marca
              <select
                name="brand"
                value={draft.brand}
                onChange={(event) => setDraft({ ...draft, brand: event.target.value })}
              >
                {brandOptions.map((brand) => (
                  <option key={brand} value={brand}>{brand}</option>
                ))}
              </select>
            </label>
            <label>
              Material
              <select
                name="material"
                value={draft.material}
                onChange={(event) => {
                  const material = event.target.value;
                  setDraft({
                    ...draft,
                    material,
                    product_line: lineOptionsByMaterial[material]?.[0] ?? "Genérico"
                  });
                }}
              >
                {materialOptions.map((material) => (
                  <option key={material} value={material}>{material}</option>
                ))}
              </select>
            </label>
            <label>
              Línea
              <select
                name="product_line"
                value={draft.product_line ?? ""}
                onChange={(event) => setDraft({ ...draft, product_line: event.target.value })}
              >
                {availableLineOptions.map((line) => (
                  <option key={line} value={line}>{line}</option>
                ))}
              </select>
            </label>
            <label>
              Color
              <input name="color_name" required placeholder="Grass Green, Negro, Dorado..." />
            </label>
            <fieldset className="color-helper wide">
              <legend>Color visual y HEX</legend>
              <div className="color-inputs">
                <input
                  className="color-picker"
                  type="color"
                  value={draft.color_hex}
                  onChange={(event) => setDraft({ ...draft, color_hex: event.target.value })}
                  aria-label="Elegir color visualmente"
                />
                <input
                  name="color_hex"
                  value={draft.color_hex}
                  onChange={(event) => setDraft({ ...draft, color_hex: event.target.value })}
                  pattern="#[0-9A-Fa-f]{6}"
                  placeholder="#22c55e"
                  aria-label="Código hexadecimal del color"
                />
              </div>
              <p>Elegí visualmente o tocá un color parecido. No tiene que ser exacto.</p>
              <div className="color-presets" aria-label="Colores rápidos">
                {colorPresets.map((color) => (
                  <button
                    key={color}
                    type="button"
                    className={draft.color_hex === color ? "selected" : ""}
                    style={{ backgroundColor: color }}
                    onClick={() => setDraft({ ...draft, color_hex: color })}
                    aria-label={`Usar color ${color}`}
                    title={color}
                  />
                ))}
              </div>
            </fieldset>
            <label>
              Peso inicial
              <input name="initial_weight_g" type="number" min="1" defaultValue={1000} />
            </label>
            <label>
              Peso disponible
              <input name="available_weight_g" type="number" min="0" defaultValue={1000} />
            </label>
            <label>
              Bajo desde
              <input name="low_threshold_g" type="number" min="0" defaultValue={200} />
            </label>
            <label>
              Ubicación
              <input name="location" placeholder="AMS Slot 2, SUNLU, Gaveta..." />
            </label>
            <label>
              Fecha de compra
              <input name="purchase_date" type="date" />
            </label>
            <label>
              Proveedor
              <input
                name="supplier_name"
                list="supplier-options"
                defaultValue={draft.supplier_name ?? "Maker Store"}
                placeholder="Maker Store, Pritonic..."
                required
              />
            </label>
            <label>
              Presentación
              <select
                name="package_type"
                value={draft.package_type}
                onChange={(event) => {
                  const packageType = event.target.value as PackageType;
                  setDraft({
                    ...draft,
                    package_type: packageType,
                    spool_cost_amount: packageType === "spooled" ? 1000 : 0
                  });
                }}
              >
                <option value="refill">Refill · sin spool</option>
                <option value="spooled">Con spool</option>
              </select>
            </label>
            <label>
              Precio total pagado
              <input
                name="price_amount"
                type="number"
                step="0.01"
                min="0"
                placeholder="12500"
                value={draft.price_amount ?? ""}
                onChange={(event) => setDraft({
                  ...draft,
                  price_amount: event.target.value ? Number(event.target.value) : null
                })}
              />
            </label>
            <label>
              Costo del spool
              <input
                name="spool_cost_amount"
                type="number"
                min="0"
                value={draft.spool_cost_amount}
                disabled={draft.package_type === "refill"}
                onChange={(event) => setDraft({ ...draft, spool_cost_amount: Number(event.target.value) })}
              />
            </label>
            <label>
              Moneda
              <select
                name="currency"
                value={draft.currency}
                onChange={(event) => setDraft({ ...draft, currency: event.target.value })}
              >
                <option value="CRC">CRC · colones</option>
                <option value="USD">USD · dólares</option>
              </select>
            </label>
            <div className="cost-preview wide">
              <span>Costo consumible</span>
              <strong>
                {draft.price_amount === null
                  ? "Ingresá el precio"
                  : `${draft.currency} ${Math.max(0, draft.price_amount - draft.spool_cost_amount).toLocaleString("es-CR")}`}
              </strong>
              <small>
                {draft.price_amount === null
                  ? ""
                  : `${(Math.max(0, draft.price_amount - draft.spool_cost_amount) / 1000).toLocaleString("es-CR")} por gramo`}
              </small>
            </div>
            <label className="wide">
              Secado / observaciones
              <textarea name="drying_notes" placeholder="Secado 4 h a 50 C, stringing, perfil..." />
            </label>
            <label className="wide">
              Foto URL
              <input name="photo_url" placeholder="https://..." />
            </label>
            <label className="wide">
              Link de compra
              <input name="purchase_url" placeholder="Amazon, Bambu Lab, tienda local..." />
            </label>
            <button className="primary-action wide" type="submit" disabled={isAddingRoll}>
              <PackagePlus size={18} aria-hidden="true" />
              {isAddingRoll ? "Guardando rollo y compra…" : "Guardar rollo"}
            </button>
            </form>
            <datalist id="supplier-options">
              {Array.from(new Set([...supplierOptions, ...suppliers.map((supplier) => supplier.name)])).map((supplier) => (
                <option key={supplier} value={supplier} />
              ))}
            </datalist>
        </ModalFrame>
      )}

      {showRollDetail && detailRoll && selectedRoll && (
        <ModalFrame title={selectedRoll.color_name} titleId="roll-detail-title" eyebrow={spoolText("rollDetail.eyebrow")}
          className="roll-detail-modal" onClose={closeRollDetail} closeLabel={spoolText("rollDetail.close")} lang={spoolLanguage}
          viewKey={selectedRoll.id}>
          <div className="roll-detail-hero">
            <span className="detail-swatch" style={{ backgroundColor: selectedRoll.color_hex }} aria-hidden="true" />
            <div className="roll-detail-hero-main">
              <div className="detail-badges">
                <p className={statusClass(selectedRoll.status)}>{statusLabels[selectedRoll.status]}</p>
                {selectedInventoryLevel && (
                  <span className={inventoryLevelClass(selectedInventoryLevel)}>
                    {inventoryLevelLabels[selectedInventoryLevel]}
                  </span>
                )}
                {isDemoMode && <span className="demo-pill">Muestra</span>}
                {selectedHasManualOpeningBalance && <span className="opening-balance-pill">Saldo inicial</span>}
              </div>
              <p>{selectedRoll.brand} · {selectedRoll.product_line || "Sin línea"} · {selectedRoll.material}</p>
              <small>{spoolText("balance.code", { code: rollShortCode(selectedRoll.id) })}</small>
            </div>
            <div className="roll-detail-balance">
              <span>{spoolText("rollDetail.balance")}</span>
              <strong>{Math.round(Number(selectedRoll.available_weight_g))} g</strong>
              <small>{spoolText("rollDetail.ofNominal", { grams: Math.round(Number(selectedRoll.initial_weight_g)) })}</small>
              <span className="progress-track" aria-hidden="true">
                <span className="progress-fill" style={{ width: `${Math.max(0, Math.min(100, Number(selectedRoll.available_weight_g) / Number(selectedRoll.initial_weight_g) * 100))}%` }} />
              </span>
            </div>
          </div>

          <div className="roll-detail-quick" role="group" aria-label={spoolText("rollDetail.quick")}>
            <button className="primary-action" type="button" onClick={() => openBalance(selectedRoll.id)}>
              <Weight size={17} aria-hidden="true" /> {spoolText("rollCard.balance")}
            </button>
            <button className="secondary-action" type="button" onClick={() => openConsumption(selectedRoll.id)}>
              <History size={17} aria-hidden="true" /> {spoolText("rollCard.consume")}
            </button>
            <button className="secondary-action" type="button" onClick={() => reorderFromRoll(selectedRoll)}>
              <ShoppingCart size={17} aria-hidden="true" /> Comprar de nuevo
            </button>
          </div>

          <div className="roll-detail-tabs" role="tablist" aria-label={spoolText("rollDetail.tabs")}>
            {ROLL_DETAIL_TABS.map((tab, index) => (
              <button key={tab} id={`roll-tab-${tab}`} type="button" role="tab" aria-selected={rollDetailTab === tab}
                aria-controls={`roll-panel-${tab}`} tabIndex={rollDetailTab === tab ? 0 : -1}
                className={rollDetailTab === tab ? "active" : ""}
                onClick={() => setRollDetailTab(tab)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                  event.preventDefault();
                  const next = ROLL_DETAIL_TABS[(index + (event.key === "ArrowRight" ? 1 : ROLL_DETAIL_TABS.length - 1)) % ROLL_DETAIL_TABS.length];
                  setRollDetailTab(next);
                  window.setTimeout(() => document.getElementById(`roll-tab-${next}`)?.focus(), 0);
                }}>
                {spoolText(`rollDetail.tab.${tab}` as MessageKey)}
              </button>
            ))}
          </div>

          <div className="roll-detail-panel" role="tabpanel" id={`roll-panel-${rollDetailTab}`} aria-labelledby={`roll-tab-${rollDetailTab}`}>
            {rollDetailTab === "summary" && (
              <>
                {!selectedRollPurchase && (
                  <p className="missing-purchase-alert">
                    <AlertTriangle size={16} aria-hidden="true" />
                    El costo de este rollo está incompleto porque no existe una compra en su historial.
                  </p>
                )}
                {selectedHasManualOpeningBalance && (
                  <p className="opening-balance-alert">
                    <AlertTriangle size={16} aria-hidden="true" />
                    Este rollo entró con saldo inicial cargado manualmente. Pesalo cuando podás para convertirlo en dato verificado.
                  </p>
                )}
                <div className="detail-facts">
                  <span>{Math.round(selectedRoll.available_weight_g)} g disponibles</span>
                  <span>{Math.round(selectedRoll.initial_weight_g)} g iniciales</span>
                  <span>{selectedRoll.location || "Sin ubicación"}</span>
                  <span>{selectedRoll.package_type === "refill" ? "Refill · sin spool" : "Comprado con spool"}</span>
                  <span>{selectedSpool ? `Spool ${selectedSpool.code}` : "Sin spool asignado"}</span>
                  <span>
                    {selectedCostPerGram === null
                      ? "Costo por gramo pendiente"
                      : `${formatMoney(selectedRoll.currency, selectedCostPerGram)} / g`}
                  </span>
                </div>
                {selectedRoll.drying_notes && <p className="notes">{selectedRoll.drying_notes}</p>}
              </>
            )}

            {rollDetailTab === "identity" && (
              <>
                <dl className="roll-detail-list">
                  <div><dt>{spoolText("rollDetail.brand")}</dt><dd>{selectedRoll.brand}</dd></div>
                  <div><dt>{spoolText("rollDetail.line")}</dt><dd>{selectedRoll.product_line || "Sin línea"}</dd></div>
                  <div><dt>{spoolText("rollDetail.material")}</dt><dd>{selectedRoll.material}</dd></div>
                  <div><dt>{spoolText("rollDetail.color")}</dt><dd><span className="mini-swatch" style={{ backgroundColor: selectedRoll.color_hex }} aria-hidden="true" /> {selectedRoll.color_name} · {selectedRoll.color_hex}</dd></div>
                  <div><dt>{spoolText("rollDetail.nominal")}</dt><dd>{Math.round(Number(selectedRoll.initial_weight_g))} g</dd></div>
                  <div><dt>{spoolText("rollDetail.threshold")}</dt><dd>{Math.round(Number(selectedRoll.low_threshold_g))} g</dd></div>
                  <div><dt>{spoolText("rollDetail.location")}</dt><dd>{selectedRoll.location || "Sin ubicación"}</dd></div>
                  <div><dt>{spoolText("rollDetail.presentation")}</dt><dd>{selectedRoll.package_type === "refill" ? "Refill · sin spool" : "Comprado con spool"}</dd></div>
                  <div><dt>{spoolText("rollDetail.spool")}</dt><dd>{selectedSpool ? `Spool ${selectedSpool.code}` : "Sin spool asignado"}</dd></div>
                  <div><dt>{spoolText("rollDetail.code")}</dt><dd>{rollShortCode(selectedRoll.id)}</dd></div>
                </dl>
                {selectedRoll.drying_notes && <p className="notes">{selectedRoll.drying_notes}</p>}
                <div className="detail-actions">
                  <button className="secondary-action" type="button" onClick={() => setEditingRollId(selectedRoll.id)}>
                    <Pencil size={16} aria-hidden="true" />
                    <span>Editar filamento</span>
                  </button>
                  <button className="secondary-action" type="button" onClick={() => setPrintProfileRollId(selectedRoll.id)}>
                    <SlidersHorizontal size={16} aria-hidden="true" />
                    <span>Perfiles de impresión</span>
                  </button>
                </div>
                {selectedRoll.photo_url && (
                  <div className="link-actions">
                    <a href={selectedRoll.photo_url} target="_blank" rel="noreferrer">
                      <Camera size={16} aria-hidden="true" />
                      Foto
                    </a>
                  </div>
                )}
              </>
            )}

            {rollDetailTab === "costs" && (
              <>
                {!selectedRollPurchase && (
                  <p className="missing-purchase-alert">
                    <AlertTriangle size={16} aria-hidden="true" />
                    El costo de este rollo está incompleto porque no existe una compra en su historial.
                  </p>
                )}
                <section className="value-summary" aria-label="Valor del rollo">
                  <article>
                    <span>Compra original</span>
                    <strong>
                      {selectedRoll.price_amount == null
                        ? "Sin precio"
                        : formatMoney(selectedRoll.currency, Number(selectedRoll.price_amount))}
                    </strong>
                    <small>{selectedRoll.package_type === "spooled" ? "Incluye spool" : "Solo filamento"}</small>
                  </article>
                  <article>
                    <span>Filamento consumible</span>
                    <strong>
                      {selectedRoll.filament_cost_amount == null
                        ? "Sin dato"
                        : formatMoney(selectedRoll.currency, Number(selectedRoll.filament_cost_amount))}
                    </strong>
                    <small>
                      {selectedRoll.spool_cost_amount > 0
                        ? `${formatMoney(selectedRoll.currency, Number(selectedRoll.spool_cost_amount))} separado del spool`
                        : "Sin costo de spool separado"}
                    </small>
                  </article>
                  <article>
                    <span>Valor restante</span>
                    <strong>
                      {selectedRemainingValue == null
                        ? "Pendiente"
                        : formatMoney(selectedRoll.currency, selectedRemainingValue)}
                    </strong>
                    <small>
                      {selectedCostPerGram === null
                        ? "Registrá costo para calcularlo"
                        : `${formatMoney(selectedRoll.currency, selectedCostPerGram)} / g`}
                    </small>
                  </article>
                  <article>
                    <span>{spoolText("rollDetail.consumedRecorded")}</span>
                    <strong>{selectedConsumedValue == null ? "Pendiente" : formatMoney(selectedRoll.currency, selectedConsumedValue)}</strong>
                    <small>{spoolText("rollDetail.consumedHelp")}</small>
                  </article>
                  <article>
                    <span>{spoolText("rollDetail.adjusted")}</span>
                    <strong>{selectedAdjustedValue == null ? "Pendiente" : formatMoney(selectedRoll.currency, selectedAdjustedValue)}</strong>
                    <small>{spoolText("rollDetail.adjustedHelp")}</small>
                  </article>
                </section>
                <div className="detail-actions">
                  <button className="secondary-action" type="button" onClick={() => setPurchaseHistoryRollId(selectedRoll.id)}>
                    <History size={16} aria-hidden="true" />
                    <span>Compras anteriores</span>
                  </button>
                  {selectedRollPurchase ? (
                    <button className="secondary-action" type="button" onClick={() => setCorrectingPurchaseId(selectedRollPurchase.original.id)}>
                      <ReceiptText size={16} aria-hidden="true" />
                      <span>Corregir compra</span>
                    </button>
                  ) : (
                    <button className="secondary-action missing-purchase-action" type="button" onClick={() => setMissingPurchaseRollId(selectedRoll.id)}>
                      <AlertTriangle size={16} aria-hidden="true" />
                      <span>Registrar compra faltante</span>
                    </button>
                  )}
                  <button className="secondary-action" type="button" onClick={() => reorderFromRoll(selectedRoll)}>
                    <ShoppingCart size={16} aria-hidden="true" />
                    <span>Comprar de nuevo</span>
                  </button>
                </div>
                {selectedRoll.purchase_url && (
                  <div className="link-actions">
                    <a href={selectedRoll.purchase_url} target="_blank" rel="noreferrer">
                      <LinkIcon size={16} aria-hidden="true" />
                      Comprar
                    </a>
                  </div>
                )}
              </>
            )}

            {rollDetailTab === "movements" && (
              <>
                <div className="detail-actions">
                  <button className="secondary-action" type="button" onClick={() => openBalance(selectedRoll.id)}>
                    <Weight size={16} aria-hidden="true" />
                    <span>{spoolText("balance.modeNet")}</span>
                  </button>
                  <button className="secondary-action" type="button" onClick={() => openBalance(selectedRoll.id, "scale")}>
                    <Weight size={16} aria-hidden="true" />
                    <span>{spoolText("balance.modeScale")}</span>
                  </button>
                </div>
                {selectedRoll.status !== "archived" && (
                  <button className="primary-action" type="button" onClick={() => openConsumption(selectedRoll.id)}>
                    <History size={18} aria-hidden="true" /> {spoolText("rollCard.consume")}
                  </button>
                )}
                <RollMovements movements={selectedMovements} lang={spoolLanguage} />
                {selectedSpool && (
                  <button
                    className="secondary-action"
                    type="button"
                    disabled={Boolean(pendingSpoolAction)}
                    onClick={() => releaseSpool(selectedRoll)}
                  >
                    {pendingSpoolAction === `release:${selectedSpool.id}`
                      ? `Liberando ${selectedSpool.code}…`
                      : `Liberar ${selectedSpool.code} como spool vacío`}
                  </button>
                )}
              </>
            )}

            {rollDetailTab === "labels" && (
              <>
                <p className="form-help">{spoolText("rollDetail.labelsHelp")}</p>
                <div className="qr-nfc">
                  <div className="qr-box">
                    {qrDataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={qrDataUrl} alt={`QR del rollo ${selectedRoll.color_name}`} />
                    ) : (
                      <QrCode size={80} aria-hidden="true" />
                    )}
                  </div>
                  <div className="nfc-actions">
                    <button type="button" onClick={copySelectedRollPayload}>
                      <QrCode size={18} aria-hidden="true" />
                      Copiar etiqueta
                    </button>
                    <button type="button" onClick={writeNfcTag}>
                      <Nfc size={18} aria-hidden="true" />
                      Escribir NFC
                    </button>
                    <button type="button" onClick={scanNfcTag}>
                      <ScanLine size={18} aria-hidden="true" />
                      Leer NFC
                    </button>
                    {nfcNote && <p>{nfcNote}</p>}
                  </div>
                </div>
              </>
            )}
          </div>
        </ModalFrame>
      )}

      {consumeRoll && (
        <ConsumptionModal
          key={`${signedInUserId || "local"}:${consumeRoll.id}`}
          roll={consumeRoll}
          projects={projects}
          requirements={projectRequirements}
          pending={dataMode === "authenticated" ? pendingConsumption : null}
          isSaving={savingConsumptionOwner !== null && savingConsumptionOwner === (signedInUserId || "local")}
          message={syncNote}
          isDemo={isDemoMode}
          lang={spoolLanguage}
          today={new Date().toLocaleDateString("en-CA")}
          formatAmount={formatMoney}
          onSave={async (payload, before) => {
            const outcome = await saveConsumption(payload, before);
            if (outcome === "saved") setConsumeRollId("");
            return outcome;
          }}
          onRetry={retryConsumption}
          onDiscard={discardConsumption}
          onContinueProject={continueConsumptionProject}
          onClose={() => setConsumeRollId("")}
        />
      )}

      {balanceRoll && (
        <RollBalanceModal
          key={`${signedInUserId || "local"}:${balanceRoll.id}:${balanceMode}`}
          roll={balanceRoll}
          rolls={rolls.filter((roll) => roll.status !== "archived" || roll.id === balanceRoll.id)}
          spoolTypes={spoolTypes}
          defaultSpoolTypeId={balanceDefaults(balanceRoll).spoolTypeId}
          defaultTare={balanceDefaults(balanceRoll).tare}
          initialMode={balanceMode}
          pending={dataMode === "authenticated" ? pendingBalance : null}
          isSaving={savingBalanceOwner !== null && savingBalanceOwner === (signedInUserId || "local")}
          message={syncNote}
          isDemo={isDemoMode}
          lang={spoolLanguage}
          formatAmount={formatMoney}
          onSelectRoll={(rollId) => openBalance(rollId, balanceMode)}
          onSave={async (payload, before) => {
            const outcome = await saveRollBalance(payload, before);
            if (outcome === "saved") closeBalance();
            return outcome;
          }}
          onRetry={retryRollBalance}
          onDiscard={discardRollBalance}
          onClose={closeBalance}
        />
      )}

      {restockView && restockViewRolls.length > 0 && (() => {
        const latest = newestRoll(restockViewRolls);
        const subtitle = `${latest.brand} · ${latest.material} · ${latest.product_line || spoolText("restock.noLine")}`;
        return restockView.kind === "history" ? (
          <ModalFrame title={`${spoolText("restock.historyTitle")} · ${latest.color_name}`} titleId="restock-history-title" eyebrow={subtitle}
            className="restock-modal" onClose={() => setRestockView(null)}>
            <p className="restock-modal-scope">{spoolText("restock.historyScope", { count: restockViewRolls.length })}</p>
            <RollMovements movements={restockViewMovements} lang={spoolLanguage}
              rollLabel={(rollId) => {
                const roll = restockViewRolls.find((item) => item.id === rollId);
                return roll ? `${rollShortCode(roll.id)}${roll.status === "archived" ? ` · ${spoolText("restock.projectArchived")}` : ""}` : rollShortCode(rollId);
              }}
              onOpenProject={openProjectFromRestock} />
          </ModalFrame>
        ) : (
          <ModalFrame title={`${spoolText("restock.projectsTitle")} · ${latest.color_name}`} titleId="restock-projects-title" eyebrow={subtitle}
            className="restock-modal" onClose={() => setRestockView(null)}>
            <p className="restock-modal-scope">{spoolText("restock.projectsIntro")}</p>
            {restockViewProjects.length ? (
              <ul className="restock-projects">
                {restockViewProjects.map((item) => (
                  <li key={item.projectId}>
                    <div>
                      <strong>{item.name}</strong>{item.archived && <small className="restock-archived">{spoolText("restock.projectArchived")}</small>}
                      <p>{item.recipeLines ? spoolText("restock.projectRecipe", { grams: formatNumber(item.plannedGramsPerUnit, spoolLanguage, { maximumFractionDigits: 2 }) }) : spoolText("restock.projectNoRecipe")}</p>
                      <p>{item.runs
                        ? spoolText("restock.projectUsed", { grams: formatNumber(item.usedGrams, spoolLanguage, { maximumFractionDigits: 2 }),
                          runs: item.runs === 1 ? spoolText("restock.projectRunOne") : spoolText("restock.projectRunMany", { count: item.runs }) })
                        : item.extraGrams ? "" : spoolText("restock.projectUnused")}</p>
                      {item.extraGrams > 0 && <p>{spoolText("restock.projectExtra", { grams: formatNumber(item.extraGrams, spoolLanguage, { maximumFractionDigits: 2 }) })}</p>}
                    </div>
                    <button className="secondary-action" type="button" aria-label={spoolText("restock.projectOpenLabel", { name: item.name })}
                      onClick={() => openProjectFromRestock(item.projectId)}>
                      <FolderKanban size={15} aria-hidden="true" />{spoolText("restock.projectOpen")}
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="empty-state">{spoolText("restock.projectsEmpty")}</p>}
          </ModalFrame>
        );
      })()}

      {showQrScanner && (
        <div
          className="modal-backdrop qr-scan-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeQrScanner();
          }}
        >
          <section
            className="panel modal-panel qr-scan-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="qr-scan-title"
          >
            <div className="modal-head quick-weigh-head">
              <div>
                <p className="eyebrow">Cámara</p>
                <h2 id="qr-scan-title">Escanear rollo</h2>
              </div>
              <button
                className="modal-close"
                type="button"
                onClick={closeQrScanner}
                aria-label="Cerrar escáner"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="qr-scanner">
              <video ref={qrVideoRef} muted playsInline />
              <div className="qr-scan-frame" aria-hidden="true" />
            </div>

            <div className="qr-scan-content">
              <p className="qr-scan-note" role="status">{qrScanNote}</p>
              {pendingQrPayload && (
                <div className="pending-qr-card">
                  <span>Nueva etiqueta detectada</span>
                  <code>{pendingQrPayload}</code>
                  <button className="secondary-action" type="button" onClick={addRollFromScannedPayload}>
                    <PackagePlus size={18} aria-hidden="true" />
                    Agregar rollo con esta etiqueta
                  </button>
                </div>
              )}
              <form className="manual-qr-form" onSubmit={submitManualQrPayload}>
                <label>
                  Link o texto del QR
                  <input
                    value={manualQrPayload}
                    onChange={(event) => setManualQrPayload(event.target.value)}
                    placeholder="https://properformakers.vercel.app/?roll=..."
                    inputMode="url"
                  />
                </label>
                <button className="secondary-action" type="submit">Buscar rollo</button>
              </form>
              <button className="primary-action" type="button" onClick={scanNfcTag}>
                <Nfc size={18} aria-hidden="true" />
                Leer NFC
              </button>
            </div>
          </section>
        </div>
      )}

      {scanActionRoll && (
        <div
          className="modal-backdrop scan-actions-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) closeScanActions();
          }}
        >
          <section
            className="panel modal-panel scan-actions-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="scan-actions-title"
          >
            <div className="modal-head quick-weigh-head">
              <div>
                <p className="eyebrow">Rollo detectado</p>
                <h2 id="scan-actions-title">{scanActionRoll.color_name}</h2>
              </div>
              <button
                className="modal-close"
                type="button"
                onClick={closeScanActions}
                aria-label="Cerrar acciones"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <div className="scan-roll-card">
              <span className="quick-weigh-swatch" style={{ backgroundColor: scanActionRoll.color_hex }} />
              <div>
                <strong>{scanActionRoll.brand} · {scanActionRoll.product_line || "Sin línea"}</strong>
                <span>{scanActionRoll.material} · {Math.round(Number(scanActionRoll.available_weight_g))} g disponibles</span>
                <small>{scanActionRoll.location || "Sin ubicación registrada"}</small>
              </div>
            </div>

            <div className="scan-action-grid">
              <button type="button" onClick={showScannedRollDetail}>
                <Search size={18} aria-hidden="true" />
                Ver ficha
              </button>
              <button type="button" onClick={weighScannedRoll}>
                <Weight size={18} aria-hidden="true" />
                Pesar
              </button>
              <button type="button" onClick={consumeScannedRoll}>
                <Pencil size={18} aria-hidden="true" />
                Consumo
              </button>
              <button type="button" onClick={copyScannedRollLink}>
                <LinkIcon size={18} aria-hidden="true" />
                Copiar link
              </button>
            </div>
          </section>
        </div>
      )}

      {printProfileRoll && (
        <FilamentPrintProfilesModal key={`${signedInUserId}:${printProfileRoll.id}`} roll={printProfileRoll}
          printers={printers} userId={signedInUserId} synced={usingSupabase && dataMode === "authenticated"}
          onClose={() => setPrintProfileRollId("")} />
      )}

      {editingRoll && (
        <RollEditModal
          roll={editingRoll}
          brandOptions={brandOptions}
          materialOptions={materialOptions}
          lineOptionsByMaterial={lineOptionsByMaterial}
          colorPresets={colorPresets}
          isSaving={isUpdatingRoll}
          onClose={() => setEditingRollId("")}
          onSave={updateRoll}
        />
      )}

      {purchaseHistoryRoll && (
        <ModalFrame
          title="Compras anteriores"
          titleId="filament-purchase-history-title"
          eyebrow="Inventario"
          onClose={() => setPurchaseHistoryRollId("")}
        >
          <p className="form-help">
            {purchaseHistoryRoll.brand} · {purchaseHistoryRoll.material} · {purchaseHistoryRoll.product_line || "Sin línea"} · {purchaseHistoryRoll.color_name}
          </p>
          {filamentPurchaseViews.length ? (
            <PurchasePriceHistory views={filamentPurchaseViews} currentRollId={purchaseHistoryRoll.id} />
          ) : (
            <p className="empty-state">Todavía no hay compras registradas para este filamento.</p>
          )}
        </ModalFrame>
      )}

      {correctingPurchase && (
        <PurchaseCorrectionModal
          originalPurchase={correctingPurchase.original}
          effectivePurchase={correctingPurchase.effective}
          correctionCount={correctingPurchase.correctionCount}
          supplierOptions={Array.from(new Set([
            ...supplierOptions,
            ...suppliers.map((supplier) => supplier.name)
          ]))}
          isSaving={isCorrectingPurchase}
          onClose={() => setCorrectingPurchaseId("")}
          onSave={correctPurchase}
        />
      )}

      {missingPurchaseRoll && (
        <MissingPurchaseModal
          roll={missingPurchaseRoll}
          supplierOptions={Array.from(new Set([
            ...supplierOptions,
            ...suppliers.map((supplier) => supplier.name)
          ]))}
          isSaving={isAddingMissingPurchase}
          onClose={() => setMissingPurchaseRollId("")}
          onSave={registerMissingPurchase}
        />
      )}

      {showSpools && (
        <ModalFrame className="spool-modal" titleId="spool-modal-title" eyebrow={spoolText("spools.eyebrow")}
          lang={spoolLanguage} closeLabel={spoolText("spools.close")}
          title={spoolView === "create" ? spoolText("spools.create") : spoolView === "assign" ? spoolText("spools.assign") : spoolText("spools.inventory")}
          viewKey={spoolView} busy={Boolean(pendingSpoolAction)} onClose={() => setShowSpools(false)}>
            <nav className="spool-view-nav" aria-label={spoolText("spools.navigation")}>
              <button type="button" aria-current={spoolView === "create" ? "page" : undefined} disabled={Boolean(pendingSpoolAction)} onClick={() => setSpoolView("create")}>{spoolText("spools.create")}</button>
              <button type="button" aria-current={spoolView === "assign" ? "page" : undefined} disabled={Boolean(pendingSpoolAction)} onClick={() => setSpoolView("assign")}>{spoolText("spools.assign")}</button>
              <button type="button" aria-current={spoolView === "inventory" ? "page" : undefined} disabled={Boolean(pendingSpoolAction)} onClick={() => setSpoolView("inventory")}>{spoolText("spools.inventory")}</button>
            </nav>
            <p className="spool-operation-note" role="status">
              {typeof syncMessage === "string" && spoolLanguage === "en"
                ? <>{spoolText("account.originalMessage")} <span lang="">{syncNote}</span></>
                : <>{spoolNoteText}{spoolNoteDetail !== undefined && <>: {typeof syncMessage !== "string" && syncMessage.detail !== undefined
                  ? <span lang="">{spoolNoteDetail}</span> : spoolNoteDetail}</>}</>}
            </p>

            <div className="spool-summary">
              <article><strong>{spoolAmount(spools.length)}</strong><span>{spoolText("spools.registered")}</span></article>
              <article><strong>{spoolAmount(emptySpools.length)}</strong><span>{spoolText("spools.emptyCount")}</span></article>
              <article><strong>{spoolAmount(spools.filter((spool) => spool.status === "in_use").length)}</strong><span>{spoolText("spools.activeCount")}</span></article>
              <article><strong>{spoolAmount(spools.filter((spool) => spool.status === "retired").length)}</strong><span>{spoolText("spools.retiredCount")}</span></article>
            </div>

            <form hidden={spoolView !== "create"} className="form-grid compact-form" onSubmit={addSpool} aria-busy={pendingSpoolAction === "create"}>
              <h3 className="wide">{spoolText("spools.register")}</h3>
              <label className="wide">
                {spoolText("spools.type")}
                <select
                  name="spool_type_id"
                  value={newSpoolTypeId}
                  onChange={(event) => setNewSpoolTypeId(event.target.value)}
                  disabled={Boolean(pendingSpoolAction)}
                >
                  <option value="">{spoolText("spools.customTare")}</option>
                  {spoolTypes.map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.manufacturer} · {type.name} · {spoolAmount(type.total_tare_g)} g ({spoolText(`spools.confidence.${type.tare_confidence}`).toLowerCase()})
                    </option>
                  ))}
                </select>
              </label>
              {newSpoolTypeId && (() => {
                const type = spoolTypes.find((item) => item.id === newSpoolTypeId);
                return type ? (
                  <p className="spool-type-reference wide">
                    <strong>{spoolText("spools.tareSummary", { weight: spoolAmount(type.total_tare_g), confidence: spoolText(`spools.confidence.${type.tare_confidence}`) })}</strong>
                    <span>{type.weight_source || spoolText("spools.sourceMissing")}{type.notes ? ` · ${type.notes}` : ""}</span>
                  </p>
                ) : null;
              })()}
              <label>
                {spoolText("spools.code")}
                <input name="code" required defaultValue={`SP-${String(spools.length + 1).padStart(3, "0")}`} disabled={Boolean(pendingSpoolAction)} />
              </label>
              <label>
                {spoolText("spools.brand")}
                <select name="brand" defaultValue="Bambu Lab" disabled={Boolean(newSpoolTypeId) || Boolean(pendingSpoolAction)}>
                  {brandOptions.map((brand) => <option key={brand} value={brand}>{spoolBrand(brand)}</option>)}
                </select>
              </label>
              <label>
                {spoolText("spools.material")}
                <select name="spool_material" defaultValue="Plástico reutilizable" disabled={Boolean(newSpoolTypeId) || Boolean(pendingSpoolAction)}>
                  {spoolMaterials.map((material) => <option key={material} value={material}>{spoolMaterial(material)}</option>)}
                </select>
              </label>
              <label>
                {spoolText("spools.tare")}
                <input name="tare_weight_g" type="number" min="0" step="0.01" placeholder={spoolText("spools.optionalTare")} disabled={Boolean(newSpoolTypeId) || Boolean(pendingSpoolAction)} />
              </label>
              <label>
                {spoolCost("CRC")}
                <input name="acquisition_cost" type="number" min="0" defaultValue="1000" disabled={Boolean(pendingSpoolAction)} />
              </label>
              <input name="currency" type="hidden" value="CRC" />
              <label>
                {spoolText("spools.notes")}
                <input name="notes" placeholder={spoolText("spools.notesExample")} disabled={Boolean(pendingSpoolAction)} />
              </label>
              <button className="primary-action wide" type="submit" disabled={Boolean(pendingSpoolAction)}>
                {pendingSpoolAction === "create" ? spoolText("spools.creating") : spoolText("spools.addEmpty")}
              </button>
            </form>

            <form hidden={spoolView !== "assign"} className="form-grid compact-form" onSubmit={assignSpool} aria-busy={pendingSpoolAction === "assign"}>
              <h3 className="wide">{spoolText("spools.assignHeading")}</h3>
              {(!unassignedRolls.length || !emptySpools.length) && <p className="form-help wide">
                {!unassignedRolls.length ? spoolText("spools.noUnassignedRolls") : spoolText("spools.noEmptySpools")}
              </p>}
              <label>
                {spoolText("spools.unassignedRoll")}
                <select name="roll_id" required disabled={!unassignedRolls.length || Boolean(pendingSpoolAction)}>
                  <option value="">{spoolText("spools.selectRoll")}</option>
                  {unassignedRolls.map((roll) => (
                    <option key={roll.id} value={roll.id}>{roll.brand} · {roll.product_line} · {roll.color_name}</option>
                  ))}
                </select>
              </label>
              <label>
                {spoolText("spools.emptySpool")}
                <select name="spool_id" required disabled={!emptySpools.length || Boolean(pendingSpoolAction)}>
                  <option value="">{spoolText("spools.selectSpool")}</option>
                  {emptySpools.map((spool) => (
                    <option key={spool.id} value={spool.id}>{spool.code} · {spoolBrand(spool.brand)}</option>
                  ))}
                </select>
              </label>
              <button className="primary-action wide" type="submit" disabled={!unassignedRolls.length || !emptySpools.length || Boolean(pendingSpoolAction)}>
                {pendingSpoolAction === "assign" ? spoolText("spools.assigning") : spoolText("spools.assign")}
              </button>
            </form>

            <div className="spool-list" hidden={spoolView !== "inventory"}>
              <h3>{spoolText("spools.inventoryHeading")}</h3>
              {spools.length ? spools.map((spool) => {
                const assignedRoll = rolls.find((roll) => roll.spool_id === spool.id);
                return (
                  <article key={spool.id} className={spool.status === "retired" ? "spool-item retired" : "spool-item"}>
                    <div className="spool-item-info"><strong>{spool.code}</strong><span>{spoolBrand(spool.brand)} · {spoolMaterial(spool.spool_material)}</span></div>
                    <div className="spool-item-status"><strong>{spoolText(`spools.status.${spool.status}`)}</strong><span>{assignedRoll ? `${assignedRoll.product_line || assignedRoll.material} · ${assignedRoll.color_name}` : spool.tare_weight_g ? spoolText("spools.tareValue", { weight: spoolAmount(spool.tare_weight_g) }) : spoolText("spools.noTare")}</span></div>
                    <div className="spool-actions">
                      <button type="button" disabled={Boolean(pendingSpoolAction)} onClick={() => setEditingSpoolId((current) => current === spool.id ? "" : spool.id)}>
                        {editingSpoolId === spool.id ? spoolText("spools.cancel") : spoolText("spools.edit")}
                      </button>
                      {assignedRoll && (
                        <button type="button" disabled={Boolean(pendingSpoolAction)} onClick={() => releaseSpool(assignedRoll)}>
                          {pendingSpoolAction === `release:${spool.id}` ? spoolText("spools.releasing") : spoolText("spools.removeFilament")}
                        </button>
                      )}
                      <button
                        className={spool.status === "retired" ? "restore" : "danger"}
                        type="button"
                        disabled={Boolean(pendingSpoolAction)}
                        onClick={() => toggleSpoolRetired(spool)}
                      >
                        {pendingSpoolAction === `retire:${spool.id}`
                          ? (spool.status === "retired" ? spoolText("spools.reactivating") : spoolText("spools.retiring"))
                          : (spool.status === "retired" ? spoolText("spools.reactivate") : spoolText("spools.retire"))}
                      </button>
                    </div>
                    {editingSpoolId === spool.id && (
                      <form className="spool-edit-form" onSubmit={(event) => updateSpool(event, spool)}>
                        <label>{spoolText("spools.code")}<input name="code" required defaultValue={spool.code} /></label>
                        <label className="wide">
                          {spoolText("spools.type")}
                          <select name="spool_type_id" defaultValue={spool.spool_type_id || ""}>
                            <option value="">{spoolText("spools.custom")}</option>
                            {spoolTypes.map((type) => (
                              <option key={type.id} value={type.id}>
                                {type.manufacturer} · {type.name} · {spoolAmount(type.total_tare_g)} g
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          {spoolText("spools.brand")}
                          <select name="brand" defaultValue={spool.brand || "Bambu Lab"}>
                            {spool.brand && !brandOptions.includes(spool.brand) && <option>{spool.brand}</option>}
                            {brandOptions.map((brand) => <option key={brand} value={brand}>{spoolBrand(brand)}</option>)}
                          </select>
                        </label>
                        <label>
                          {spoolText("spools.material")}
                          <select name="spool_material" defaultValue={spool.spool_material}>
                            {!Object.hasOwn(spoolMaterialKeys, spool.spool_material) && <option>{spool.spool_material}</option>}
                            {spoolMaterials.map((material) => <option key={material} value={material}>{spoolMaterial(material)}</option>)}
                          </select>
                        </label>
                        <label>{spoolText("spools.tare")}<input name="tare_weight_g" type="number" min="0" step="0.01" defaultValue={spool.tare_weight_g ?? ""} /></label>
                        <label>{spoolCost(spool.currency)}<input name="acquisition_cost" type="number" min="0" defaultValue={spool.acquisition_cost} /></label>
                        <label>{spoolText("spools.notes")}<input name="notes" defaultValue={spool.notes || ""} /></label>
                        <input name="currency" type="hidden" value={spool.currency} />
                        <p className="form-help wide">{spoolText("spools.referenceHelp")}</p>
                        <button className="primary-action wide" type="submit" disabled={Boolean(pendingSpoolAction)}>
                          {pendingSpoolAction === `update:${spool.id}` ? spoolText("spools.savingEdit") : spoolText("spools.saveEdit")}
                        </button>
                      </form>
                    )}
                  </article>
                );
              }) : <p className="empty-state">{spoolText("spools.emptyInventory")}</p>}
            </div>
        </ModalFrame>
      )}

      {signedInUserId && dataMode === "authenticated" && (
        <TesterFirstVisit key={`first-visit:${signedInUserId}`} userId={signedInUserId} onSignOut={signOut}
          onComplete={(savedPrinters) => {
            setPrinters(savedPrinters.map(normalizePrinter));
            setSyncNote("¡Bienvenido! Acceso de probador activado. Tus impresoras están en Perfil.");
          }} />
      )}

      {showProfile && (
        <ProfilePanel
          key={`profile:${signedInUserId || dataMode}`}
          initialView={profileInitialView}
          email={signedInEmail}
          userId={signedInUserId}
          mode={dataMode}
          localData={{
            user_profiles: [userProfile], filament_rolls: rolls, consumption_logs: logs,
            spools, spool_types: spoolTypes, weighing_events: weighingEvents, suppliers,
            purchase_history: purchases, purchase_corrections: purchaseCorrections,
            purchase_orders: purchaseOrders, purchase_order_items: purchaseOrderItems,
            purchase_order_payments: purchaseOrderPayments, print_projects: projects,
            project_filament_requirements: projectRequirements, project_components: projectComponents,
            production_runs: productionRuns, production_run_filaments: productionRunFilaments,
            production_run_components: productionRunComponents, production_run_costs: productionRunCosts, printers
          }}
          profile={userProfile}
          isSaving={isSavingProfile}
          printers={printers}
          isSavingPrinter={isSavingPrinter}
          printerStatusMessage={syncNote}
          onSavePrinter={savePrinter}
          onClose={() => setShowProfile(false)}
          onSave={saveProfile}
          onSignOut={signOut}
        />
      )}

      {hasValueDetails && <InventoryValueDetails key={signedInUserId} {...inventoryValue} userId={signedInUserId}
        onRefresh={inventoryValue.refresh} onClose={() => setShowValueDetails(false)} />}

      {showReport && (
        <InventoryReportModal
          rows={reportRows}
          mode={dataMode}
          isLoading={isLoadingReport}
          error={reportError}
          onClose={() => { setShowReport(false); inventoryValue.refresh(); }}
        />
      )}

      {showPurchaseOrders && (
        <PurchaseOrdersModal
          key={signedInUserId || "local"}
          purchases={effectivePurchases}
          rolls={rolls}
          initialLine={reorderSeed}
          pendingOrder={dataMode === "authenticated" ? summarizePendingPurchaseOrder(pendingPurchaseOrder, effectivePurchases) : null}
          onRetryPending={retryPendingPurchaseOrder}
          onDiscardPending={discardPendingPurchaseOrder}
          orders={purchaseOrders}
          items={purchaseOrderItems}
          payments={purchaseOrderPayments}
          baseCurrency={userProfile.base_currency}
          brandOptions={brandOptions}
          materialOptions={materialOptions}
          lineOptionsByMaterial={lineOptionsByMaterial}
          supplierNames={suppliers.map((supplier) => supplier.name)}
          operationNote={syncNote}
          mode={dataMode}
          isSaving={savingOrderOwner !== null && savingOrderOwner === (signedInUserId || "local")}
          onClose={() => { setShowPurchaseOrders(false); setReorderSeed(null); }}
          onCreate={createPurchaseOrder}
        />
      )}

      {showSupplies && <SuppliesModal supplies={dataMode === "authenticated" ? supplies : []}
        key={signedInUserId || "local"} pendingKey={`proper-supply-pending:${signedInUserId || "local"}`}
        movements={dataMode === "authenticated" ? supplyMovements : []} authenticated={dataMode === "authenticated"}
        baseCurrency={userProfile.base_currency} onSave={saveSupply} onClose={()=>setShowSupplies(false)} />}

      {showProjects && (
        <ProjectsModal
          key={signedInUserId || "local"}
          initialRun={consumeRun ?? undefined}
          renderQuotation={supabase && signedInUserId && dataMode === "authenticated" ? (projectId, onBack) => (
            <QuotationModal key={signedInUserId} ownerId={signedInUserId}
              sellerName={userProfile.billing_name || userProfile.display_name || ""}
              currency={userProfile.base_currency === "USD" || userProfile.base_currency === "EUR" ? userProfile.base_currency : "CRC"}
              projects={projects.map((project) => ({
                id: project.id,
                description: project.version ? `${project.name} · v${project.version}`.slice(0, 220) : project.name,
                colors: [...new Set(projectRequirements.filter((item) => item.project_id === project.id)
                  .sort((a, b) => a.position - b.position).map((item) => item.color_name))].join(", ").slice(0, 300)
              }))}
              initialProjectId={projectId} onClose={onBack}
              onSave={(attempt) => saveQuotation(supabase, signedInUserId, attempt)}
              onList={(before) => listQuotationVersions(supabase, signedInUserId, before)}
            />
          ) : undefined}
          supplies={dataMode === "authenticated" ? supplies : []}
          projects={projects}
          requirements={projectRequirements}
          components={projectComponents}
          runs={productionRuns}
          runFilaments={productionRunFilaments}
          runComponents={productionRunComponents}
          runCosts={productionRunCosts}
          printers={printers}
          rolls={rolls}
          baseCurrency={userProfile.base_currency}
          profile={userProfile}
          mode={dataMode}
          isSavingProject={isSavingProject}
          isSavingRun={isSavingProductionRun}
          isSavingPrinter={isSavingPrinter}
          statusMessage={syncNote}
          onClose={() => { setShowProjects(false); setProjectFocusId(""); }}
          focusProjectId={projectFocusId || undefined}
          onCreateProject={createProject}
          onCompleteRun={completeProductionRun}
          onSavePrinter={savePrinter}
          onOpenFile={openProjectFile}
        />
      )}

      <section className="filters" id="inventario" aria-label="Filtros">
        <label className="search-box">
          <Search size={18} aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar color, marca, material..."
          />
        </label>
        <div className="filter-row">
          <label>
            <Filter size={15} aria-hidden="true" />
            <select value={brandFilter} onChange={(event) => setBrandFilter(event.target.value)}>
              {brands.map((brand) => (
                <option key={brand}>{brand}</option>
              ))}
            </select>
          </label>
          <label>
            <Filter size={15} aria-hidden="true" />
            <select value={materialFilter} onChange={(event) => setMaterialFilter(event.target.value)}>
              {materials.map((material) => (
                <option key={material}>{material}</option>
              ))}
            </select>
          </label>
          <button
            className={lowOnly ? "toggle active" : "toggle"}
            type="button"
            onClick={() => setLowOnly((value) => !value)}
          >
            <ShoppingCart size={16} aria-hidden="true" />
            {spoolText("restock.lowFilter")}
          </button>
        </div>
      </section>

      <section className="content-grid">
        <div className="roll-list" aria-label="Rollos">
          {dataMode === "authenticated" && pendingBalance && (
            <div className="roll-balance-banner" role="status">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{spoolText("balance.pendingOther", { roll: pendingBalanceRoll ? `${pendingBalanceRoll.color_name} · ${rollShortCode(pendingBalanceRoll.id)}` : "—" })}</span>
              {pendingBalanceRoll && (
                <button className="secondary-action" type="button" onClick={() => openBalance(pendingBalanceRoll.id)}>
                  {spoolText("balance.goPending")}
                </button>
              )}
            </div>
          )}
          {filteredRolls.map((roll) => {
            const percent = Math.max(
              0,
              Math.min(100, (Number(roll.available_weight_g) / Number(roll.initial_weight_g)) * 100)
            );
            const isSelected = selectedRoll?.id === roll.id;
            const hasOpeningBalance = manualOpeningBalanceRollIds.has(roll.id);
            const inventoryLevel = inventoryLevelForRoll(roll);

            const code = rollShortCode(roll.id);

            // The card opens the details; quick actions sit beside it (never nested
            // buttons) and stay visible on touch screens, labelled on hover/focus.
            return (
              <article key={roll.id} className={isSelected && showRollDetail ? "roll-card selected" : "roll-card"}>
                <button
                  className="roll-card-open"
                  type="button"
                  data-roll-open={roll.id}
                  aria-haspopup="dialog"
                  title={spoolText("rollCard.open", { name: roll.color_name, code })}
                  onClick={() => openRollDetail(roll.id)}
                >
                  <span className="swatch" style={{ backgroundColor: roll.color_hex }} />
                  <span className="roll-main">
                    <span className="roll-title">{roll.color_name}</span>
                    <span className="roll-meta">
                      {roll.brand} · {roll.product_line || "Sin línea"} · {roll.material}
                    </span>
                    <span className="progress-track">
                      <span className="progress-fill" style={{ width: `${percent}%` }} />
                    </span>
                  </span>
                  <span className="roll-side">
                    <span className={inventoryLevelClass(inventoryLevel)}>{inventoryLevelLabels[inventoryLevel]}</span>
                    {isDemoMode && <span className="demo-pill">Muestra</span>}
                    {hasOpeningBalance && <span className="opening-balance-pill">Saldo inicial</span>}
                    <small className="roll-code">{code}</small>
                    <strong>{Math.round(roll.available_weight_g)} g</strong>
                  </span>
                </button>
                {roll.status !== "archived" && (
                  <div className="roll-card-actions">
                    <button type="button" onClick={() => openBalance(roll.id)}
                      aria-label={spoolText("rollCard.balanceLabel", { name: roll.color_name, code })} title={spoolText("rollCard.balance")}>
                      <Weight size={16} aria-hidden="true" /><span>{spoolText("rollCard.balance")}</span>
                    </button>
                    <button type="button" onClick={() => openConsumption(roll.id)}
                      aria-label={spoolText("rollCard.consumeLabel", { name: roll.color_name, code })} title={spoolText("rollCard.consume")}>
                      <History size={16} aria-hidden="true" /><span>{spoolText("rollCard.consume")}</span>
                    </button>
                  </div>
                )}
              </article>
            );
          })}

          {!filteredRolls.length && (
            <div className="empty-state">No hay rollos con esos filtros.</div>
          )}
        </div>

      </section>

      <section className="panel shopping-panel" aria-labelledby="restock-title">
        <div className="section-head">
          <div>
            <h2 id="restock-title">{spoolText("restock.title")}</h2>
            <p className="restock-intro">{spoolText("restock.intro")}</p>
          </div>
          <span>{restockNeeded.length}</span>
        </div>
        {restockNeeded.length ? (
          <>
            <h3 className="restock-heading">{spoolText("restock.need")}</h3>
            <div className="restock-list">{restockNeeded.map(renderRestockCard)}</div>
          </>
        ) : (
          <p className="empty-state">{spoolText(restockBacked.length ? "restock.noneBacked" : "restock.none")}</p>
        )}
        <p className="restock-sr" id="restock-where-help">{spoolText("restock.whereHelp")}</p>
        {restockBacked.length > 0 && (
          <div className="restock-backed">
            <button className="restock-backed-toggle" type="button" aria-expanded={showBackedRestock} aria-controls="restock-backed-list"
              onClick={() => setShowBackedRestock((value) => !value)}>
              <span>{spoolText("restock.backed", { count: restockBacked.length })}</span>
              <small>{spoolText("restock.backedHelp")}</small>
            </button>
            {showBackedRestock && <div className="restock-list" id="restock-backed-list">{restockBacked.map(renderRestockCard)}</div>}
          </div>
        )}
      </section>

      <section className="panel history-panel">
        <div className="section-head">
          <div>
            <p className="eyebrow">Compras</p>
            <h2>Histórico de precios</h2>
          </div>
          <span>{purchaseViews.length} registros</span>
        </div>
        {purchaseViews.length ? (
          <PurchasePriceHistory views={purchaseViews} onCorrect={setCorrectingPurchaseId} />
        ) : (
          <p className="empty-state">Las próximas compras aparecerán acá sin reemplazar precios anteriores.</p>
        )}
      </section>

      <footer className="proper-footer">
        <ProperSignature />
        <p>{brand.promise}</p>
      </footer>
      </main>
      </div>

      {showWorkspaceMenu && <ModalFrame title="Tu taller" titleId="workspace-menu-title" eyebrow="Navegación"
        className="workspace-menu-modal" onClose={() => setShowWorkspaceMenu(false)}>
        <AppNavigation active={workspaceSection} onSelect={navigateWorkspace} />
      </ModalFrame>}

      <MobileNavigation
        active={workspaceSection}
        onSelect={navigateWorkspace}
        onMore={() => setShowWorkspaceMenu(true)}
      />
    </div>
  );
}

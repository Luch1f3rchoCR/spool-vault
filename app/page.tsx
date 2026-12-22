"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import jsQR from "jsqr";
import QRCode from "qrcode";
import {
  AlertTriangle,
  Camera,
  Check,
  Filter,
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
import { normalizeProjectDetails, sameProjectDetails, type ProjectDetails, type ProjectDetailsInput } from "@/lib/project-details";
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
  TareConfidence,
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

type WeightInput = {
  kind: "scale" | "manual";
  grossWeight: number | null;
  tareWeight: number | null;
  spoolTypeId: string | null;
  confidence: TareConfidence;
  source: string;
};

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
const inventoryLevelRank: Record<InventoryLevel, number> = {
  empty: 0,
  residual: 1,
  almost_empty: 2,
  low: 3,
  available: 4,
  archived: 5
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
const tareConfidenceLabels: Record<TareConfidence, string> = {
  verified: "Verificada",
  estimated: "Estimada",
  unknown: "Desconocida"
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

function formatSignedGrams(value: number) {
  const rounded = Math.round(value * 100) / 100;
  if (Math.abs(rounded) <= WEIGHT_DELTA_EPSILON_G) return "0 g";
  return `${rounded > 0 ? "+" : "-"}${Math.abs(rounded).toLocaleString("es-CR")} g`;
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
  const [showQuickWeigh, setShowQuickWeigh] = useState(false);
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
  const [measuredTotalWeight, setMeasuredTotalWeight] = useState("");
  const [weighingTare, setWeighingTare] = useState("");
  const [weighingSpoolTypeId, setWeighingSpoolTypeId] = useState("");
  const [weighingConfidence, setWeighingConfidence] = useState<TareConfidence>("unknown");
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
  const [isRecordingConsumption, setIsRecordingConsumption] = useState(false);
  const [isSavingWeight, setIsSavingWeight] = useState(false);
  const [isSendingMagicLink, setIsSendingMagicLink] = useState(false);
  const [isWeighingHighlighted, setIsWeighingHighlighted] = useState(false);
  const [pendingSpoolAction, setPendingSpoolAction] = useState("");
  const addRollRequestId = useRef<string | null>(null);
  const updateRollRequests = useRef<Record<string, string>>({});
  const purchaseCorrectionRequests = useRef<Record<string, { id: string; fingerprint: string }>>({});
  const missingPurchaseRequests = useRef<Record<string, { id: string; fingerprint: string }>>({});
  const [pendingPurchaseOrder, setPendingPurchaseOrder] = useState<PendingPurchaseOrder | null>(null);
  const [reorderSeed, setReorderSeed] = useState<Partial<NewOrderRoll> | null>(null);
  const activeUserId = useRef("");
  // Owner ("local" or a user ID) of an in-flight project edit: another account never sees it as busy.
  const [savingProjectEditOwner, setSavingProjectEditOwner] = useState<string | null>(null);
  const projectRequest = useRef<{ id: string; projectId: string; fingerprint: string; filePath: string | null } | null>(null);
  const productionRunRequest = useRef<{ id: string; projectId: string; fingerprint: string } | null>(null);
  const printerRequests = useRef<Record<string, { id: string; fingerprint: string }>>({});
  const consumptionRequest = useRef<{ id: string; rollId: string } | null>(null);
  const weightRequest = useRef<{ id: string; rollId: string; fingerprint: string } | null>(null);
  const createSpoolRequestId = useRef<string | null>(null);
  const updateSpoolRequests = useRef<Record<string, string>>({});
  const quickWeighInputRef = useRef<HTMLInputElement | null>(null);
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
          setSelectedId(localRolls[0]?.id ?? "");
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
          setSelectedId(loadedRolls[0]?.id ?? "");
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
      setSelectedId(localRolls[0]?.id ?? "");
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
  }, [signedInUserId]);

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
    document.body.style.overflow = hasValueDetails || hasPrintProfile || showAdd || showAddActions || showQuickWeigh || showQrScanner || Boolean(scanActionRollId)
      || showSpools || showReport || showPurchaseOrders || showProjects || showSupplies || showProfile || showWorkspaceMenu
      || Boolean(editingRollId) || Boolean(correctingPurchaseId) || Boolean(missingPurchaseRollId) ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [
    hasPrintProfile,
    hasValueDetails,
    correctingPurchaseId,
    editingRollId,
    missingPurchaseRollId,
    showAdd,
    showAddActions,
    showWorkspaceMenu,
    showPurchaseOrders,
    showProfile,
    showProjects,
    showSupplies,
    showQrScanner,
    showQuickWeigh,
    showReport,
    showSpools,
    scanActionRollId
  ]);

  const selectedRoll = rolls.find((roll) => roll.id === selectedId) ?? rolls[0];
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
  const selectedRollWeighings = useMemo(
    () => weighingEvents.filter((event) => event.roll_id === selectedRoll?.id),
    [selectedRoll?.id, weighingEvents]
  );
  const recentWeighings = selectedRollWeighings.slice(0, 3);
  const selectedRollWeighingCount = selectedRoll ? weighingCountByRoll.get(selectedRoll.id) ?? 0 : 0;
  const selectedHasManualOpeningBalance = selectedRoll ? manualOpeningBalanceRollIds.has(selectedRoll.id) : false;
  const selectedInventoryLevel = selectedRoll ? inventoryLevelForRoll(selectedRoll) : null;
  const latestWeighingVariation = selectedRollWeighings.length >= 2
    ? Math.round((Number(selectedRollWeighings[0].available_weight_g) - Number(selectedRollWeighings[1].available_weight_g)) * 100) / 100
    : null;

  useEffect(() => {
    if (!selectedRoll) return;
    const preferredType = spoolTypes.find((type) => type.id === selectedSpool?.spool_type_id)
      ?? (selectedRoll.brand === "Bambu Lab"
        ? spoolTypes.find((type) => type.manufacturer === "Bambu Lab")
        : undefined);

    setWeighingSpoolTypeId(preferredType?.id ?? "");
    setWeighingTare(preferredType ? String(preferredType.total_tare_g) : selectedSpool?.tare_weight_g ? String(selectedSpool.tare_weight_g) : "");
    setWeighingConfidence(preferredType?.tare_confidence ?? "unknown");
    setMeasuredTotalWeight("");
    weightRequest.current = null;
  }, [selectedRoll?.id, selectedRoll?.brand, selectedSpool?.spool_type_id, selectedSpool?.tare_weight_g, spoolTypes]);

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
    if (!showQuickWeigh) return;
    window.setTimeout(() => quickWeighInputRef.current?.focus(), 120);
  }, [showQuickWeigh, selectedRoll?.id]);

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

  const dashboard = useMemo(() => {
    const totalWeight = rolls.reduce((sum, roll) => sum + Number(roll.available_weight_g), 0);
    const lowRolls = rolls.filter(shouldReorderRoll);
    const materials = new Set(rolls.map((roll) => roll.material));

    return {
      rollCount: rolls.length,
      totalWeight,
      lowCount: lowRolls.length,
      materialCount: materials.size,
      manualOpeningBalanceCount: manualOpeningBalanceRollIds.size
    };
  }, [manualOpeningBalanceRollIds.size, rolls]);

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

  const shoppingList = useMemo(
    () =>
      rolls
        .filter(shouldReorderRoll)
        .sort((a, b) => {
          const levelDelta = inventoryLevelRank[inventoryLevelForRoll(a)] - inventoryLevelRank[inventoryLevelForRoll(b)];
          return levelDelta || a.available_weight_g - b.available_weight_g;
        }),
    [rolls]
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

  /**
   * PROJ-EDIT-01 · rename / describe an existing project. Only name and
   * description change, conditioned on the values the user started from, so a
   * retry after a lost response is safe and an edit made elsewhere is never
   * overwritten silently. Runs keep their own project_name snapshot.
   */
  async function updateProjectDetails(projectId: string, expected: ProjectDetails, input: ProjectDetailsInput): Promise<boolean> {
    if (savingProjectEditOwner) return false;
    const checked = normalizeProjectDetails(input);
    if (!checked.ok) return false;
    const next = checked.value;
    if (sameProjectDetails(next, expected)) return true;
    const ownerId = signedInUserId;
    const owner = ownerId || "local";
    const merge = (row: PrintProject) => setProjects((current) => current.map((item) => item.id === row.id ? { ...item, ...row } : item));
    setSavingProjectEditOwner(owner);
    try {
      if (usingSupabase && supabase && ownerId) {
        let update = supabase.from("print_projects").update({ name: next.name, description: next.description })
          .eq("id", projectId).eq("name", expected.name);
        update = expected.description === null ? update.is("description", null) : update.eq("description", expected.description);
        // Plain select (array): zero matching rows is an answer, not an error.
        const { data: updated, error } = await update.select();
        const data = updated?.[0] as PrintProject | undefined;
        if (activeUserId.current !== ownerId) return false;
        if (error) {
          setSyncNote(`No pudimos confirmar el cambio del proyecto. Reintentar es seguro: ${error.message}`);
          return false;
        }
        if (data) {
          merge(data);
          setSyncNote(`Proyecto ${next.name} actualizado. Su receta, archivos e historial se conservan.`);
          return true;
        }
        // Nothing matched the starting values: this change was already applied
        // (lost response) or the project changed somewhere else.
        const { data: storedRows, error: readError } = await supabase.from("print_projects").select("*").eq("id", projectId);
        const stored = storedRows?.[0] as PrintProject | undefined;
        if (activeUserId.current !== ownerId) return false;
        if (readError) {
          setSyncNote(`No pudimos confirmar el cambio del proyecto. Reintentar es seguro: ${readError.message}`);
          return false;
        }
        if (!stored) {
          setSyncNote("Este proyecto ya no está disponible en tu cuenta.");
          return false;
        }
        merge(stored);
        if (sameProjectDetails(stored, next)) {
          setSyncNote(`El cambio de ${next.name} ya estaba guardado; no se repitió.`);
          return true;
        }
        setSyncNote("Este proyecto cambió en otra sesión. Actualizamos sus datos: revisá el nombre y la descripción y guardá de nuevo si querés reemplazarlos.");
        return false;
      }

      activateLocalMode();
      const now = new Date().toISOString();
      setProjects((current) => current.map((item) => item.id === projectId ? { ...item, name: next.name, description: next.description, updated_at: now } : item));
      setSyncNote(`Proyecto ${next.name} actualizado en este dispositivo.`);
      return true;
    } catch (error) {
      if (activeUserId.current === ownerId) {
        setSyncNote(`No pudimos confirmar el cambio del proyecto. Reintentar es seguro: ${error instanceof Error ? error.message : "error inesperado"}`);
      }
      return false;
    } finally {
      setSavingProjectEditOwner((current) => current === owner ? null : current);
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
      setSyncNote(`No se pudo cerrar la corrida: ${error instanceof Error ? error.message : "error inesperado"}`);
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

  async function recordConsumption(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRoll || isRecordingConsumption) return;
    activateLocalMode();

    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const grams = parseNumber(form.get("grams_used"));
    if (grams <= 0) return;
    if (grams > Number(selectedRoll.available_weight_g)) {
      setSyncNote(`Solo hay ${selectedRoll.available_weight_g} g disponibles en este rollo.`);
      return;
    }
    const costPerGram = selectedRoll.filament_cost_amount && selectedRoll.initial_weight_g
      ? Number(selectedRoll.filament_cost_amount) / Number(selectedRoll.initial_weight_g)
      : null;

    const log: ConsumptionLog = {
      id: crypto.randomUUID(),
      roll_id: selectedRoll.id,
      project_name: String(form.get("project_name") || "Proyecto sin nombre"),
      grams_used: grams,
      consumed_at: String(form.get("consumed_at") || todayIso()),
      notes: String(form.get("notes") || ""),
      cost_amount: costPerGram === null ? null : grams * costPerGram,
      currency: costPerGram === null ? null : selectedRoll.currency
    };

    setIsRecordingConsumption(true);

    try {
      if (usingSupabase && supabase) {
        if (!consumptionRequest.current || consumptionRequest.current.rollId !== selectedRoll.id) {
          consumptionRequest.current = { id: crypto.randomUUID(), rollId: selectedRoll.id };
        }

        const { data, error } = await supabase.rpc("record_consumption", {
          p_request_id: consumptionRequest.current.id,
          p_roll_id: selectedRoll.id,
          p_project_name: log.project_name,
          p_grams_used: log.grams_used,
          p_consumed_at: log.consumed_at,
          p_notes: log.notes || null
        });

        if (error || !data) {
          setSyncNote(
            `No se pudo confirmar el consumo. Podés reintentar sin descontar dos veces: ${error?.message ?? "respuesta vacía"}`
          );
          return;
        }

        const result = data as ConsumptionMutationResult;
        const savedRoll = normalizeRollData(result.roll);
        setRolls((current) =>
          current.map((roll) => (roll.id === savedRoll.id ? savedRoll : roll))
        );
        setLogs((current) => [result.log, ...current.filter((item) => item.id !== result.log.id)]);
        setSyncNote(
          result.replayed
            ? "Este consumo ya estaba registrado; recuperamos su resultado sin descontar de nuevo."
            : `${grams} g descontados correctamente.`
        );
        consumptionRequest.current = null;
      } else {
        setRolls((current) =>
          current.map((roll) => {
            if (roll.id !== selectedRoll.id) return roll;
            const nextWeight = Math.max(0, Number(roll.available_weight_g) - grams);
            return {
              ...roll,
              available_weight_g: nextWeight,
              status: normalizeStatus(nextWeight, roll.low_threshold_g, roll.status)
            };
          })
        );
        setLogs((current) => [log, ...current]);
        setSyncNote(`${grams} g descontados del inventario local.`);
      }

      formElement.reset();
    } catch (error) {
      const message = error instanceof Error ? error.message : "error inesperado";
      setSyncNote(`No se pudo confirmar el consumo. Podés reintentar sin descontar dos veces: ${message}`);
    } finally {
      setIsRecordingConsumption(false);
    }
  }

  async function saveAvailableWeight(availableWeight: number, successNote: string, input: WeightInput) {
    if (!selectedRoll || isSavingWeight) return false;
    activateLocalMode();

    const currentStatus = availableWeight < Number(selectedRoll.initial_weight_g) && selectedRoll.status === "new"
      ? "open"
      : selectedRoll.status;
    const status = normalizeStatus(availableWeight, selectedRoll.low_threshold_g, currentStatus);

    setIsSavingWeight(true);

    try {
      if (usingSupabase && supabase) {
        const fingerprint = JSON.stringify({ availableWeight, ...input });
        if (
          !weightRequest.current
          || weightRequest.current.rollId !== selectedRoll.id
          || weightRequest.current.fingerprint !== fingerprint
        ) {
          weightRequest.current = {
            id: crypto.randomUUID(),
            rollId: selectedRoll.id,
            fingerprint
          };
        }

        const { data, error } = await supabase.rpc("record_roll_weight", {
          p_request_id: weightRequest.current.id,
          p_roll_id: selectedRoll.id,
          p_measurement_kind: input.kind,
          p_gross_weight_g: input.grossWeight,
          p_tare_weight_g: input.tareWeight,
          p_available_weight_g: availableWeight,
          p_spool_type_id: input.spoolTypeId,
          p_tare_confidence: input.confidence,
          p_weight_source: input.source,
          p_notes: null
        });

        if (error || !data) {
          setSyncNote(
            `No se pudo confirmar el pesaje. Podés reintentar sin duplicar el historial: ${error?.message ?? "respuesta vacía"}`
          );
          return false;
        }

        const result = data as WeightMutationResult;
        const savedRoll = normalizeRollData(result.roll);
        setRolls((current) =>
          current.map((roll) => (roll.id === savedRoll.id ? savedRoll : roll))
        );
        setWeighingEvents((current) => [
          result.event,
          ...current.filter((event) => event.id !== result.event.id)
        ]);
        setSyncNote(result.replayed
          ? "Este pesaje ya estaba guardado; recuperamos el resultado sin duplicarlo."
          : successNote);
        weightRequest.current = null;
        return true;
      }

      const localEvent: WeighingEvent = {
        id: crypto.randomUUID(),
        request_id: crypto.randomUUID(),
        roll_id: selectedRoll.id,
        spool_id: selectedRoll.spool_id,
        spool_type_id: input.spoolTypeId,
        measurement_kind: input.kind,
        gross_weight_g: input.grossWeight,
        tare_weight_g: input.tareWeight,
        available_weight_g: availableWeight,
        tare_confidence: input.confidence,
        weight_source: input.source,
        notes: null,
        measured_at: new Date().toISOString()
      };
      setRolls((current) =>
        current.map((roll) =>
          roll.id === selectedRoll.id
            ? { ...roll, available_weight_g: availableWeight, status }
            : roll
        )
      );
      setWeighingEvents((current) => [localEvent, ...current]);
      setSyncNote(successNote);
      return true;
    } catch (error) {
      const message = error instanceof Error ? error.message : "error inesperado";
      setSyncNote(`No se pudo ajustar el peso: ${message}`);
      return false;
    } finally {
      setIsSavingWeight(false);
    }
  }

  async function adjustAvailableWeight(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRoll) return;
    const form = new FormData(event.currentTarget);
    const availableWeight = Math.min(
      Number(selectedRoll.initial_weight_g),
      Math.max(0, parseNumber(form.get("available_weight_g"), selectedRoll.available_weight_g))
    );
    await saveAvailableWeight(
      availableWeight,
      usingSupabase ? "Ajuste manual guardado con historial" : "Peso actualizado en el inventario local",
      {
        kind: "manual",
        grossWeight: null,
        tareWeight: null,
        spoolTypeId: null,
        confidence: "unknown",
        source: "Ajuste manual"
      }
    );
  }

  async function adjustFromMeasuredWeight(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRoll) return;
    const form = new FormData(event.currentTarget);
    const totalWeight = parseNumber(form.get("measured_total_weight_g"), -1);
    const tareWeight = parseNumber(form.get("tare_weight_g"), -1);
    const calculatedWeight = Math.round((totalWeight - tareWeight) * 100) / 100;

    if (totalWeight < 0 || tareWeight < 0 || calculatedWeight < 0) {
      setSyncNote("Revisá el peso total y la tara: el resultado no puede ser negativo.");
      return;
    }
    if (calculatedWeight > Number(selectedRoll.initial_weight_g)) {
      setSyncNote(`El resultado supera los ${selectedRoll.initial_weight_g} g nominales del rollo. Revisá la tara.`);
      return;
    }

    const saved = await saveAvailableWeight(
      calculatedWeight,
      `Balanza: ${totalWeight} g − tara ${tareWeight} g = ${calculatedWeight} g disponibles`,
      {
        kind: "scale",
        grossWeight: totalWeight,
        tareWeight,
        spoolTypeId: weighingSpoolTypeId || null,
        confidence: weighingConfidence,
        source: spoolTypes.find((type) => type.id === weighingSpoolTypeId)?.weight_source ?? "Tara indicada manualmente"
      }
    );
    if (saved) {
      setMeasuredTotalWeight("");
      if (event.currentTarget.id === "quick-weigh-sheet") setShowQuickWeigh(false);
    }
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
    closeScanActions();
    setWorkspaceView("inventory");
    window.setTimeout(() => {
      document.getElementById("inventario")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  function weighScannedRoll() {
    closeScanActions();
    setShowQuickWeigh(true);
    setIsWeighingHighlighted(true);
    window.setTimeout(() => setIsWeighingHighlighted(false), 1800);
  }

  function consumeScannedRoll() {
    closeScanActions();
    setWorkspaceView("inventory");
    window.setTimeout(() => {
      document.getElementById("consume-selected-roll")?.scrollIntoView({ behavior: "smooth", block: "center" });
      document.getElementById("consumption-project-name")?.focus();
    }, 80);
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
    if (!selectedRoll) {
      setSyncNote("Agregá o seleccioná un rollo antes de pesar.");
      return;
    }
    setShowQuickWeigh(true);
    setIsWeighingHighlighted(true);
    window.setTimeout(() => setIsWeighingHighlighted(false), 1800);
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
    if (rollId) { setSelectedId(rollId); setWorkspaceView("inventory"); }
  }, []);

  const brands = ["Todos", ...Array.from(new Set([...brandOptions, ...rolls.map((roll) => roll.brand)]))];
  const materials = [
    "Todos",
    ...Array.from(new Set([...materialOptions, ...rolls.map((roll) => roll.material)]))
  ];
  const availableLineOptions = lineOptionsByMaterial[draft.material] ?? ["Genérico"];
  const measuredRemaining = measuredTotalWeight !== "" && weighingTare !== ""
    ? Math.round((Number(measuredTotalWeight) - Number(weighingTare)) * 100) / 100
    : null;
  const measuredDelta = selectedRoll && measuredRemaining !== null
    ? Math.round((measuredRemaining - Number(selectedRoll.available_weight_g)) * 100) / 100
    : null;
  const selectedCostPerGram = selectedRoll?.filament_cost_amount && selectedRoll.initial_weight_g
    ? Number(selectedRoll.filament_cost_amount) / Number(selectedRoll.initial_weight_g)
    : null;
  const selectedRemainingValue = selectedRoll?.filament_cost_amount != null && selectedRoll.initial_weight_g
    ? Number(selectedRoll.available_weight_g) / Number(selectedRoll.initial_weight_g) * Number(selectedRoll.filament_cost_amount)
    : null;
  const selectedConsumedValue = selectedRoll?.filament_cost_amount != null && selectedRemainingValue !== null
    ? Math.max(0, Number(selectedRoll.filament_cost_amount) - selectedRemainingValue)
    : null;
  const isDemoMode = dataMode === "demo";
  const workspaceSection: WorkspaceSection = showSupplies ? "supplies" : showProjects ? "projects" : showPurchaseOrders ? "purchases"
    : showSpools ? "spools" : showReport ? "reports" : showProfile ? profileInitialView === "production" ? "costs" : "account" : showLogin ? "account"
    : showQrScanner ? "scan" : showQuickWeigh ? "weigh" : workspaceView;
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
          <strong>{dashboard.lowCount}</strong>
          <span>bajos</span>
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

      {showQuickWeigh && selectedRoll && (
        <div
          className="modal-backdrop quick-weigh-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isSavingWeight) setShowQuickWeigh(false);
          }}
        >
          <section
            className="panel modal-panel quick-weigh-panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby="quick-weigh-title"
          >
            <div className="modal-head quick-weigh-head">
              <div>
                <p className="eyebrow">Balanza</p>
                <h2 id="quick-weigh-title">Actualizar peso</h2>
              </div>
              <button
                className="modal-close"
                type="button"
                onClick={() => setShowQuickWeigh(false)}
                disabled={isSavingWeight}
                aria-label="Cerrar pesaje"
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>

            <form className="quick-weigh-form" id="quick-weigh-sheet" onSubmit={adjustFromMeasuredWeight}>
              <label className="quick-roll-picker">
                Rollo
                <select
                  value={selectedRoll.id}
                  disabled={isSavingWeight}
                  onChange={(event) => {
                    setSelectedId(event.target.value);
                    setMeasuredTotalWeight("");
                    weightRequest.current = null;
                  }}
                >
                  {rolls.map((roll) => (
                    <option key={roll.id} value={roll.id}>
                      {roll.color_name} · {roll.brand} · {Math.round(Number(roll.available_weight_g))} g
                    </option>
                  ))}
                </select>
              </label>

              <div className="quick-weigh-card">
                <span className="quick-weigh-swatch" style={{ backgroundColor: selectedRoll.color_hex }} />
                <div>
                  {isDemoMode && <span className="demo-pill">Muestra</span>}
                  <strong>{selectedRoll.color_name}</strong>
                  <span>{selectedRoll.brand} · {selectedRoll.product_line || "Sin línea"} · {selectedRoll.material}</span>
                  <small>{Math.round(Number(selectedRoll.available_weight_g))} g guardados ahora</small>
                </div>
              </div>

              {isDemoMode && (
                <p className="demo-weigh-note">
                  Si guardás este pesaje, la app pasa a modo local en esta PC. No afecta tu inventario real.
                </p>
              )}

              <label>
                Peso total medido
                <input
                  ref={quickWeighInputRef}
                  name="measured_total_weight_g"
                  required
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  placeholder="Ej. 469"
                  value={measuredTotalWeight}
                  disabled={isSavingWeight}
                  onChange={(event) => setMeasuredTotalWeight(event.target.value)}
                />
              </label>

              <label>
                Referencia de tara
                <select
                  value={weighingSpoolTypeId}
                  disabled={isSavingWeight}
                  onChange={(event) => {
                    const typeId = event.target.value;
                    const type = spoolTypes.find((item) => item.id === typeId);
                    setWeighingSpoolTypeId(typeId);
                    if (type) {
                      setWeighingTare(String(type.total_tare_g));
                      setWeighingConfidence(type.tare_confidence);
                    } else {
                      setWeighingConfidence("unknown");
                    }
                    weightRequest.current = null;
                  }}
                >
                  <option value="">Tara manual</option>
                  {spoolTypes.map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.manufacturer} · {type.name} · {type.total_tare_g} g
                    </option>
                  ))}
                </select>
              </label>

              <div className="quick-weigh-row">
                <label>
                  Tara
                  <input
                    name="tare_weight_g"
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="Ej. 254"
                    value={weighingTare}
                    disabled={isSavingWeight}
                    onChange={(event) => {
                      setWeighingTare(event.target.value);
                      weightRequest.current = null;
                    }}
                  />
                </label>
                <label>
                  Confianza
                  <select
                    value={weighingConfidence}
                    disabled={isSavingWeight}
                    onChange={(event) => {
                      setWeighingConfidence(event.target.value as TareConfidence);
                      weightRequest.current = null;
                    }}
                  >
                    <option value="verified">Verificada</option>
                    <option value="estimated">Estimada</option>
                    <option value="unknown">Desconocida</option>
                  </select>
                </label>
              </div>

              <div className={measuredRemaining != null && measuredRemaining < 0 ? "quick-weigh-result invalid" : "quick-weigh-result"}>
                <span>Disponible calculado</span>
                <strong>{measuredRemaining == null ? "—" : `${measuredRemaining.toLocaleString("es-CR")} g`}</strong>
                <small>
                  {measuredDelta == null
                    ? "Peso total menos tara"
                    : `${formatSignedGrams(measuredDelta)} vs registro actual`}
                </small>
              </div>

              <button
                className="primary-action"
                type="submit"
                disabled={isSavingWeight || measuredRemaining == null || measuredRemaining < 0}
              >
                <Weight size={18} aria-hidden="true" />
                {isSavingWeight ? "Guardando pesaje..." : "Guardar pesaje"}
              </button>
            </form>
          </section>
        </div>
      )}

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
          isSavingProjectEdit={savingProjectEditOwner !== null && savingProjectEditOwner === (signedInUserId || "local")}
          isSavingRun={isSavingProductionRun}
          isSavingPrinter={isSavingPrinter}
          statusMessage={syncNote}
          onClose={() => setShowProjects(false)}
          onCreateProject={createProject}
          onUpdateProject={updateProjectDetails}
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
            Comprar
          </button>
        </div>
      </section>

      <section className="content-grid">
        <div className="roll-list" aria-label="Rollos">
          {filteredRolls.map((roll) => {
            const percent = Math.max(
              0,
              Math.min(100, (Number(roll.available_weight_g) / Number(roll.initial_weight_g)) * 100)
            );
            const isSelected = selectedRoll?.id === roll.id;
            const hasOpeningBalance = manualOpeningBalanceRollIds.has(roll.id);
            const inventoryLevel = inventoryLevelForRoll(roll);

            return (
              <button
                key={roll.id}
                className={isSelected ? "roll-card selected" : "roll-card"}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedId(roll.id)}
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
                  <strong>{Math.round(roll.available_weight_g)} g</strong>
                </span>
              </button>
            );
          })}

          {!filteredRolls.length && (
            <div className="empty-state">No hay rollos con esos filtros.</div>
          )}
        </div>

        {selectedRoll && (
          <aside className="panel detail-panel">
            <div className="detail-head">
              <span className="detail-swatch" style={{ backgroundColor: selectedRoll.color_hex }} />
              <div>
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
                <h2>{selectedRoll.color_name}</h2>
                <p>
                  {selectedRoll.brand} · {selectedRoll.product_line || "Sin línea"} ·{" "}
                  {selectedRoll.material}
                </p>
              </div>
            </div>

            <div className="detail-actions">
              <button
                className="secondary-action"
                type="button"
                onClick={() => setEditingRollId(selectedRoll.id)}
              >
                <Pencil size={16} aria-hidden="true" />
                <span>Editar filamento</span>
              </button>
              <button className="secondary-action" type="button" onClick={() => setPrintProfileRollId(selectedRoll.id)}>
                <SlidersHorizontal size={16} aria-hidden="true" />
                <span>Perfiles de impresión</span>
              </button>
              <button className="secondary-action" type="button" onClick={() => setPurchaseHistoryRollId(selectedRoll.id)}>
                <History size={16} aria-hidden="true" />
                <span>Compras anteriores</span>
              </button>
              <button className="secondary-action" type="button" onClick={() => {
                // Identity and nominal weight only; price is typed for the new purchase.
                setReorderSeed({ brand: selectedRoll.brand, material: selectedRoll.material, product_line: selectedRoll.product_line || "Genérico",
                  color_name: selectedRoll.color_name, color_hex: selectedRoll.color_hex, quantity_g: Number(selectedRoll.initial_weight_g) || 1000 });
                setShowPurchaseOrders(true);
              }}>
                <ShoppingCart size={16} aria-hidden="true" />
                <span>Comprar de nuevo</span>
              </button>
              {selectedRollPurchase ? (
                <button
                  className="secondary-action"
                  type="button"
                  onClick={() => setCorrectingPurchaseId(selectedRollPurchase.original.id)}
                >
                  <ReceiptText size={16} aria-hidden="true" />
                  <span>Corregir compra</span>
                </button>
              ) : (
                <button
                  className="secondary-action missing-purchase-action"
                  type="button"
                  onClick={() => setMissingPurchaseRollId(selectedRoll.id)}
                >
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>Registrar compra faltante</span>
                </button>
              )}
            </div>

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
                  {selectedConsumedValue == null
                    ? "Registrá costo para calcularlo"
                    : `${formatMoney(selectedRoll.currency, selectedConsumedValue)} consumido`}
                </small>
              </article>
            </section>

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

            {selectedRoll.drying_notes && <p className="notes">{selectedRoll.drying_notes}</p>}

            <form
              className={isWeighingHighlighted ? "consume-form weighing-form weighing-form-active" : "consume-form weighing-form"}
              id="quick-weigh"
              onSubmit={adjustFromMeasuredWeight}
            >
              <h3>Actualizar con balanza</h3>
              <p className="form-help">Ingresá el peso completo. Restamos la tara antes de guardar el filamento disponible.</p>
              <label className="weighing-type-field">
                Referencia de tara
                <select
                  value={weighingSpoolTypeId}
                  disabled={isSavingWeight}
                  onChange={(event) => {
                    const typeId = event.target.value;
                    const type = spoolTypes.find((item) => item.id === typeId);
                    setWeighingSpoolTypeId(typeId);
                    if (type) {
                      setWeighingTare(String(type.total_tare_g));
                      setWeighingConfidence(type.tare_confidence);
                    } else {
                      setWeighingConfidence("unknown");
                    }
                    weightRequest.current = null;
                  }}
                >
                  <option value="">Tara manual</option>
                  {spoolTypes.map((type) => (
                    <option key={type.id} value={type.id}>
                      {type.manufacturer} · {type.name} · {type.total_tare_g} g
                    </option>
                  ))}
                </select>
              </label>
              <div className="weighing-fields">
                <label>
                  Peso total medido
                  <input
                    name="measured_total_weight_g"
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Ej. 469"
                    value={measuredTotalWeight}
                    onChange={(event) => setMeasuredTotalWeight(event.target.value)}
                  />
                </label>
                <label>
                  Tara usada
                  <input
                    name="tare_weight_g"
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Ej. 254"
                    value={weighingTare}
                    onChange={(event) => setWeighingTare(event.target.value)}
                  />
                </label>
                <label>
                  Confianza de la tara
                  <select
                    value={weighingConfidence}
                    disabled={isSavingWeight}
                    onChange={(event) => {
                      setWeighingConfidence(event.target.value as TareConfidence);
                      weightRequest.current = null;
                    }}
                  >
                    <option value="verified">Verificada · la pesé</option>
                    <option value="estimated">Estimada · referencia</option>
                    <option value="unknown">Desconocida</option>
                  </select>
                </label>
              </div>
              {selectedRoll.brand === "Bambu Lab" && (
                <p className="tare-hint">Referencia Bambu: 213 g del spool + 41 g del cartón/NFC = 254 g. Podés corregirla si tu montaje es distinto.</p>
              )}
              <div className={measuredRemaining != null && measuredRemaining < 0 ? "weighing-result invalid" : "weighing-result"}>
                <span>Filamento calculado</span>
                <strong>{measuredRemaining == null ? "—" : `${measuredRemaining.toLocaleString("es-CR")} g`}</strong>
                <small>
                  {measuredDelta == null
                    ? "Peso total menos tara"
                    : `${formatSignedGrams(measuredDelta)} vs registro actual`}
                </small>
              </div>
              <button className="primary-action" type="submit" disabled={isSavingWeight || measuredRemaining == null || measuredRemaining < 0}>
                <Weight size={18} aria-hidden="true" />
                {isSavingWeight ? "Guardando peso…" : "Guardar peso calculado"}
              </button>
            </form>

            <section className="weighing-history" aria-label="Historial reciente de pesajes">
              <div className="weighing-history-head">
                <h3>Pesajes recientes</h3>
                <span>{selectedRollWeighingCount} registros</span>
                {latestWeighingVariation !== null && (
                  <small className={Math.abs(latestWeighingVariation) > 5 ? "weighing-variation warning" : "weighing-variation"}>
                    Última variación {formatSignedGrams(latestWeighingVariation)}
                  </small>
                )}
              </div>
              {recentWeighings.length ? recentWeighings.map((event, index) => {
                const previousEvent = selectedRollWeighings[index + 1];
                const variation = previousEvent
                  ? Math.round((Number(event.available_weight_g) - Number(previousEvent.available_weight_g)) * 100) / 100
                  : null;

                return (
                  <article key={event.id}>
                    <div>
                      <strong>{event.measurement_kind === "scale" ? "Balanza" : "Ajuste manual"}</strong>
                      <span>{new Date(event.measured_at).toLocaleString("es-CR", { dateStyle: "medium", timeStyle: "short" })}</span>
                    </div>
                    <div className="weighing-history-values">
                      {event.measurement_kind === "scale" && (
                        <span>{Number(event.gross_weight_g).toLocaleString("es-CR")} g − {Number(event.tare_weight_g).toLocaleString("es-CR")} g</span>
                      )}
                      <strong>{Number(event.available_weight_g).toLocaleString("es-CR")} g</strong>
                    </div>
                    <span className={`confidence-badge confidence-${event.tare_confidence}`}>
                      {tareConfidenceLabels[event.tare_confidence]}
                    </span>
                    {variation !== null && (
                      <span className={Math.abs(variation) > 5 ? "weighing-delta warning" : "weighing-delta"}>
                        {formatSignedGrams(variation)} vs anterior
                      </span>
                    )}
                  </article>
                );
              }) : (
                <p className="empty-state">
                  {selectedHasManualOpeningBalance
                    ? "Este saldo viene de la carga inicial. El primer pesaje lo reemplaza por una medición trazable."
                    : "El primer pesaje quedará guardado acá con la tara que usaste."}
                </p>
              )}
            </section>

            <details className="manual-weight">
              <summary>Ajuste manual de gramos</summary>
              <form className="consume-form" onSubmit={adjustAvailableWeight}>
                <div className="inline-fields">
                <input
                  key={`${selectedRoll.id}-${selectedRoll.available_weight_g}`}
                  name="available_weight_g"
                  required
                  type="number"
                  min="0"
                  max={selectedRoll.initial_weight_g}
                  step="0.01"
                  defaultValue={selectedRoll.available_weight_g}
                  aria-label="Peso disponible en gramos"
                />
                <button className="primary-action" type="submit" disabled={isSavingWeight}>
                  <Weight size={18} aria-hidden="true" />
                  {isSavingWeight ? "Guardando…" : "Actualizar gramos"}
                </button>
                </div>
              </form>
            </details>

            <form className="consume-form" id="consume-selected-roll" onSubmit={recordConsumption}>
              <h3>Registrar consumo</h3>
              <input id="consumption-project-name" name="project_name" required placeholder="Proyecto: Miniatura Hulk" />
              <div className="inline-fields">
                <input name="grams_used" required type="number" min="1" placeholder="Gramos" />
                <input name="consumed_at" type="date" defaultValue={todayIso()} />
              </div>
              <input name="notes" placeholder="Notas opcionales" />
              <button className="primary-action" type="submit" disabled={isRecordingConsumption}>
                <Weight size={18} aria-hidden="true" />
                {isRecordingConsumption ? "Registrando consumo…" : "Descontar gramos"}
              </button>
            </form>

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

            <div className="link-actions">
              {selectedRoll.photo_url && (
                <a href={selectedRoll.photo_url} target="_blank" rel="noreferrer">
                  <Camera size={16} aria-hidden="true" />
                  Foto
                </a>
              )}
              {selectedRoll.purchase_url && (
                <a href={selectedRoll.purchase_url} target="_blank" rel="noreferrer">
                  <LinkIcon size={16} aria-hidden="true" />
                  Comprar
                </a>
              )}
            </div>
          </aside>
        )}
      </section>

      <section className="panel shopping-panel">
        <h2>Por comprar</h2>
        {shoppingList.length ? (
          <div className="shopping-list">
            {shoppingList.map((roll) => {
              const inventoryLevel = inventoryLevelForRoll(roll);

              return (
                <div key={roll.id}>
                  <span className="mini-swatch" style={{ backgroundColor: roll.color_hex }} />
                  <span>
                    {roll.brand} {roll.product_line} {roll.color_name}
                    <small className={inventoryLevelClass(inventoryLevel)}>
                      {inventoryLevelLabels[inventoryLevel]}
                    </small>
                  </span>
                  <strong>{Math.round(roll.available_weight_g)} g</strong>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="empty-state">No hay rollos bajos por ahora.</p>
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

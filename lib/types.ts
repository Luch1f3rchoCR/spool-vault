export type RollStatus = "new" | "open" | "low" | "empty" | "archived";
export type PackageType = "spooled" | "refill";
export type SpoolStatus = "empty" | "in_use" | "reserved" | "retired";
export type TareConfidence = "verified" | "estimated" | "unknown";
export type PurchaseAllocationMethod = "per_unit" | "by_value" | "manual";
export type CostConfidence = "actual" | "estimated" | "incomplete";
export type ExchangeRateKind = "paid" | "historical" | "current" | "manual" | "estimated";

export type FilamentRoll = {
  id: string;
  brand: string;
  product_line: string | null;
  material: string;
  color_name: string;
  color_hex: string;
  initial_weight_g: number;
  available_weight_g: number;
  low_threshold_g: number;
  status: RollStatus;
  location: string | null;
  purchase_date: string | null;
  price_amount: number | null;
  currency: string;
  supplier_id: string | null;
  supplier_name?: string | null;
  package_type: PackageType;
  spool_id: string | null;
  spool_cost_amount: number;
  filament_cost_amount: number | null;
  drying_notes: string | null;
  photo_url: string | null;
  purchase_url: string | null;
  nfc_tag_id: string | null;
  qr_payload: string | null;
  created_at?: string;
  updated_at?: string;
  creation_request_id?: string | null;
  last_update_request_id?: string | null;
};

export type FilamentPrintProfileValues = {
  roll_id: string;
  printer_id: string;
  name: string;
  slicer: string | null;
  nozzle_diameter_mm: number | null;
  nozzle_temperature_c: number | null;
  bed_temperature_c: number | null;
  flow_ratio: number | null;
  notes: string | null;
};

// Each edit appends a revision; profile_id identifies the configuration across edits.
export type FilamentPrintProfile = FilamentPrintProfileValues & {
  id: string;
  user_id: string;
  profile_id: string;
  version: number;
  request_id: string;
  printer_name: string;
  created_at: string;
};

export type InventoryValueRow = {
  asset_type: "filament" | "supply";
  id: string;
  name: string;
  quantity: number;
  original_currency: string;
  remaining_original_value: number | null;
  remaining_crc_value: number | null;
  remaining_usd_value: number | null;
  issue: string | null;
};
export type InventoryValueSummary = {
  user_id: string;
  as_of: string;
  rows: InventoryValueRow[];
  pending_rates: Array<Pick<HistoricalFxSnapshot, "acquisition_date" | "source_currency">>;
  missing_supply_dates: Array<{ movement_id: string; supply_name: string; quantity: number; unit: string; recorded_at: string }>;
};

export type Supplier = {
  id: string;
  name: string;
  website_url: string | null;
  notes: string | null;
};

export type Spool = {
  id: string;
  code: string;
  brand: string | null;
  spool_material: string;
  tare_weight_g: number | null;
  acquisition_cost: number;
  currency: string;
  status: SpoolStatus;
  notes: string | null;
  spool_type_id?: string | null;
  creation_request_id?: string | null;
  last_update_request_id?: string | null;
  created_at?: string;
};

export type SpoolType = {
  id: string;
  user_id: string | null;
  manufacturer: string;
  name: string;
  material: string;
  spool_weight_g: number | null;
  insert_weight_g: number | null;
  total_tare_g: number;
  photo_url: string | null;
  notes: string | null;
  weight_source: string | null;
  tare_confidence: TareConfidence;
  is_active: boolean;
};

export type WeighingEvent = {
  id: string;
  request_id: string;
  roll_id: string;
  spool_id: string | null;
  spool_type_id: string | null;
  measurement_kind: "scale" | "manual";
  gross_weight_g: number | null;
  tare_weight_g: number | null;
  available_weight_g: number;
  tare_confidence: TareConfidence;
  weight_source: string | null;
  notes: string | null;
  measured_at: string;
};

export type PurchaseRecord = {
  id: string;
  roll_id: string | null;
  supplier_id: string | null;
  supplier_name: string;
  brand: string;
  material: string;
  product_line: string | null;
  color_name: string;
  color_hex: string;
  purchased_at: string;
  package_type: PackageType;
  total_price: number;
  spool_cost: number;
  filament_cost: number;
  currency: string;
  quantity_g: number;
};

export type PurchaseCorrection = {
  id: string;
  request_id: string;
  purchase_id: string;
  roll_id: string | null;
  supplier_id: string | null;
  supplier_name: string;
  purchased_at: string;
  package_type: PackageType;
  total_price: number;
  spool_cost: number;
  filament_cost: number;
  currency: string;
  quantity_g: number;
  reason: string;
  corrected_at: string;
};

export type PurchaseOrder = {
  id: string;
  request_id: string;
  supplier_id: string | null;
  supplier_name: string;
  purchased_at: string;
  currency: string;
  subtotal_amount: number;
  shipping_amount: number;
  other_charges_amount: number;
  total_amount: number;
  allocation_method: PurchaseAllocationMethod;
  cost_confidence: CostConfidence;
  notes: string | null;
  created_at?: string;
};

export type PurchaseOrderItem = {
  id: string;
  order_id: string;
  purchase_history_id: string;
  roll_id: string | null;
  brand: string;
  material: string;
  product_line: string | null;
  color_name: string;
  color_hex: string;
  package_type: PackageType;
  quantity_g: number;
  base_amount: number;
  spool_cost: number;
  filament_base_cost: number;
  allocated_shipping: number;
  allocated_other_charges: number;
  landed_total: number;
  filament_landed_cost: number;
  currency: string;
  cost_confidence: CostConfidence;
  created_at?: string;
};

export type PurchaseOrderPayment = {
  order_id: string;
  paid_amount: number;
  paid_currency: string;
  exchange_rate: number;
  exchange_rate_date: string;
  exchange_rate_kind: ExchangeRateKind;
  exchange_rate_source: string | null;
  created_at?: string;
};

export type UserProfile = {
  user_id: string;
  display_name: string | null;
  base_currency: string;
  billing_name: string | null;
  billing_tax_id: string | null;
  billing_email: string | null;
  billing_address: string | null;
  production_cost_currency: string;
  electricity_price_per_kwh: number | null;
  printer_average_power_w: number | null;
  machine_cost_per_hour: number;
  labor_cost_per_hour: number;
  membership_status: "early_access" | "active" | "past_due" | "paused" | "cancelled";
  created_at?: string;
  updated_at?: string;
};

export type ConsumptionLog = {
  id: string;
  roll_id: string;
  project_name: string;
  grams_used: number;
  consumed_at: string;
  notes: string | null;
  cost_amount: number | null;
  currency: string | null;
  request_id?: string | null;
};

export type PrintProject = {
  id: string;
  creation_request_id: string;
  name: string;
  description: string | null;
  version: string | null;
  file_path: string | null;
  file_name: string | null;
  file_size_bytes: number | null;
  license_name: string | null;
  commercial_use_allowed: boolean;
  estimated_minutes: number | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
  /** Ficha comercial (migration 20261128120000). Optional until the migration is applied everywhere. */
  commercial_price_amount?: number | null;
  commercial_price_currency?: string | null;
  commercial_target_margin_pct?: number | null;
  commercial_terms_updated_at?: string | null;
};

export type ProjectFilamentRequirement = {
  id: string;
  project_id: string;
  position: number;
  label: string | null;
  preferred_roll_id: string | null;
  brand: string;
  material: string;
  product_line: string | null;
  color_name: string;
  color_hex: string;
  planned_grams: number;
  created_at: string;
};

export type ProjectComponent = {
  supply_id?: string | null;
  id: string;
  project_id: string;
  position: number;
  name: string;
  unit: string;
  quantity: number;
  unit_cost: number;
  currency: string;
  supplier_name: string | null;
  notes: string | null;
  created_at: string;
};

export type ProductionRunStatus = "completed" | "partial" | "failed";

export type PrinterProfile = {
  id: string;
  creation_request_id: string;
  last_update_request_id: string | null;
  name: string;
  manufacturer: string | null;
  model: string | null;
  nozzle_diameter_mm: number | null;
  location: string | null;
  average_power_w: number | null;
  machine_cost_per_hour: number | null;
  machine_cost_currency: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

export type ProductionRun = {
  id: string;
  request_id: string;
  project_id: string | null;
  project_name: string;
  produced_at: string;
  quantity: number;
  status: ProductionRunStatus;
  actual_minutes: number | null;
  sale_amount: number | null;
  sale_currency: string | null;
  notes: string | null;
  created_at: string;
};

export type ProductionRunFilament = {
  id: string;
  run_id: string;
  project_requirement_id: string | null;
  roll_id: string | null;
  brand: string;
  material: string;
  product_line: string | null;
  color_name: string;
  color_hex: string;
  grams_used: number;
  unit_cost_per_g: number | null;
  cost_amount: number | null;
  currency: string | null;
  created_at: string;
};

export type ProductionRunComponent = {
  supply_id?: string | null;
  id: string;
  run_id: string;
  project_component_id: string | null;
  name: string;
  unit: string;
  quantity: number;
  unit_cost: number;
  cost_amount: number;
  currency: string;
  supplier_name: string | null;
  created_at: string;
};

export type ProductionRunCost = {
  run_id: string;
  actual_labor_minutes: number | null;
  currency: string;
  electricity_price_per_kwh: number | null;
  printer_average_power_w: number | null;
  machine_cost_per_hour: number;
  labor_cost_per_hour: number;
  electricity_cost_amount: number | null;
  machine_cost_amount: number | null;
  labor_cost_amount: number | null;
  failure_cost_amount: number;
  printer_id: string | null;
  printer_name: string | null;
  printer_manufacturer: string | null;
  printer_model: string | null;
  created_at: string;
};

export type InventoryBalanceRow = {
  roll_id: string;
  user_id?: string;
  brand: string;
  material: string;
  product_line: string | null;
  color_name: string;
  color_hex: string;
  initial_weight_g: number;
  available_weight_g: number;
  remaining_percent: number;
  low_threshold_g: number;
  status: RollStatus;
  location: string | null;
  package_type: PackageType;
  supplier_name: string | null;
  purchase_date: string | null;
  purchase_total: number | null;
  spool_cost_amount: number;
  filament_cost_amount: number | null;
  currency: string;
  filament_cost_per_g: number | null;
  remaining_filament_value: number | null;
  cost_status: "recorded" | "incomplete";
  spool_code: string | null;
  spool_tare_weight_g: number | null;
  spool_status: SpoolStatus | null;
  qr_payload: string | null;
  nfc_tag_id: string | null;
  created_at?: string;
  updated_at?: string;
};

export type HistoricalFxSnapshot = {
  id: string;
  user_id: string;
  request_id: string;
  acquisition_date: string;
  source: "BCCR";
  source_currency: "CRC" | "USD" | "EUR";
  crc_per_usd: number;
  usd_per_eur: number | null;
  source_to_crc_rate: number;
  source_to_usd_rate: number;
  indicator_318: 318;
  indicator_318_effective_date: string;
  indicator_318_raw_value: number;
  indicator_333: 333 | null;
  indicator_333_effective_date: string | null;
  indicator_333_raw_value: number | null;
  created_at: string;
};

export type FilamentInventoryValuation = {
  roll_id: string;
  user_id: string;
  purchase_history_id: string | null;
  order_id: string | null;
  status: RollStatus;
  initial_weight_g: number;
  available_weight_g: number;
  acquisition_date: string | null;
  original_currency: string;
  historical_consumable_cost: number | null;
  cost_basis_source: "purchase_order_landed" | "legacy_filament_cost" | "corrected_order_mismatch";
  cost_confidence: CostConfidence | null;
  remaining_original_value: number | null;
  remaining_crc_value: number | null;
  remaining_usd_value: number | null;
  fx_status: "complete" | "complete_zero" | "excluded_archived" | "incomplete";
  incompleteness_reason: "missing_cost" | "missing_acquisition_date" | "unsupported_currency" | "missing_fx_snapshot" | "corrected_order_mismatch" | null;
  fx_snapshot_id: string | null;
  fx_source: "BCCR" | null;
  source_to_crc_rate: number | null;
  source_to_usd_rate: number | null;
  indicator_318: 318 | null;
  indicator_318_effective_date: string | null;
  indicator_318_raw_value: number | null;
  indicator_333: 333 | null;
  indicator_333_effective_date: string | null;
  indicator_333_raw_value: number | null;
};

export type RollDraft = Omit<
  FilamentRoll,
  "id" | "available_weight_g" | "status" | "nfc_tag_id" | "qr_payload" | "created_at" | "updated_at" | "spool_id" | "supplier_id"
> & {
  available_weight_g?: number;
  status?: RollStatus;
};

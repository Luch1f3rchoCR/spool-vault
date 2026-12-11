// Read-only linear projection of the existing commercial sheet, never a second COGS engine.
export type ForecastUnit = {
  cogsPerUnit: number | null;
  priceUsed: number | null;
  contributionPerUnit: number | null;
  printerHoursPerUnit: number | null;
  laborMinutesPerUnit: number | null;
  filamentGramsPerUnit: number | null;
};
export function validForecastQuantity(quantity: number) {
  return Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 1000;
}
export function scaleForecastValue(value: number | null, quantity: number): number | null {
  if (!validForecastQuantity(quantity) || value == null || !Number.isFinite(value)) return null;
  const result = value * quantity;
  return Number.isFinite(result) ? result : null;
}
export function projectProduction(unit: ForecastUnit, quantity: number) {
  const scale = (value: number | null) => scaleForecastValue(value, quantity);
  return {
    revenue: scale(unit.priceUsed),
    cogs: scale(unit.cogsPerUnit),
    contribution: scale(unit.contributionPerUnit),
    printerHours: scale(unit.printerHoursPerUnit),
    laborMinutes: scale(unit.laborMinutesPerUnit),
    filamentGrams: scale(unit.filamentGramsPerUnit),
  };
}

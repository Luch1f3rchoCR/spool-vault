"use client";

import { useState } from "react";
import { formatMoney, formatNumber, translate, type AppLanguage, type MessageKey } from "@/lib/i18n";
import { movementTotals, type RollMovement } from "@/lib/roll-movements";

// INV-REC-01a (#101), reused by INV-REPL-01 (#102): read-only usage and balance
// history for one roll or for every roll of a filament profile. Production,
// individual usage and physical adjustments are labelled apart; adjustments are
// never presented as consumption.
export function RollMovements({ movements, lang, rollLabel, onOpenProject, limit = 30 }: {
  movements: readonly RollMovement[];
  lang: AppLanguage;
  /** When the history spans several rolls, name the physical roll of each line. */
  rollLabel?: (rollId: string) => string;
  onOpenProject?: (projectId: string) => void;
  limit?: number;
}) {
  const t = (key: MessageKey, values?: Record<string, string | number>) => translate(lang, key, values);
  const grams = (value: number) => formatNumber(value, lang, { maximumFractionDigits: 2 });
  const [filter, setFilter] = useState<"all" | "usage" | "measurements">("all");
  const totals = movementTotals(movements);
  const visible = movements.filter((item) => filter === "all" || (filter === "usage" ? item.balance === null : item.balance !== null));
  const shown = visible.slice(0, limit);
  const when = (value: string) => {
    const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
    if (Number.isNaN(date.getTime())) return value;
    return value.length === 10
      ? date.toLocaleDateString(lang === "en" ? "en" : "es-CR", { dateStyle: "medium" })
      : date.toLocaleString(lang === "en" ? "en" : "es-CR", { dateStyle: "medium", timeStyle: "short" });
  };
  const money = (value: number, currency: string) => {
    try { return formatMoney(value, currency, lang); } catch { return `${currency} ${grams(value)}`; }
  };

  return (
    <section className="roll-movements" aria-label={t("movements.title")}>
      <div className="roll-movements-head">
        <h3>{t("movements.title")}</h3>
        <p>{t("movements.totals", { production: grams(totals.productionGrams), individual: grams(totals.individualGrams), count: totals.measurements })}
          {totals.projectGrams > 0 && ` · ${t("movements.totalsProject", { grams: grams(totals.projectGrams) })}`}</p>
      </div>
      <div className="roll-movements-filter" role="group" aria-label={t("movements.filter")}>
        {(["all", "usage", "measurements"] as const).map((value) => (
          <button key={value} type="button" aria-pressed={filter === value} className={filter === value ? "active" : ""}
            onClick={() => setFilter(value)}>{t(`movements.filter.${value}` as MessageKey)}</button>
        ))}
      </div>
      {shown.length ? (
        <ol className="roll-movements-list">
          {shown.map((item) => (
            <li key={item.id} className={`roll-movement roll-movement-${item.kind}`}>
              <div className="roll-movement-main">
                <span className="roll-movement-kind">{t(`movements.kind.${item.kind}` as MessageKey)}</span>
                <time dateTime={item.at}>{when(item.at)}</time>
                {rollLabel && <small>{rollLabel(item.rollId)}</small>}
              </div>
              <div className="roll-movement-detail">
                {item.balance === null ? (
                  <>
                    <strong>{t("movements.used", { grams: grams(item.grams ?? 0) })}</strong>
                    {(item.kind === "production" || item.kind === "project") && item.projectId && onOpenProject ? (
                      <button type="button" className="roll-movement-link" onClick={() => onOpenProject(item.projectId!)}>
                        {t("movements.project", { name: item.projectName ?? "—" })}
                      </button>
                    ) : item.projectName ? (
                      <span>{t(item.kind === "production" || item.kind === "project" ? "movements.project" : "movements.recordedAs", { name: item.projectName })}</span>
                    ) : null}
                    {item.cost !== null && item.currency && <small>{money(item.cost, item.currency)}</small>}
                  </>
                ) : (
                  <>
                    <strong>{t("movements.balance", { grams: grams(item.balance) })}</strong>
                    {item.kind === "scale" && item.gross !== null && item.tare !== null && (
                      <span>{t("movements.scale", { gross: grams(item.gross), tare: grams(item.tare) })}</span>
                    )}
                  </>
                )}
                {item.notes && <small className="roll-movement-notes">{item.notes}</small>}
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="empty-state">{t("movements.empty")}</p>
      )}
      <p className="roll-movements-note">{t("movements.note")}</p>
    </section>
  );
}

export type ReconciliationDatePreset = "today" | "last7Days" | "last30Days";

export type ReconciliationPresetRange = {
  startDate: string;
  endDate: string;
};

function formatUtcDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getReconciliationPresetRange(
  preset: ReconciliationDatePreset,
  now: Date = new Date(),
): ReconciliationPresetRange {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const daysBack = preset === "today" ? 0 : preset === "last7Days" ? 6 : 29;
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - daysBack);
  return { startDate: formatUtcDate(start), endDate: formatUtcDate(today) };
}

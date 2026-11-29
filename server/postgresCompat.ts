/** PostgreSQL result helpers used by migrated mutation code. */
export function insertedId(result: unknown): number {
  const row = Array.isArray(result) ? (result as Array<Record<string, unknown>>)[0] : undefined;
  return Number(row?.id ?? row?.insertId ?? 0);
}

export function affectedRows(result: unknown): number {
  const value = result as { count?: number; rowCount?: number } | Array<{ affectedRows?: number }>;
  // postgres-js returns a Result array with a non-enumerable `count` property.
  // Check count first; otherwise every UPDATE would look like zero rows changed.
  if (typeof value === "object" && value !== null && "count" in value) {
    return Number((value as { count?: number }).count ?? 0);
  }
  if (typeof value === "object" && value !== null && "rowCount" in value) {
    return Number((value as { rowCount?: number }).rowCount ?? 0);
  }
  if (Array.isArray(value)) return Number(value[0]?.affectedRows ?? 0);
  return 0;
}

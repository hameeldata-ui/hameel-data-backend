export function getPaystackCallbackReference(search: string): string {
  const query = search.includes("?") ? search.slice(search.indexOf("?") + 1) : search.startsWith("?") ? search.slice(1) : search;
  const params = new URLSearchParams(query.split("#", 1)[0]);
  return params.get("reference") || params.get("trxref") || "";
}

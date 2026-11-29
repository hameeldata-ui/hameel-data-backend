export type SortablePlan = {
  id: number;
  network: string;
  sellingPriceKobo: number;
};

export function sortPlansByNetworkAndPrice<T extends SortablePlan>(plans: readonly T[]): T[] {
  const networkOrder = new Map<string, number>();
  for (const plan of plans) {
    if (!networkOrder.has(plan.network)) networkOrder.set(plan.network, networkOrder.size);
  }
  return [...plans].sort((a, b) => (networkOrder.get(a.network) ?? Number.MAX_SAFE_INTEGER) - (networkOrder.get(b.network) ?? Number.MAX_SAFE_INTEGER) || a.sellingPriceKobo - b.sellingPriceKobo || a.id - b.id);
}

export function cheapestPlanIdsByNetwork<T extends SortablePlan>(plans: readonly T[]): Set<number> {
  const cheapest = new Map<string, T>();
  for (const plan of plans) {
    const current = cheapest.get(plan.network);
    if (!current || plan.sellingPriceKobo < current.sellingPriceKobo || (plan.sellingPriceKobo === current.sellingPriceKobo && plan.id < current.id)) {
      cheapest.set(plan.network, plan);
    }
  }
  const result = new Set<number>();
  cheapest.forEach(plan => result.add(plan.id));
  return result;
}

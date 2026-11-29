import { describe, expect, it } from "vitest";
import { cheapestPlanIdsByNetwork, sortPlansByNetworkAndPrice } from "../shared/catalog";

describe("customer plan catalogue ordering", () => {
  it("keeps networks grouped and sorts each group by selling price ascending", () => {
    const plans = [
      { id: 4, network: "Airtel", sellingPriceKobo: 90000 },
      { id: 2, network: "MTN", sellingPriceKobo: 120000 },
      { id: 1, network: "MTN", sellingPriceKobo: 50000 },
      { id: 3, network: "Airtel", sellingPriceKobo: 40000 },
    ];
    expect(sortPlansByNetworkAndPrice(plans).map(plan => plan.id)).toEqual([3, 4, 1, 2]);
  });

  it("marks exactly one cheapest plan per network, with the lower id breaking ties", () => {
    const plans = [
      { id: 5, network: "MTN", sellingPriceKobo: 50000 },
      { id: 2, network: "MTN", sellingPriceKobo: 50000 },
      { id: 7, network: "Glo", sellingPriceKobo: 30000 },
      { id: 8, network: "Glo", sellingPriceKobo: 40000 },
    ];
    expect([...cheapestPlanIdsByNetwork(plans)]).toEqual([2, 7]);
  });
});

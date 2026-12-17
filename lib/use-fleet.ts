"use client";

import { useSearchParams } from "next/navigation";
import { DEFAULT_FLEET_CODE, findFleet, FLEETS } from "@/lib/fleets";

export function useFleet(defaultFleetCode: string = DEFAULT_FLEET_CODE) {
  const params = useSearchParams();
  const requested = params.get("fleet")?.trim() || null;
  const found = findFleet(requested ?? defaultFleetCode);
  return {
    fleet: found ?? FLEETS[0],
    unknownCode: requested && !found ? requested : null,
    params,
  };
}

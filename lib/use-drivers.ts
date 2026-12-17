"use client";

import { useCallback, useEffect, useState } from "react";
import { parseDocuments, parsePlan, type DriverProfile, type Fleet } from "@/lib/fleets";
import { getSupabase } from "@/lib/supabase";

export type DriverStorage = "loading" | "database" | "browser";

function storageKey(code: string) {
  return `taxi:drivers:${code}`;
}

function normalize(raw: Partial<DriverProfile> | null | undefined): DriverProfile | null {
  const name = raw?.name?.trim();
  if (!name) return null;
  return {
    id: raw?.id,
    name,
    plate: raw?.plate?.trim() ?? "",
    plan: parsePlan(raw?.plan),
    status: raw?.status === "inactive" ? "inactive" : "active",
    vehicle: raw?.vehicle?.trim() ?? "",
    phone: raw?.phone?.trim() ?? "",
    lineId: raw?.lineId?.trim() ?? "",
    documents: parseDocuments(raw?.documents),
  };
}

function withContact(driver: DriverProfile): DriverProfile {
  return normalize(driver) ?? driver;
}

function toRow(fleetCode: string, driver: DriverProfile) {
  return {
    tenant_id: fleetCode,
    name: driver.name,
    plate: driver.plate,
    vehicle: driver.vehicle ?? "",
    phone: driver.phone ?? "",
    line_id: driver.lineId ?? "",
    plan: driver.plan,
    status: driver.status === "inactive" ? "inactive" : "active",
    documents: driver.documents ?? [],
  };
}

export function useDrivers(fleet: Fleet) {
  const [drivers, setDrivers] = useState<DriverProfile[]>(() => fleet.drivers.map(withContact));
  const [storage, setStorage] = useState<DriverStorage>("loading");

  useEffect(() => {
    let active = true;
    const seeded = fleet.drivers.map(withContact);

    async function load() {
      const { data, error } = await getSupabase().from("drivers").select("*").eq("tenant_id", fleet.code);
      if (!active) return;
      if (!error && data) {
        setStorage("database");
        const remote = data
          .map((row) =>
            normalize({
              id: String(row.id),
              name: row.name as string,
              plate: (row.plate as string) ?? "",
              vehicle: (row.vehicle as string) ?? "",
              phone: (row.phone as string) ?? "",
              lineId: (row.line_id as string) ?? "",
              plan: row.plan as DriverProfile["plan"],
              status: row.status as DriverProfile["status"],
              documents: row.documents,
            }),
          )
          .filter((driver): driver is DriverProfile => driver != null);
        setDrivers(remote.length ? remote : seeded);
        return;
      }

      setStorage("browser");
      const saved = window.localStorage.getItem(storageKey(fleet.code));
      if (!saved) {
        setDrivers(seeded);
        return;
      }
      try {
        const parsed = JSON.parse(saved) as Partial<DriverProfile>[];
        const next = parsed.map(normalize).filter((driver): driver is DriverProfile => driver != null);
        setDrivers(next.length ? next : seeded);
      } catch {
        setDrivers(seeded);
      }
    }

    const timer = setTimeout(() => void load(), 0);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [fleet]);

  const saveLocal = useCallback(
    (next: DriverProfile[]) => {
      window.localStorage.setItem(storageKey(fleet.code), JSON.stringify(next));
      setDrivers(next);
    },
    [fleet.code],
  );

  const upsert = useCallback(
    async (driver: DriverProfile) => {
      const clean = withContact(driver);
      if (storage === "database") {
        const row = toRow(fleet.code, clean);
        if (clean.id) {
          const { error } = await getSupabase().from("drivers").update(row).eq("id", clean.id);
          if (error) throw new Error(error.message);
        } else {
          const { data, error } = await getSupabase().from("drivers").insert(row).select("id").single();
          if (error) throw new Error(error.message);
          clean.id = String(data.id);
        }
        setDrivers((prev) => {
          const index = prev.findIndex((item) => item.id === clean.id || item.name === clean.name);
          if (index < 0) return [...prev, clean];
          const next = [...prev];
          next[index] = clean;
          return next;
        });
        return clean;
      }
      const next = [...drivers];
      const index = next.findIndex((item) => (clean.id && item.id === clean.id) || item.name === clean.name);
      if (index < 0) next.push(clean);
      else next[index] = clean;
      saveLocal(next);
      return clean;
    },
    [drivers, fleet.code, saveLocal, storage],
  );

  return { drivers, storage, upsert };
}

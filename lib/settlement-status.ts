import { getSupabase } from "@/lib/supabase";

export type SettleState = "unsettled" | "settled";

function localKey(fleet: string, month: string) {
  return `taxi:settled:${fleet}:${month}`;
}

export async function loadSettleStates(fleet: string, month: string): Promise<Record<string, SettleState>> {
  const [year, mon] = month.split("-").map(Number);
  const { data, error } = await getSupabase()
    .from("settlement_records")
    .select("driver_name,status")
    .eq("tenant_id", fleet)
    .eq("year", year)
    .eq("month", mon);
  if (!error && data) {
    return Object.fromEntries(data.map((row) => [String(row.driver_name), row.status === "settled" ? "settled" : "unsettled"]));
  }
  try {
    return JSON.parse(window.localStorage.getItem(localKey(fleet, month)) ?? "{}") as Record<string, SettleState>;
  } catch {
    return {};
  }
}

export async function saveSettleState(fleet: string, month: string, driverName: string, status: SettleState) {
  const [year, mon] = month.split("-").map(Number);
  const current = await loadSettleStates(fleet, month);
  const next = { ...current, [driverName]: status };
  window.localStorage.setItem(localKey(fleet, month), JSON.stringify(next));
  const { error } = await getSupabase().from("settlement_records").upsert(
    {
      tenant_id: fleet,
      year,
      month: mon,
      driver_name: driverName,
      status,
      settled_at: status === "settled" ? new Date().toISOString() : null,
    },
    { onConflict: "tenant_id,year,month,driver_name" },
  );
  if (error && !/does not exist|schema cache|settlement_records/i.test(error.message)) throw new Error(error.message);
}

import { getSupabase } from "@/lib/supabase";

export interface PassengerProfile {
  displayName: string;
  phone: string;
  defaultNote: string;
}

export interface SavedAddress {
  id: string;
  label: string;
  address: string;
  lat?: number | null;
  lng?: number | null;
}

const emptyProfile: PassengerProfile = { displayName: "", phone: "", defaultNote: "" };

export function deviceId() {
  const key = "taxi:device-id";
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const id = crypto.randomUUID();
  window.localStorage.setItem(key, id);
  return id;
}

export function passengerKey(lineUserId: string | undefined, _phone = "") {
  if (lineUserId) return `line:${lineUserId}`;
  return `device:${deviceId()}`;
}

function profileKey(fleet: string, key: string) {
  return `taxi:profile:${fleet}:${key}`;
}

function addressKey(fleet: string, key: string) {
  return `taxi:addresses:${fleet}:${key}`;
}

function historyKey(fleet: string) {
  return `taxi:history:${fleet}`;
}

export function rememberOrder(fleet: string, orderId: string) {
  const ids = readHistoryIds(fleet);
  if (!ids.includes(orderId)) window.localStorage.setItem(historyKey(fleet), JSON.stringify([orderId, ...ids].slice(0, 80)));
}

export function readHistoryIds(fleet: string) {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(historyKey(fleet)) ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export async function loadProfile(fleet: string, key: string): Promise<PassengerProfile> {
  const { data, error } = await getSupabase()
    .from("passenger_profiles")
    .select("display_name,phone,default_note")
    .eq("tenant_id", fleet)
    .eq("passenger_key", key)
    .maybeSingle();
  if (!error && data) {
    return {
      displayName: String(data.display_name ?? ""),
      phone: String(data.phone ?? ""),
      defaultNote: String(data.default_note ?? ""),
    };
  }
  try {
    const saved = JSON.parse(window.localStorage.getItem(profileKey(fleet, key)) ?? "null") as PassengerProfile | null;
    return saved ? { ...emptyProfile, ...saved } : emptyProfile;
  } catch {
    return emptyProfile;
  }
}

export async function saveProfile(fleet: string, key: string, profile: PassengerProfile) {
  window.localStorage.setItem(profileKey(fleet, key), JSON.stringify(profile));
  const { error } = await getSupabase().from("passenger_profiles").upsert(
    {
      tenant_id: fleet,
      passenger_key: key,
      display_name: profile.displayName,
      phone: profile.phone,
      default_note: profile.defaultNote,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "tenant_id,passenger_key" },
  );
  if (error && !/does not exist|schema cache|passenger_profiles/i.test(error.message)) throw new Error(error.message);
}

function readLocalAddresses(fleet: string, key: string): SavedAddress[] {
  try {
    const saved = JSON.parse(window.localStorage.getItem(addressKey(fleet, key)) ?? "[]") as SavedAddress[];
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

function withLocalPoints(rows: SavedAddress[], local: SavedAddress[]) {
  return rows.map((row) => {
    const match = local.find((item) => item.id === row.id || (item.label === row.label && item.address === row.address));
    return {
      ...row,
      lat: row.lat ?? match?.lat ?? null,
      lng: row.lng ?? match?.lng ?? null,
    };
  });
}

export async function loadAddresses(fleet: string, key: string): Promise<SavedAddress[]> {
  const local = readLocalAddresses(fleet, key);
  const { data, error } = await getSupabase()
    .from("saved_addresses")
    .select("id,label,address")
    .eq("tenant_id", fleet)
    .eq("passenger_key", key)
    .order("id");
  if (!error && data) {
    if (!data.length && local.length) return local;
    return withLocalPoints(
      data.map((row) => ({ id: String(row.id), label: String(row.label ?? ""), address: String(row.address ?? "") })),
      local,
    );
  }
  return local;
}

export async function saveAddresses(fleet: string, key: string, addresses: SavedAddress[]) {
  window.localStorage.setItem(addressKey(fleet, key), JSON.stringify(addresses));
  const supabase = getSupabase();
  const { error: readError } = await supabase.from("saved_addresses").select("id").eq("tenant_id", fleet).eq("passenger_key", key).limit(1);
  if (readError) return;
  await supabase.from("saved_addresses").delete().eq("tenant_id", fleet).eq("passenger_key", key);
  if (!addresses.length) return;
  const { error } = await supabase.from("saved_addresses").insert(
    addresses.map((item) => ({
      tenant_id: fleet,
      passenger_key: key,
      label: item.label,
      address: item.address,
    })),
  );
  if (error) throw new Error(error.message);
}

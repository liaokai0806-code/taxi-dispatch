import { DEFAULT_FLEET_CODE, type Fleet } from "@/lib/fleets";
import { getSupabase } from "@/lib/supabase";

export type OrderStatus = "pending" | "accepted" | "picked_up" | "completed" | "cancelled";
export type PaymentType = "cash" | "senior_card" | "card";

export interface Order {
  id: string | number;
  createdAt: string;
  customerName: string;
  phone: string;
  pickup: string;
  dropoff: string;
  status: OrderStatus;
  rawStatus: unknown;
  driverName: string | null;
  fare: number | null;
  estimatedFare: number | null;
  distanceKm: number | null;
  paymentType: PaymentType;
  subsidyAmount: number;
  source: string;
  note: string;
  lineUserId: string;
  lineDisplayName: string;
  passengerKey: string;
  etaMinutes: number | null;
  isQueued: boolean;
  fareType: string;
  tenantId: string;
  acceptedAt: string | null;
  pickedUpAt: string | null;
  completedAt: string | null;
  driverLat: number | null;
  driverLng: number | null;
  driverLocationUpdatedAt: string | null;
  arrivedAt: string | null;
  cancelReason: string;
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  pending: "待派車",
  accepted: "司機已接單",
  picked_up: "載客中",
  completed: "已完成",
  cancelled: "已取消",
};

export const PAYMENT_LABELS: Record<PaymentType, string> = {
  cash: "現金",
  senior_card: "敬老愛心卡",
  card: "刷卡／行動支付",
};

export const OPTIONAL_COLUMNS = [
  "status",
  "fare",
  "driver_info",
  "source_channel",
  "tenant_id",
  "estimated_fare",
  "distance_km",
  "payment_type",
  "subsidy_amount",
  "note",
  "passenger_phone",
  "line_user_id",
  "line_display_name",
  "passenger_key",
  "eta_minutes",
  "is_queued",
  "fare_type",
  "accepted_at",
  "picked_up_at",
  "completed_at",
  "driver_lat",
  "driver_lng",
  "driver_location_updated_at",
  "arrived_at",
  "cancel_reason",
] as const;

/** Values the existing /report page already reads, so both UIs stay in sync. */
const STATUS_DB_VALUE: Record<OrderStatus, string> = {
  pending: "pending",
  accepted: "assigned",
  picked_up: "picked_up",
  completed: "dropped_off",
  cancelled: "cancelled",
};

export type OptionalColumn = (typeof OPTIONAL_COLUMNS)[number];

export interface OrdersSchema {
  dropoffColumn: "dropoff" | "drop_off";
  has: Record<OptionalColumn, boolean>;
  missing: OptionalColumn[];
}

export class SchemaError extends Error {
  constructor(public column: OptionalColumn, message: string) {
    super(message);
  }
}

const STATUS_ALIASES: Record<string, OrderStatus> = {
  pending: "pending",
  new: "pending",
  waiting: "pending",
  待派車: "pending",
  待接單: "pending",
  accepted: "accepted",
  assigned: "accepted",
  dispatched: "accepted",
  已接單: "accepted",
  已派車: "accepted",
  picked_up: "picked_up",
  on_trip: "picked_up",
  in_progress: "picked_up",
  載客中: "picked_up",
  已上車: "picked_up",
  completed: "completed",
  dropped_off: "completed",
  done: "completed",
  finished: "completed",
  已完成: "completed",
  cancelled: "cancelled",
  canceled: "cancelled",
  已取消: "cancelled",
};

async function columnExists(column: string) {
  const { error } = await getSupabase().from("orders").select(column).limit(1);
  if (!error) return true;
  if (error.code === "42703" || error.code === "PGRST204") return false;
  throw new Error(`無法讀取 orders 資料表：${error.message}`);
}

async function probeSchema(): Promise<OrdersSchema> {
  const [hasDropoff, ...optional] = await Promise.all([
    columnExists("dropoff"),
    ...OPTIONAL_COLUMNS.map((column) => columnExists(column)),
  ]);
  const has = Object.fromEntries(OPTIONAL_COLUMNS.map((column, i) => [column, optional[i]])) as Record<
    OptionalColumn,
    boolean
  >;
  return {
    dropoffColumn: hasDropoff ? "dropoff" : "drop_off",
    has,
    missing: OPTIONAL_COLUMNS.filter((column) => !has[column]),
  };
}

let schemaPromise: Promise<OrdersSchema> | null = null;

export function loadSchema(): Promise<OrdersSchema> {
  if (!schemaPromise) {
    schemaPromise = probeSchema().catch((error: unknown) => {
      schemaPromise = null;
      throw error;
    });
  }
  return schemaPromise;
}

function toNumber(value: unknown) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toText(value: unknown) {
  return value == null ? "" : String(value);
}

function normalizeStatus(value: unknown): OrderStatus {
  if (value == null) return "pending";
  return STATUS_ALIASES[String(value).trim().toLowerCase()] ?? "pending";
}

export function normalizeOrder(row: Record<string, unknown>, schema: OrdersSchema): Order {
  const driverName = toText(row.driver_info).trim();
  return {
    id: row.id as string | number,
    createdAt: toText(row.created_at),
    customerName: toText(row.customer_name) || "未填姓名",
    phone: toText(row.passenger_phone) || toText(row.phone),
    pickup: toText(row.pickup) || "未填上車地點",
    dropoff: toText(row[schema.dropoffColumn]) || "未填下車地點",
    status: normalizeStatus(row.status),
    rawStatus: row.status ?? null,
    driverName: driverName || null,
    fare: toNumber(row.fare),
    estimatedFare: toNumber(row.estimated_fare) ?? toNumber(row.fare),
    distanceKm: toNumber(row.distance_km),
    paymentType: row.payment_type === "senior_card" || row.payment_type === "card" ? row.payment_type : "cash",
    subsidyAmount: toNumber(row.subsidy_amount) ?? 0,
    source: toText(row.source_channel) || "一般叫車",
    note: toText(row.note),
    lineUserId: toText(row.line_user_id),
    lineDisplayName: toText(row.line_display_name),
    passengerKey: toText(row.passenger_key),
    etaMinutes: toNumber(row.eta_minutes),
    isQueued: row.is_queued === true,
    fareType: toText(row.fare_type),
    tenantId: toText(row.tenant_id) || DEFAULT_FLEET_CODE,
    acceptedAt: row.accepted_at ? toText(row.accepted_at) : null,
    pickedUpAt: row.picked_up_at ? toText(row.picked_up_at) : null,
    completedAt: row.completed_at ? toText(row.completed_at) : null,
    driverLat: toNumber(row.driver_lat),
    driverLng: toNumber(row.driver_lng),
    driverLocationUpdatedAt: row.driver_location_updated_at ? toText(row.driver_location_updated_at) : null,
    arrivedAt: row.arrived_at ? toText(row.arrived_at) : null,
    cancelReason: toText(row.cancel_reason),
  };
}

/** Before tenant_id exists, every row is treated as belonging to the default fleet. */
export function fleetCanUseData(fleet: Fleet, schema: OrdersSchema) {
  return schema.has.tenant_id || fleet.code === DEFAULT_FLEET_CODE;
}

export interface FetchOrdersOptions {
  from?: string;
  to?: string;
  limit?: number;
}

export async function fetchOrders(fleet: Fleet, schema: OrdersSchema, options: FetchOrdersOptions = {}) {
  if (!fleetCanUseData(fleet, schema)) return [];

  let query = getSupabase().from("orders").select("*").order("created_at", { ascending: false });
  if (schema.has.tenant_id) query = query.eq("tenant_id", fleet.code);
  if (options.from) query = query.gte("created_at", options.from);
  if (options.to) query = query.lt("created_at", options.to);
  query = query.limit(options.limit ?? 500);

  const { data, error } = await query;
  if (error) throw new Error(`讀取訂單失敗：${error.message}`);
  return (data ?? []).map((row) => normalizeOrder(row, schema));
}

export async function countOrders(fleet: Fleet, schema: OrdersSchema) {
  if (!fleetCanUseData(fleet, schema)) return 0;
  let query = getSupabase().from("orders").select("id", { count: "exact", head: true });
  if (schema.has.tenant_id) query = query.eq("tenant_id", fleet.code);
  const { count, error } = await query;
  if (error) throw new Error(`統計訂單失敗：${error.message}`);
  return count ?? 0;
}

export async function fetchOrder(id: string | number, schema: OrdersSchema) {
  const { data, error } = await getSupabase().from("orders").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`讀取訂單失敗：${error.message}`);
  return data ? normalizeOrder(data, schema) : null;
}

export interface NewOrderInput {
  pickup: string;
  dropoff: string;
  estimatedFare: number;
  distanceKm: number;
  note: string;
  source: string;
  customerName?: string;
  lineUserId?: string;
  lineDisplayName?: string;
  passengerKey?: string;
  phone?: string;
  fareType?: string;
  paymentType?: PaymentType;
}

export async function createOrder(fleet: Fleet, schema: OrdersSchema, input: NewOrderInput) {
  if (!fleetCanUseData(fleet, schema)) {
    throw new SchemaError("tenant_id", `orders 尚未有 tenant_id 欄位，${fleet.name} 的訂單無法與仟合計程車隔離。請先執行 supabase_schema.sql。`);
  }

  const row: Record<string, unknown> = {
    customer_name: input.customerName?.trim() || input.lineDisplayName?.trim() || "乘客",
    phone: "",
    pickup: input.pickup,
    [schema.dropoffColumn]: input.dropoff,
  };
  if (schema.has.passenger_phone) row.passenger_phone = input.phone?.trim() || null;
  if (input.phone?.trim()) row.phone = input.phone.trim();
  if (schema.has.passenger_key && input.passengerKey) row.passenger_key = input.passengerKey;
  if (schema.has.fare_type && input.fareType) row.fare_type = input.fareType;
  if (schema.has.is_queued) row.is_queued = false;
  if (schema.has.status) row.status = STATUS_DB_VALUE.pending;
  if (schema.has.tenant_id) row.tenant_id = fleet.code;
  if (schema.has.estimated_fare) row.estimated_fare = input.estimatedFare;
  else if (schema.has.fare) row.fare = input.estimatedFare;
  if (schema.has.distance_km) row.distance_km = input.distanceKm;
  if (schema.has.source_channel) row.source_channel = input.source;
  if (schema.has.note && input.note) row.note = input.note;
  if (schema.has.payment_type) row.payment_type = input.paymentType ?? "cash";
  if (schema.has.line_user_id && input.lineUserId) row.line_user_id = input.lineUserId;
  if (schema.has.line_display_name && input.lineDisplayName) row.line_display_name = input.lineDisplayName;

  const { data, error } = await getSupabase().from("orders").insert(row).select("*").single();
  if (error) throw new Error(`送出訂單失敗：${error.message}`);
  return normalizeOrder(data, schema);
}

export interface OrderPatch {
  status?: OrderStatus;
  driverName?: string | null;
  fare?: number;
  paymentType?: PaymentType;
  subsidyAmount?: number;
  etaMinutes?: number;
  isQueued?: boolean;
  arrivedAt?: string | null;
  cancelReason?: string;
}

const STATUS_TIMESTAMP: Partial<Record<OrderStatus, OptionalColumn>> = {
  accepted: "accepted_at",
  picked_up: "picked_up_at",
  completed: "completed_at",
};

/**
 * Updates only if the row still has the status it had when it was loaded,
 * so two drivers grabbing the same order cannot both win.
 */
export async function updateOrder(order: Order, schema: OrdersSchema, patch: OrderPatch) {
  if (!schema.has.status) {
    throw new SchemaError("status", "orders 沒有 status 欄位，無法更新訂單狀態。請先執行 supabase_schema.sql。");
  }

  const row: Record<string, unknown> = {};
  if (patch.status) {
    row.status = STATUS_DB_VALUE[patch.status];
    const tsColumn = STATUS_TIMESTAMP[patch.status];
    if (tsColumn && schema.has[tsColumn]) row[tsColumn] = new Date().toISOString();
  }
  if (patch.driverName !== undefined && schema.has.driver_info) row.driver_info = patch.driverName ?? "";
  if (patch.fare !== undefined && schema.has.fare) row.fare = patch.fare;
  if (patch.paymentType !== undefined && schema.has.payment_type) row.payment_type = patch.paymentType;
  if (patch.subsidyAmount !== undefined && schema.has.subsidy_amount) row.subsidy_amount = patch.subsidyAmount;
  if (patch.etaMinutes !== undefined && schema.has.eta_minutes) row.eta_minutes = patch.etaMinutes;
  if (patch.isQueued !== undefined && schema.has.is_queued) row.is_queued = patch.isQueued;
  if (patch.arrivedAt !== undefined && schema.has.arrived_at) row.arrived_at = patch.arrivedAt;
  if (patch.cancelReason !== undefined && schema.has.cancel_reason) row.cancel_reason = patch.cancelReason;

  let query = getSupabase().from("orders").update(row).eq("id", order.id);
  query = order.rawStatus == null ? query.is("status", null) : query.eq("status", order.rawStatus as string);

  const { data, error } = await query.select("*");
  if (error) throw new Error(`更新訂單失敗：${error.message}`);
  if (!data || data.length === 0) {
    throw new Error("更新沒有生效：這張單可能已被其他人處理，或資料表尚未開放更新權限（UPDATE）。");
  }
  return normalizeOrder(data[0], schema);
}

/** Writes the driver's live coordinates without changing order status. */
export async function updateDriverLocation(orderId: string | number, schema: OrdersSchema, lat: number, lng: number) {
  if (!schema.has.driver_lat || !schema.has.driver_lng || !schema.has.driver_location_updated_at) {
    throw new SchemaError("driver_lat", "orders 尚未有司機位置欄位。請先執行 supabase_schema.sql。");
  }

  const { error } = await getSupabase()
    .from("orders")
    .update({
      driver_lat: lat,
      driver_lng: lng,
      driver_location_updated_at: new Date().toISOString(),
    })
    .eq("id", orderId)
    .eq("status", STATUS_DB_VALUE.accepted);
  if (error) throw new Error(`更新司機位置失敗：${error.message}`);
}

export function subscribeOrders(channelName: string, filter: string | undefined, onChange: () => void, onStatus: (status: string) => void) {
  const supabase = getSupabase();
  const channel = supabase
    .channel(channelName)
    .on("postgres_changes", { event: "*", schema: "public", table: "orders", ...(filter ? { filter } : {}) }, () => onChange())
    .subscribe((status) => onStatus(status));
  return () => {
    void supabase.removeChannel(channel);
  };
}

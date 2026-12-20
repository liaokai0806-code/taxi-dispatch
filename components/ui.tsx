import { CircleAlert, Database, Radio, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
import { STATUS_LABELS, type OptionalColumn, type OrderStatus, type OrdersSchema } from "@/lib/orders";
import type { RealtimeState } from "@/lib/use-orders";

const STATUS_STYLES: Record<OrderStatus, string> = {
  pending: "bg-amber-100 text-amber-900 ring-amber-200",
  accepted: "bg-sky-100 text-sky-800 ring-sky-200",
  picked_up: "bg-violet-100 text-violet-800 ring-violet-200",
  completed: "bg-emerald-100 text-emerald-800 ring-emerald-200",
  cancelled: "bg-zinc-100 text-zinc-500 ring-zinc-200",
};

export function StatusBadge({ status, label }: { status: OrderStatus; label?: string }) {
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${STATUS_STYLES[status]}`}>
      {label ?? STATUS_LABELS[status]}
    </span>
  );
}

export function RealtimeIndicator({ state }: { state: RealtimeState }) {
  const label = { connecting: "連線中", live: "即時同步", polling: "每 15 秒更新" }[state];
  const color = { connecting: "bg-zinc-400", live: "bg-emerald-500", polling: "bg-amber-500" }[state];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/80 px-2.5 py-1 text-xs text-zinc-700 ring-1 ring-zinc-200">
      <Radio className="size-3.5" />
      <span className={`size-2 rounded-full ${color} ${state === "live" ? "animate-pulse" : ""}`} />
      {label}
    </span>
  );
}

const COLUMN_PURPOSE: Partial<Record<OptionalColumn, string>> = {
  status: "訂單狀態流轉",
  driver_info: "記錄接單司機",
  passenger_phone: "乘客電話改為可空",
  line_user_id: "LINE 用戶 ID",
  line_display_name: "LINE 顯示名稱",
  tenant_id: "多車行資料隔離",
  fare: "實收車資",
  payment_type: "敬老愛心卡拆帳",
  subsidy_amount: "補貼金額",
  driver_lat: "司機即時緯度",
  driver_lng: "司機即時經度",
  driver_location_updated_at: "司機位置更新時間",
  arrived_at: "司機抵達上車點時間",
  cancel_reason: "取消原因",
};

export function SchemaNotice({ schema, need }: { schema: OrdersSchema | null; need: OptionalColumn[] }) {
  if (!schema) return null;
  const missing = need.filter((column) => !schema.has[column]);
  if (missing.length === 0) return null;

  return (
    <div className="flex gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <Database className="mt-0.5 size-5 shrink-0" />
      <div>
        <p className="font-semibold">資料庫尚未擴充，部分功能以預設值顯示</p>
        <p className="mt-1 leading-6">
          orders 缺少欄位：
          {missing.map((column) => (
            <code key={column} className="mx-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-xs">
              {column}
              {COLUMN_PURPOSE[column] ? `（${COLUMN_PURPOSE[column]}）` : ""}
            </code>
          ))}
          。請到 Supabase SQL Editor 執行專案根目錄的 <code className="font-semibold">supabase_schema.sql</code>。
        </p>
      </div>
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
      <CircleAlert className="mt-0.5 size-5 shrink-0" />
      <p className="leading-6">{message}</p>
    </div>
  );
}

export function Loading({ label = "載入中…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-16 text-sm text-zinc-500">
      <LoaderCircle className="size-5 animate-spin" />
      {label}
    </div>
  );
}

export function StatCard({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: string; icon: ReactNode }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between text-sm text-zinc-500">
        {label}
        <span className="text-zinc-400">{icon}</span>
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight text-zinc-900">{value}</p>
      {hint ? <p className="mt-1 text-xs text-zinc-500">{hint}</p> : null}
    </div>
  );
}

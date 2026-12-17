"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, CircleCheck, Database, MapPin, ShieldCheck, Store, Users } from "lucide-react";
import { OpsShell } from "@/components/ops-shell";
import { ErrorBox } from "@/components/ui";
import { FLEETS, findFleet, withFleet, type Fleet } from "@/lib/fleets";
import { formatCurrency } from "@/lib/format";
import { countOrders, fleetCanUseData } from "@/lib/orders";
import { useFleet } from "@/lib/use-fleet";
import { useSchema } from "@/lib/use-orders";
import { PLANS } from "@/lib/plans";

export function TenantsApp() {
  const { fleet, unknownCode } = useFleet();
  const router = useRouter();
  const { schema, error } = useSchema();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [counts, setCounts] = useState<Record<string, number | null>>({});

  useEffect(() => {
    if (!schema) return;
    let active = true;
    Promise.all(FLEETS.map((f) => countOrders(f, schema).catch(() => null))).then((values) => {
      if (active) setCounts(Object.fromEntries(FLEETS.map((f, i) => [f.code, values[i]])));
    });
    return () => {
      active = false;
    };
  }, [schema]);

  function switchByCode(event: FormEvent) {
    event.preventDefault();
    const target = findFleet(code);
    if (!target) {
      setCodeError(`找不到車行代碼「${code}」。可用代碼：${FLEETS.map((f) => f.code).join("、")}`);
      return;
    }
    setCodeError(null);
    router.push(withFleet("/tenants", target.code));
  }

  const isolated = Boolean(schema?.has.tenant_id);

  return (
    <OpsShell fleet={fleet} unknownCode={unknownCode} title="多租戶車行管理">
      {error ? <ErrorBox message={error} /> : null}

      <section
        className={`flex gap-3 rounded-2xl border p-4 text-sm ${
          isolated ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-amber-300 bg-amber-50 text-amber-950"
        }`}
      >
        {isolated ? <ShieldCheck className="size-5 shrink-0" /> : <Database className="size-5 shrink-0" />}
        <div className="leading-6">
          {schema == null ? (
            "正在檢查資料庫欄位…"
          ) : isolated ? (
            <>
              <b>資料隔離已啟用。</b>每一筆讀取、寫入與即時訂閱都會加上 <code>tenant_id = 車行代碼</code> 篩選，
              不同車行在畫面上看不到彼此的訂單。
            </>
          ) : (
            <>
              <b>orders 尚未有 tenant_id 欄位。</b>目前所有訂單都視為仟合計程車的資料，其他車行暫停讀寫以免資料混在一起。
              執行 <code>supabase_schema.sql</code> 後即可啟用多車行。
            </>
          )}
          <p className="mt-1 text-xs opacity-80">
            注意：隔離目前由前端查詢條件負責。正式對外販售前，需加上車行帳號登入，並用 Supabase RLS 依登入者的車行限制資料存取。
          </p>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-[1fr_320px]">
        <div className="grid gap-4 sm:grid-cols-2">
          {FLEETS.map((item) => (
            <FleetCard
              key={item.code}
              fleet={item}
              current={item.code === fleet.code}
              orderCount={counts[item.code]}
              available={schema ? fleetCanUseData(item, schema) : true}
            />
          ))}
        </div>

        <form onSubmit={switchByCode} className="h-fit space-y-3 rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="font-semibold">輸入車行代碼切換</h2>
          <p className="text-sm text-zinc-500">
            也可以直接在網址加上 <code className="rounded bg-zinc-100 px-1">?fleet=qianhe</code>，任何頁面都適用。
          </p>
          <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="例如：qianhe" className="input" />
          {codeError ? <p className="text-sm text-rose-600">{codeError}</p> : null}
          <button type="submit" className="btn h-11 w-full bg-zinc-900 text-white">
            切換車行 <ArrowRight className="size-4" />
          </button>
        </form>
      </section>

      <FleetSettings fleet={fleet} />
    </OpsShell>
  );
}

function FleetCard({
  fleet,
  current,
  orderCount,
  available,
}: {
  fleet: Fleet;
  current: boolean;
  orderCount: number | null | undefined;
  available: boolean;
}) {
  return (
    <article className={`rounded-2xl bg-white p-4 shadow-sm ring-2 ${current ? "ring-amber-400" : "ring-transparent"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="grid size-10 place-items-center rounded-xl" style={{ backgroundColor: fleet.brandColor }}>
            <Store className="size-5 text-white" />
          </span>
          <div>
            <h3 className="font-semibold">{fleet.name}</h3>
            <p className="text-xs text-zinc-500">
              代碼 <code>{fleet.code}</code> · {fleet.city} · {PLANS.find((p) => p.id === fleet.plan)?.name}
            </p>
          </div>
        </div>
        {current ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
            <CircleCheck className="size-3.5" /> 目前
          </span>
        ) : null}
      </div>
      <p className="mt-3 text-sm text-zinc-600">{fleet.tagline}</p>
      <div className="mt-3 flex gap-4 text-sm text-zinc-600">
        <span className="flex items-center gap-1">
          <Users className="size-4" /> {fleet.drivers.length} 位司機
        </span>
        <span>{available ? `${orderCount ?? "…"} 筆訂單` : "需 tenant_id 才能使用"}</span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {current ? null : (
          <Link href={withFleet("/tenants", fleet.code)} className="btn bg-amber-400 text-zinc-950">
            切換到此車行
          </Link>
        )}
        <Link href={withFleet("/admin", fleet.code)} className="btn bg-white text-zinc-700 ring-1 ring-zinc-200">
          總控台
        </Link>
        <Link href={withFleet("/book", fleet.code)} className="btn bg-white text-zinc-700 ring-1 ring-zinc-200">
          叫車頁
        </Link>
      </div>
    </article>
  );
}

function FleetSettings({ fleet }: { fleet: Fleet }) {
  const { fare, billing } = fleet;
  return (
    <section className="grid gap-4 md:grid-cols-3">
      <div className="rounded-2xl bg-white p-4 text-sm shadow-sm">
        <h3 className="font-semibold">車資費率</h3>
        <ul className="mt-2 space-y-1 text-zinc-600">
          <li>起跳 {formatCurrency(fare.baseFare)}（含 {fare.baseKm} 公里）</li>
          <li>續程每 {fare.stepMeters} 公尺 {fare.stepFare} 元</li>
          <li>
            夜間 {fare.nightStartHour}:00–{fare.nightEndHour}:00 加成 {Math.round(fare.nightSurchargeRate * 100)}%
          </li>
        </ul>
      </div>
      <div className="rounded-2xl bg-white p-4 text-sm shadow-sm">
        <h3 className="font-semibold">拆帳規則</h3>
        <ul className="mt-2 space-y-1 text-zinc-600">
          <li>專職月費 {formatCurrency(billing.fulltimeMonthlyFee)}／月</li>
          <li>兼職抽成 {Math.round(billing.parttimeCommissionRate * 100)}%／趟</li>
          <li>
            {billing.seniorCardLabel}每趟補貼上限 {formatCurrency(billing.seniorCardSubsidyCap)}
          </li>
        </ul>
      </div>
      <div className="rounded-2xl bg-white p-4 text-sm shadow-sm">
        <h3 className="font-semibold">熱門地標</h3>
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {fleet.landmarks.map((mark) => (
            <li key={mark.name} className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-700">
              <MapPin className="size-3.5" /> {mark.name}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

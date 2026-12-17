"use client";

import { useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import { driverFileUrl, uploadDriverFile } from "@/lib/driver-files";
import {
  DRIVER_DOCUMENTS,
  DRIVER_PLANS,
  isActiveDriver,
  planLabel,
  type DriverDocument,
  type DriverDocKind,
  type DriverProfile,
  type DriverStatus,
  type Fleet,
} from "@/lib/fleets";
import { formatDateTime } from "@/lib/format";
import type { DriverStorage } from "@/lib/use-drivers";

const empty = {
  id: undefined as string | undefined,
  name: "",
  phone: "",
  plate: "",
  vehicle: "",
  lineId: "",
  plan: "project199" as DriverProfile["plan"],
  status: "active" as DriverStatus,
  documents: [] as DriverDocument[],
};

export function DriverManager({
  fleet,
  drivers,
  storage,
  onSave,
}: {
  fleet: Fleet;
  drivers: DriverProfile[];
  storage: DriverStorage;
  onSave: (driver: DriverProfile) => Promise<DriverProfile>;
}) {
  const [draft, setDraft] = useState(empty);
  const [files, setFiles] = useState<Partial<Record<DriverDocKind, File>>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function edit(driver: DriverProfile) {
    setDraft({
      id: driver.id,
      name: driver.name,
      phone: driver.phone ?? "",
      plate: driver.plate,
      vehicle: driver.vehicle ?? "",
      lineId: driver.lineId ?? "",
      plan: driver.plan,
      status: driver.status === "inactive" ? "inactive" : "active",
      documents: driver.documents ?? [],
    });
    setFiles({});
    setError(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!draft.name.trim()) {
      setError("請填司機姓名。");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const saved = await onSave({
        ...draft,
        name: draft.name.trim(),
        documents: draft.documents,
      });
      let documents = saved.documents ?? [];
      const picked = Object.entries(files) as [DriverDocKind, File][];
      for (const [kind, file] of picked) {
        const uploaded = await uploadDriverFile(fleet.code, saved.id ?? saved.name, kind, file);
        documents = [...documents.filter((item) => item.kind !== kind), uploaded];
      }
      if (picked.length) await onSave({ ...saved, documents });
      setDraft(empty);
      setFiles({});
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function setStatus(driver: DriverProfile, status: DriverStatus) {
    setError(null);
    try {
      await onSave({ ...driver, status });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">司機建檔</h2>
        <p className="text-xs text-zinc-500">
          {storage === "database" ? "名冊已同步到 Supabase" : storage === "browser" ? "名冊先存在這台瀏覽器，執行 SQL 後改存資料庫" : "讀取中"}
        </p>
      </div>

      <ul className="mt-3 space-y-2">
        {drivers.map((driver) => (
          <li key={driver.id ?? driver.name} className="rounded-xl bg-zinc-50 p-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <b>{driver.name}</b>
                <span className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${isActiveDriver(driver) ? "bg-emerald-100 text-emerald-800" : "bg-zinc-200 text-zinc-600"}`}>
                  {isActiveDriver(driver) ? "啟用" : "已停用"}
                </span>
                <p className="mt-1 text-xs text-zinc-500">
                  {driver.phone || "未填電話"} · {driver.plate || "未填車牌"} · {driver.vehicle || "未填車型／顏色"} · {planLabel(driver.plan)}
                  {driver.lineId ? ` · LINE ${driver.lineId}` : ""}
                </p>
              </div>
              <div className="flex shrink-0 gap-2 text-xs">
                <button type="button" className="text-zinc-700 underline" onClick={() => edit(driver)}>
                  編輯
                </button>
                <button
                  type="button"
                  className="text-rose-600 underline"
                  onClick={() => void setStatus(driver, isActiveDriver(driver) ? "inactive" : "active")}
                >
                  {isActiveDriver(driver) ? "停用" : "重新啟用"}
                </button>
              </div>
            </div>
            <DocumentList documents={driver.documents ?? []} />
          </li>
        ))}
      </ul>

      <form onSubmit={submit} className="mt-4 grid gap-2 sm:grid-cols-2">
        <p className="text-sm font-semibold sm:col-span-2">{draft.id || draft.name ? `編輯 ${draft.name || "司機"}` : "新增司機"}</p>
        <input className="input h-11" placeholder="姓名" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        <input className="input h-11" placeholder="電話" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} />
        <input className="input h-11" placeholder="車牌" value={draft.plate} onChange={(e) => setDraft({ ...draft, plate: e.target.value })} />
        <input className="input h-11" placeholder="車型顏色" value={draft.vehicle} onChange={(e) => setDraft({ ...draft, vehicle: e.target.value })} />
        <input className="input h-11" placeholder="LINE ID" value={draft.lineId} onChange={(e) => setDraft({ ...draft, lineId: e.target.value })} />
        <select className="input h-11" value={draft.plan} onChange={(e) => setDraft({ ...draft, plan: e.target.value as DriverProfile["plan"] })}>
          {draft.plan === "parttime" ? <option value="parttime">兼職（舊資料）</option> : null}
          {DRIVER_PLANS.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.label}
            </option>
          ))}
        </select>
        <select className="input h-11 sm:col-span-2" value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as DriverStatus })}>
          <option value="active">狀態：啟用</option>
          <option value="inactive">狀態：停用</option>
        </select>
        <div className="grid gap-2 sm:col-span-2 sm:grid-cols-3">
          {DRIVER_DOCUMENTS.map((doc) => (
            <label key={doc.id} className="rounded-xl bg-zinc-50 p-3 text-xs text-zinc-600">
              <span className="font-semibold text-zinc-800">{doc.label}</span>
              <input
                type="file"
                accept="image/*,.pdf"
                className="mt-2 block w-full text-xs"
                onChange={(e) => setFiles((prev) => ({ ...prev, [doc.id]: e.target.files?.[0] }))}
              />
            </label>
          ))}
        </div>
        <DocumentList documents={draft.documents} />
        <div className="flex gap-2 sm:col-span-2">
          <button type="submit" disabled={busy} className="btn h-12 flex-1 bg-zinc-900 text-base text-white">
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : null}
            儲存司機
          </button>
          {draft.name ? (
            <button type="button" className="btn h-12 bg-white px-4 ring-1 ring-zinc-200" onClick={() => { setDraft(empty); setFiles({}); }}>
              取消
            </button>
          ) : null}
        </div>
      </form>
      {error ? <p className="mt-2 text-sm text-rose-600">{error}</p> : null}
    </section>
  );
}

function DocumentList({ documents }: { documents: DriverDocument[] }) {
  if (!documents.length) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-2 sm:col-span-2">
      {documents.map((doc) => {
        const label = DRIVER_DOCUMENTS.find((item) => item.id === doc.kind)?.label ?? "證件";
        return (
          <li key={`${doc.kind}-${doc.path}`}>
            <a href={driverFileUrl(doc.path)} target="_blank" rel="noreferrer" className="inline-flex rounded-lg bg-white px-2 py-1 text-xs text-sky-700 underline ring-1 ring-zinc-200">
              查看／下載{label} · {formatDateTime(doc.uploadedAt)}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

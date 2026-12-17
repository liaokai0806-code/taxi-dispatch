import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  MapPin,
  ArrowRight,
  CarTaxiFront,
  Check,
  ChevronLeft,
  HeartHandshake,
  LayoutDashboard,
  Menu,
  MessageCircle,
  Navigation,
  Receipt,
  Smartphone,
  Store,
} from "lucide-react";
import { DEFAULT_FLEET_CODE, getFleet, withFleet } from "@/lib/fleets";
import { PLANS } from "@/lib/plans";

export const metadata: Metadata = {
  title: "車行派遣 SaaS 方案",
  description: "給計程車行老闆的雲端派遣系統：線上叫車、司機即時接單、自動對帳與 LINE 叫車入口。",
};

const FEATURES = [
  { icon: Smartphone, title: "乘客手機叫車", body: "免下載 App，填電話與地點就能叫車，附熱門地標一鍵填入與車資試算。" },
  { icon: Navigation, title: "司機即時接單", body: "新訂單即時推播並置頂，搶單、接到乘客、結算三個按鈕就完成一趟。" },
  { icon: LayoutDashboard, title: "老闆總控台", body: "今日單量、進行中訂單、營收一眼看完，司機忙不過來可以手動派單。" },
  { icon: Receipt, title: "自動對帳抽成", body: "專職月費、兼職抽成混合計算，月底一鍵匯出 CSV 對帳單。" },
  { icon: HeartHandshake, title: "敬老愛心卡拆帳", body: "補貼與乘客自付自動拆開，請款金額與應撥司機金額清清楚楚。" },
  { icon: Store, title: "多車行獨立資料", body: "每家車行有自己的代碼、費率、地標與司機名冊，資料彼此隔離。" },
];

export default function PricingPage() {
  const demo = getFleet(DEFAULT_FLEET_CODE);
  const lineBookUrl = withFleet("/book", demo.code, { src: "line" });

  return (
    <div className="min-h-screen bg-[#f4f1ea] text-zinc-900">
      <header className="bg-[#1c1915] text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4">
          <div className="flex items-center gap-2 font-semibold">
            <span className="grid size-9 place-items-center rounded-xl bg-amber-400">
              <CarTaxiFront className="size-5 text-zinc-950" />
            </span>
            車行派遣雲
          </div>
          <Link href={withFleet("/admin", demo.code)} className="rounded-full px-4 py-2 text-sm ring-1 ring-white/25 hover:bg-white/10">
            進入示範後台
          </Link>
        </div>

        <div className="mx-auto grid max-w-6xl items-center gap-10 px-5 pt-8 pb-16 md:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="text-sm tracking-[0.2em] text-amber-300">給計程車行老闆的派遣 SaaS</p>
            <h1 className="mt-3 text-4xl leading-tight font-bold md:text-5xl">
              電話派車、手寫對帳，
              <br />
              交給系統自動完成
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-zinc-300">
              乘客用手機或 LINE 叫車，司機即時搶單，老闆在總控台看營收，月底對帳單一鍵匯出。首波示範車行：花蓮{demo.name}。
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href={withFleet("/admin", demo.code)} className="btn h-12 bg-amber-400 px-5 text-base text-zinc-950">
                看{demo.name}示範 <ArrowRight className="size-5" />
              </Link>
              <a href="#plans" className="btn h-12 px-5 text-base text-white ring-1 ring-white/25 hover:bg-white/10">
                查看方案價格
              </a>
            </div>
          </div>
          <LineMock bookUrl={lineBookUrl} fleetName={demo.name} />
        </div>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="text-2xl font-bold">一套系統，串起乘客、司機與車行</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <div key={title} className="rounded-2xl bg-white p-5 shadow-sm">
                <Icon className="size-6 text-amber-500" />
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm leading-6 text-zinc-600">{body}</p>
              </div>
            ))}
          </div>
        </section>

        <section id="plans" className="bg-white py-16">
          <div className="mx-auto max-w-6xl px-5">
            <h2 className="text-2xl font-bold">方案價格</h2>
            <p className="mt-2 text-zinc-600">依車隊規模選擇，隨時升級。以下為示範定價。</p>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {PLANS.map((plan) => (
                <div
                  key={plan.id}
                  className={`flex flex-col rounded-3xl p-6 ${
                    plan.highlight ? "bg-[#1c1915] text-white shadow-xl" : "bg-[#f4f1ea] text-zinc-900"
                  }`}
                >
                  {plan.highlight ? (
                    <span className="mb-3 w-fit rounded-full bg-amber-400 px-2.5 py-0.5 text-xs font-semibold text-zinc-950">
                      {demo.name}使用中
                    </span>
                  ) : null}
                  <h3 className="text-lg font-semibold">{plan.name}</h3>
                  <p className="mt-3">
                    <span className="text-3xl font-bold">{plan.price}</span>
                    <span className={plan.highlight ? "text-zinc-400" : "text-zinc-500"}>{plan.unit}</span>
                  </p>
                  <p className={`mt-1 text-sm ${plan.highlight ? "text-zinc-400" : "text-zinc-500"}`}>{plan.vehicles}</p>
                  <ul className="mt-5 flex-1 space-y-2 text-sm">
                    {plan.features.map((feature) => (
                      <li key={feature} className="flex gap-2">
                        <Check className={`size-4 shrink-0 ${plan.highlight ? "text-amber-300" : "text-emerald-600"}`} />
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <Link
                    href={withFleet("/tenants", demo.code)}
                    className={`btn mt-6 h-11 ${plan.highlight ? "bg-amber-400 text-zinc-950" : "bg-zinc-900 text-white"}`}
                  >
                    {plan.id === "enterprise" ? "聯絡業務" : "看示範車行設定"}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-5 py-16">
          <h2 className="text-2xl font-bold">導入只要三步</h2>
          <ol className="mt-6 grid gap-4 md:grid-cols-3">
            {[
              ["建立車行代碼", "設定費率、地標、司機名冊與拆帳方式，取得專屬網址 ?fleet=你的代碼。"],
              ["接上 LINE 官方帳號", "把叫車網址放進圖文選單，乘客點一下就能叫車。"],
              ["司機手機打開派遣面板", "新訂單即時跳出，接單、載客、結算都在同一頁完成。"],
            ].map(([title, body], index) => (
              <li key={title} className="rounded-2xl bg-white p-5 shadow-sm">
                <span className="grid size-8 place-items-center rounded-full bg-amber-400 font-bold text-zinc-950">{index + 1}</span>
                <h3 className="mt-3 font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm leading-6 text-zinc-600">{body}</p>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t border-zinc-200 py-8 text-center text-sm text-zinc-500">
        車行派遣雲 · 示範站台 ·{" "}
        <Link href={withFleet("/book", demo.code)} className="underline">
          {demo.name}叫車頁
        </Link>
      </footer>
    </div>
  );
}

function LineMock({ bookUrl, fleetName }: { bookUrl: string; fleetName: string }) {
  return (
    <div className="mx-auto w-full max-w-[320px] overflow-hidden rounded-[2.5rem] border-[10px] border-zinc-800 bg-[#8cabd9] shadow-2xl">
      <div className="flex items-center gap-2 bg-[#2b3a55] px-3 py-3 text-sm text-white">
        <ChevronLeft className="size-5" />
        <span className="flex-1 font-semibold">{fleetName}</span>
        <Menu className="size-5" />
      </div>
      <div className="space-y-3 px-3 py-4 text-sm">
        <Bubble>您好，歡迎使用{fleetName} LINE 叫車。</Bubble>
        <Bubble>點下方「立即叫車」，填好上下車地點，司機會馬上接單。</Bubble>
        <div className="ml-auto w-fit max-w-[75%] rounded-2xl rounded-tr-sm bg-[#06c755] px-3 py-2 text-white">我要叫車</div>
        <div className="max-w-[85%] overflow-hidden rounded-2xl bg-white text-zinc-900 shadow">
          <div className="bg-amber-400 px-3 py-2 font-semibold text-zinc-950">快速叫車</div>
          <p className="px-3 pt-2 text-xs text-zinc-500">花蓮市區約 5 分鐘到車</p>
          <Link href={bookUrl} className="m-3 flex items-center justify-center gap-1 rounded-lg bg-[#06c755] py-2 font-semibold text-white">
            <MessageCircle className="size-4" /> 立即叫車
          </Link>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-px bg-zinc-300 text-center text-xs font-semibold">
        <Link href={bookUrl} className="flex items-center justify-center gap-1 bg-white py-4 text-zinc-800 hover:bg-zinc-50">
          <CarTaxiFront className="size-4" /> 立即叫車
        </Link>
        <Link href={bookUrl} className="flex items-center justify-center gap-1 bg-white py-4 text-zinc-800 hover:bg-zinc-50">
          <MapPin className="size-4" /> 查詢我的訂單
        </Link>
      </div>
    </div>
  );
}

function Bubble({ children }: { children: ReactNode }) {
  return <div className="w-fit max-w-[80%] rounded-2xl rounded-tl-sm bg-white px-3 py-2 text-zinc-900 shadow-sm">{children}</div>;
}

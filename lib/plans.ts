import type { PlanId } from "@/lib/fleets";

export interface Plan {
  id: PlanId;
  name: string;
  price: string;
  unit: string;
  vehicles: string;
  highlight?: boolean;
  features: string[];
}

export const PLANS: Plan[] = [
  {
    id: "starter",
    name: "入門版",
    price: "NT$ 1,990",
    unit: "／月",
    vehicles: "10 台車以內",
    features: ["乘客線上叫車頁", "司機即時派遣面板", "今日營運總控台", "專屬車行代碼與網址"],
  },
  {
    id: "pro",
    name: "專業版",
    price: "NT$ 4,990",
    unit: "／月",
    vehicles: "50 台車以內",
    highlight: true,
    features: ["包含入門版全部功能", "專職月費／兼職抽成自動對帳", "敬老愛心卡補貼拆帳", "CSV 對帳單一鍵匯出", "LINE 快速叫車入口"],
  },
  {
    id: "enterprise",
    name: "企業版",
    price: "專案報價",
    unit: "",
    vehicles: "不限車輛、多據點",
    features: ["包含專業版全部功能", "多車行集團總覽", "自有網域與品牌", "專人導入與教育訓練"],
  },
];

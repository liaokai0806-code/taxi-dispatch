'use client';

// 引入 React 狀態與副作用 Hook，以及 Supabase 連線工具
import { useEffect, useState, FormEvent } from 'react';
import { createClient } from '@supabase/supabase-js';

// 建立 Supabase 連線實例（從環境變數讀取專案網址與匿名金鑰）
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
);

// 定義單筆訂單的欄位型別
type Order = {
  id: number | string;
  customer_name: string | null;
  phone: string | null;
  pickup: string | null;
  dropoff: string | null;
  status: string | null;
  driver_info?: string | null;
  fare?: number | null;
  source_channel?: string | null;
  created_at?: string | null;
};

// 訂單可切換的狀態選項
const STATUS_OPTIONS = ['pending', 'assigned', 'picked_up', 'dropped_off', 'cancelled'];

// 訂單列表上方的狀態篩選頁籤
const FILTER_TABS = [
  { key: 'all', label: '全部' },
  { key: 'pending', label: '待派車 (pending)' },
  { key: 'assigned', label: '已派單 (assigned)' },
  { key: 'picked_up', label: '已上車 (picked_up)' },
  { key: 'dropped_off', label: '已下車 (dropped_off)' },
  { key: 'cancelled', label: '已取消 (cancelled)' },
];

export default function HomePage() {
  // === 1. 畫面狀態區 ===
  const [orders, setOrders] = useState<Order[]>([]); // 存放所有訂單資料
  const [loading, setLoading] = useState(true); // 是否正在讀取資料
  const [errorMsg, setErrorMsg] = useState<string | null>(null); // 錯誤提示訊息
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null); // 操作成功提示訊息

  // 「新增叫車訂單」表單欄位狀態
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [pickup, setPickup] = useState('');
  const [dropoff, setDropoff] = useState('');
  const [fare, setFare] = useState('0');
  const [sourceChannel, setSourceChannel] = useState('一般叫車');
  const [submitting, setSubmitting] = useState(false);

  // 狀態篩選與關鍵字搜尋狀態
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchText, setSearchText] = useState('');

  // 每列「指派司機/車號」與「車資」的暫存輸入狀態
  const [driverDrafts, setDriverDrafts] = useState<Record<string, string>>({});
  const [fareDrafts, setFareDrafts] = useState<Record<string, string>>({});

  // === 2. 讀取與即時同步區 ===
  // 從 Supabase 的 orders 表抓最新訂單（silent = true 代表背景同步，不顯示「載入中」）
  async function fetchOrders(silent = false) {
    if (!silent) setLoading(true);
    setErrorMsg(null);

    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .order('id', { ascending: false });

    if (error) {
      setErrorMsg(error.message);
    } else {
      const list = data ?? [];
      setOrders(list);

      // 同步每筆訂單的司機草稿與車資草稿
      const nextDriverDrafts: Record<string, string> = {};
      const nextFareDrafts: Record<string, string> = {};
      list.forEach((item) => {
        const key = String(item.id);
        nextDriverDrafts[key] = item.driver_info ?? '';
        nextFareDrafts[key] = String(Number(item.fare) || 0);
      });
      setDriverDrafts(nextDriverDrafts);
      setFareDrafts(nextFareDrafts);
    }

    if (!silent) setLoading(false);
  }

  // 進入頁面時載入訂單，並訂閱 Supabase Realtime 即時更新
  useEffect(() => {
    fetchOrders();

    const channel = supabase
      .channel('orders-realtime-feed')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        () => {
          fetchOrders(true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  // === 3. 訂單操作功能區 ===
  // 新增一筆叫車訂單到 orders 表
  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!customerName.trim() || !phone.trim() || !pickup.trim() || !dropoff.trim()) {
      setErrorMsg('請填寫完整的乘客姓名、電話、上車與下車地點');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);

    const { error } = await supabase.from('orders').insert([
      {
        customer_name: customerName.trim(),
        phone: phone.trim(),
        pickup: pickup.trim(),
        dropoff: dropoff.trim(),
        status: 'pending',
        driver_info: '',
        fare: Number(fare) || 0,
        source_channel: sourceChannel.trim() || '一般叫車',
      },
    ]);

    setSubmitting(false);

    if (error) {
      setErrorMsg(error.message);
      return;
    }

    // 清空表單並刷新列表
    setCustomerName('');
    setPhone('');
    setPickup('');
    setDropoff('');
    setFare('0');
    setSourceChannel('一般叫車');
    await fetchOrders(true);
  }

  // 更新單筆訂單狀態
  async function handleStatusChange(id: number | string, newStatus: string) {
    setErrorMsg(null);
    const { error } = await supabase
      .from('orders')
      .update({ status: newStatus })
      .eq('id', id);

    if (error) {
      setErrorMsg(error.message);
      return;
    }

    setOrders((prev) =>
      prev.map((item) => (item.id === id ? { ...item, status: newStatus } : item))
    );
  }

  // 儲存單筆訂單的「指派司機/車號」
  async function handleSaveDriver(id: number | string) {
    setErrorMsg(null);
    const val = (driverDrafts[String(id)] ?? '').trim();
    const { error } = await supabase
      .from('orders')
      .update({ driver_info: val })
      .eq('id', id);

    if (error) {
      setErrorMsg(error.message);
      return;
    }

    setOrders((prev) =>
      prev.map((item) => (item.id === id ? { ...item, driver_info: val } : item))
    );
  }

  // 儲存單筆訂單的「車資」
  async function handleSaveFare(id: number | string) {
    setErrorMsg(null);
    const numFare = Number(fareDrafts[String(id)]) || 0;
    const { error } = await supabase
      .from('orders')
      .update({ fare: numFare })
      .eq('id', id);

    if (error) {
      setErrorMsg(error.message);
      return;
    }

    setFareDrafts((prev) => ({ ...prev, [String(id)]: String(numFare) }));
    setOrders((prev) =>
      prev.map((item) => (item.id === id ? { ...item, fare: numFare } : item))
    );
  }

  // 刪除單筆訂單
  async function handleDelete(id: number | string) {
    setErrorMsg(null);
    const { error } = await supabase.from('orders').delete().eq('id', id);

    if (error) {
      setErrorMsg(error.message);
      return;
    }

    setOrders((prev) => prev.filter((item) => item.id !== id));
  }

  // 一鍵清理所有「已下車」與「已取消」訂單
  async function handleClearFinished() {
    setErrorMsg(null);
    setNoticeMsg(null);
    const { error } = await supabase
      .from('orders')
      .delete()
      .in('status', ['dropped_off', 'cancelled']);

    if (error) {
      setErrorMsg(error.message);
      return;
    }

    await fetchOrders(true);
    setNoticeMsg('已清理所有「已下車」與「已取消」訂單');
  }

  // 複製單筆訂單文字（方便貼到 LINE 群組派單）
  async function handleCopyOrder(order: Order) {
    const text = [
      `【叫車單 #${order.id}】(${order.source_channel ?? '一般叫車'})`,
      `乘客：${order.customer_name ?? '-'} / ${order.phone ?? '-'}`,
      `上車：${order.pickup ?? '-'}`,
      `下車：${order.dropoff ?? '-'}`,
      `車資：$${Number(order.fare) || 0}｜狀態：${order.status ?? 'pending'}`,
      `司機：${order.driver_info || '待指派'}`,
    ].join('\n');

    try {
      await navigator.clipboard.writeText(text);
      setNoticeMsg(`已複製訂單 #${order.id} 派單文字`);
    } catch {
      setErrorMsg('無法自動複製，請手動選取複製');
    }
  }

  // === 4. 統計、篩選與匯出區 ===
  // 計算「已下車」訂單的車資總合
  const droppedOffTotalFare = orders
    .filter((o) => o.status === 'dropped_off')
    .reduce((sum, o) => sum + (Number(o.fare) || 0), 0);

  // 依狀態頁籤與搜尋關鍵字過濾訂單
  const filteredOrders = orders.filter((o) => {
    const matchStatus = statusFilter === 'all' || (o.status ?? 'pending') === statusFilter;
    const q = searchText.trim().toLowerCase();
    if (!q) return matchStatus;

    const hay = [
      String(o.id),
      o.customer_name ?? '',
      o.phone ?? '',
      o.pickup ?? '',
      o.dropoff ?? '',
      o.driver_info ?? '',
      o.source_channel ?? '',
    ]
      .join(' ')
      .toLowerCase();

    return matchStatus && hay.includes(q);
  });

  // 將目前篩選出的訂單匯出成 CSV 檔案
  function handleExportCsv() {
    const headers = ['編號', '狀態', '來源', '乘客', '電話', '上車地點', '下車地點', '車資', '指派司機/車號'];
    const rows = filteredOrders.map((o) => [
      o.id,
      o.status ?? 'pending',
      o.source_channel ?? '一般叫車',
      o.customer_name ?? '',
      o.phone ?? '',
      o.pickup ?? '',
      o.dropoff ?? '',
      Number(o.fare) || 0,
      o.driver_info ?? '',
    ]);

    const csvContent =
      '\uFEFF' +
      [headers, ...rows]
        .map((row) =>
          row
            .map((cell) => `"${String(cell).replace(/"/g, '""')}"`)
            .join(',')
        )
        .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `dispatch-orders-${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  // === 5. 畫面渲染區 ===
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 p-6 max-w-6xl mx-auto space-y-8">
      {/* 頁首標題與功能按鈕列 */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
        <div>
          <p className="text-xs tracking-widest text-amber-400 font-semibold">TAXI DISPATCH</p>
          <h1 className="text-2xl font-bold">計程車派遣</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="/driver"
            className="px-4 py-2 rounded bg-slate-800 border border-slate-700 text-amber-300 font-semibold text-sm hover:bg-slate-700"
          >
            司機接單頁 (/driver)
          </a>
          <a
            href="/report"
            className="px-4 py-2 rounded bg-slate-800 border border-slate-700 text-sky-300 font-semibold text-sm hover:bg-slate-700"
          >
            對帳報表 (/report)
          </a>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-4 py-2 rounded bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 font-semibold text-sm hover:bg-emerald-500/30"
          >
            匯出 CSV
          </button>
          <button
            type="button"
            onClick={handleClearFinished}
            className="px-4 py-2 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 font-semibold text-sm hover:bg-rose-500/30"
          >
            清理已結案
          </button>
          <button
            type="button"
            onClick={() => fetchOrders()}
            className="px-4 py-2 rounded bg-amber-400 text-slate-950 font-semibold text-sm hover:bg-amber-300"
          >
            重新整理
          </button>
        </div>
      </header>

      {/* 上方 4 張統計卡片 */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-3">
          <p className="text-xs text-slate-400">目前總單數</p>
          <p className="text-xl font-bold text-white">{orders.length}</p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-3">
          <p className="text-xs text-slate-400">待派車 (pending)</p>
          <p className="text-xl font-bold text-amber-300">
            {orders.filter((o) => o.status === 'pending').length}
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-3">
          <p className="text-xs text-slate-400">已下車 (dropped_off)</p>
          <p className="text-xl font-bold text-emerald-300">
            {orders.filter((o) => o.status === 'dropped_off').length}
          </p>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-lg p-3">
          <p className="text-xs text-slate-400">已完成車資合計</p>
          <p className="text-xl font-bold text-sky-300">${droppedOffTotalFare}</p>
        </div>
      </div>

      {/* 新增叫車訂單表單 */}
      <section className="bg-slate-900 border border-slate-800 rounded-lg p-5 space-y-4">
        <h2 className="text-lg font-semibold">新增叫車訂單</h2>
        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm text-slate-300 mb-1">乘客姓名</label>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="例如：王小明"
              className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="block text-sm text-slate-300 mb-1">電話</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="例如：0912345678"
              className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="block text-sm text-slate-300 mb-1">上車地點</label>
            <input
              type="text"
              value={pickup}
              onChange={(e) => setPickup(e.target.value)}
              placeholder="例如：花蓮火車站"
              className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="block text-sm text-slate-300 mb-1">下車地點</label>
            <input
              type="text"
              value={dropoff}
              onChange={(e) => setDropoff(e.target.value)}
              placeholder="例如：東大門夜市"
              className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="block text-sm text-slate-300 mb-1">來源／特約店家</label>
            <input
              type="text"
              value={sourceChannel}
              onChange={(e) => setSourceChannel(e.target.value)}
              placeholder="例如：一般叫車、車站、特約店家"
              className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-white"
            />
          </div>
          <div>
            <label className="block text-sm text-slate-300 mb-1">車資（元）</label>
            <input
              type="number"
              value={fare}
              onChange={(e) => setFare(e.target.value)}
              placeholder="例如：180"
              className="w-full rounded bg-slate-800 border border-slate-700 px-3 py-2 text-white"
            />
          </div>
          <div className="sm:col-span-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded bg-emerald-500 text-slate-950 font-semibold hover:bg-emerald-400 disabled:opacity-50"
            >
              {submitting ? '送出中...' : '建立訂單'}
            </button>
          </div>
        </form>
      </section>

      {/* 通知與錯誤訊息區 */}
      {noticeMsg && (
        <div className="rounded border border-emerald-500/40 bg-emerald-950/40 text-emerald-200 p-3 text-sm">
          {noticeMsg}
        </div>
      )}

      {errorMsg && (
        <div className="rounded border border-red-500/50 bg-red-950/50 text-red-200 p-4 text-sm">
          {errorMsg}
        </div>
      )}

      {/* 訂單篩選、搜尋與表格區 */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">
            訂單列表（顯示 {filteredOrders.length} / {orders.length} 筆）
          </h2>
          <input
            type="text"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="搜尋乘客、電話、地點、來源、車號..."
            className="w-full sm:w-72 rounded bg-slate-900 border border-slate-700 px-3 py-1.5 text-sm text-white"
          />
        </div>

        {/* 狀態篩選按鈕 */}
        <div className="flex flex-wrap gap-2">
          {FILTER_TABS.map((tab) => {
            const active = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1.5 rounded text-xs font-semibold border ${
                  active
                    ? 'bg-amber-400 text-slate-950 border-amber-400'
                    : 'bg-slate-900 text-slate-300 border-slate-800 hover:bg-slate-800'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* 訂單表格 */}
        {loading ? (
          <p className="text-slate-400 text-sm">載入中...</p>
        ) : filteredOrders.length === 0 ? (
          <p className="text-slate-400 text-sm">沒有符合條件的訂單</p>
        ) : (
          <div className="overflow-x-auto border border-slate-800 rounded-lg">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-900 text-slate-300">
                <tr>
                  <th className="p-3">編號</th>
                  <th className="p-3">狀態</th>
                  <th className="p-3">來源</th>
                  <th className="p-3">乘客</th>
                  <th className="p-3">電話</th>
                  <th className="p-3">上車地點</th>
                  <th className="p-3">下車地點</th>
                  <th className="p-3">車資</th>
                  <th className="p-3">指派司機/車號</th>
                  <th className="p-3">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {filteredOrders.map((order) => {
                  const key = String(order.id);
                  return (
                    <tr key={order.id} className="hover:bg-slate-900/60">
                      <td className="p-3">{order.id}</td>
                      <td className="p-3">
                        <select
                          value={order.status ?? 'pending'}
                          onChange={(e) => handleStatusChange(order.id, e.target.value)}
                          className="rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs text-amber-300"
                        >
                          {STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-3">{order.source_channel ?? '一般叫車'}</td>
                      <td className="p-3">{order.customer_name ?? '-'}</td>
                      <td className="p-3">{order.phone ?? '-'}</td>
                      <td className="p-3">{order.pickup ?? '-'}</td>
                      <td className="p-3">{order.dropoff ?? '-'}</td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            value={fareDrafts[key] ?? '0'}
                            onChange={(e) =>
                              setFareDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                            className="w-20 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveFare(order.id)}
                            className="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30 text-xs"
                          >
                            存檔
                          </button>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={driverDrafts[key] ?? ''}
                            onChange={(e) =>
                              setDriverDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                            }
                            placeholder="車號或司機"
                            className="w-28 rounded bg-slate-800 border border-slate-700 px-2 py-1 text-xs text-white"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveDriver(order.id)}
                            className="px-2 py-1 rounded bg-sky-500/20 text-sky-300 hover:bg-sky-500/30 text-xs"
                          >
                            存檔
                          </button>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyOrder(order)}
                            className="px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 text-xs"
                          >
                            複製
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(order.id)}
                            className="px-2.5 py-1 rounded bg-red-500/20 text-red-300 hover:bg-red-500/30 text-xs"
                          >
                            刪除
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
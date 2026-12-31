import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DashboardView } from './components/DashboardView';
import { DebtsView } from './components/DebtsView';
import { Header } from './components/Header';
import { PortfolioView } from './components/PortfolioView';
import { Sidebar } from './components/Sidebar';
import { TransactionModal } from './components/TransactionModal';
import { TransactionsView } from './components/TransactionsView';
import { syncMarketPrices } from './services/marketPrices';
import {
  deleteFromCloud,
  fetchFromCloud,
  syncPullFromCloud,
  syncPushToCloud,
} from './services/cloudSync';
import {
  DebtItem,
  FinanceData,
  GoldHolding,
  NavTab,
  StockHolding,
  ThemeMode,
  Transaction,
} from './types/finance';
import {
  buildBalanceHistory,
  calculateFinanceSummary,
} from './utils/financeMath';
import {
  loadThemeMode,
  resetFinanceData,
  saveThemeMode,
} from './utils/storage';

const EMPTY_FINANCE_DATA: FinanceData = {
  openingCash: 0,
  stocks: [],
  gold: [],
  transactions: [],
  debts: [],
  marketLastSync: '',
  marketSource: 'simulated',
};

const REQUIRED_CLOUD_COLLECTIONS = [
  'transactions',
  'stocks',
  'gold',
  'debts',
  'settings',
] as const;

export default function App() {
  const [data, setData] = useState<FinanceData>(EMPTY_FINANCE_DATA);
  const [isCloudReady, setIsCloudReady] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const loadedCollectionsRef = useRef<Set<string>>(new Set());
  const [theme, setTheme] = useState<ThemeMode>(() => loadThemeMode());
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isSyncingMarket, setIsSyncingMarket] = useState(false);
  const [isStockPriceReady, setIsStockPriceReady] = useState(false);
  const latestDataRef = useRef<FinanceData>(data);

  // Shared transaction modal (reachable from Header CTA and Transactions view)
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);

  useEffect(() => {
    latestDataRef.current = data;
  }, [data]);
  useEffect(() => {
    const markLoaded = (name: (typeof REQUIRED_CLOUD_COLLECTIONS)[number]) => {
      loadedCollectionsRef.current.add(name);
      if (loadedCollectionsRef.current.size === REQUIRED_CLOUD_COLLECTIONS.length) {
        setCloudError(null);
        setIsCloudReady(true);
      }
    };

    const handleSnapshotError = (error: Error) => {
      console.error('Lỗi tải dữ liệu live từ Firestore:', error);
      setCloudError('Không thể đồng bộ dữ liệu trực tiếp từ máy chủ. Vui lòng kiểm tra kết nối mạng.');
    };

    const unsubTransactions = syncPullFromCloud<Transaction>(
      'transactions',
      (cloudTransactions) => {
        setData((prev) => ({
          ...prev,
          transactions: cloudTransactions,
        }));
        markLoaded('transactions');
      },
      handleSnapshotError
    );
    const unsubStocks = syncPullFromCloud<StockHolding>(
      'stocks',
      (cloudStocks) => {
        setData((prev) => ({
          ...prev,
          stocks: cloudStocks,
        }));
        markLoaded('stocks');
      },
      handleSnapshotError
    );
    const unsubGold = syncPullFromCloud<GoldHolding>(
      'gold',
      (cloudGold) => {
        setData((prev) => ({
          ...prev,
          gold: cloudGold,
        }));
        markLoaded('gold');
      },
      handleSnapshotError
    );
    const unsubDebts = syncPullFromCloud<DebtItem>(
      'debts',
      (cloudDebts) => {
        setData((prev) => ({
          ...prev,
          debts: cloudDebts,
        }));
        markLoaded('debts');
      },
      handleSnapshotError
    );
    const unsubSettings = syncPullFromCloud<{ id: string; openingCash?: number }>(
      'settings',
      (docs) => {
        const cashDoc = docs.find((d) => d.id === 'cash');
        if (typeof cashDoc?.openingCash === 'number') {
          setData((prev) => ({
            ...prev,
            openingCash: cashDoc.openingCash!,
          }));
        }
        markLoaded('settings');
      },
      handleSnapshotError
    );

    return () => {
      unsubTransactions();
      unsubStocks();
      unsubGold();
      unsubDebts();
      unsubSettings();
    };
  }, []);

  // Re-fetch all collections from Firebase if needed (e.g. after a failed write)
  const refreshFromCloud = useCallback(async () => {
    try {
      setCloudError(null);
      const [transactions, stocks, gold, debts, settings] = await Promise.all([
        fetchFromCloud<Transaction>('transactions'),
        fetchFromCloud<StockHolding>('stocks'),
        fetchFromCloud<GoldHolding>('gold'),
        fetchFromCloud<DebtItem>('debts'),
        fetchFromCloud<{ id: string; openingCash?: number }>('settings'),
      ]);
      const cashDoc = settings.find((d) => d.id === 'cash');
      setData((prev) => ({
        ...prev,
        transactions,
        stocks,
        gold,
        debts,
        ...(typeof cashDoc?.openingCash === 'number'
          ? { openingCash: cashDoc.openingCash }
          : {}),
      }));
      REQUIRED_CLOUD_COLLECTIONS.forEach((c) => loadedCollectionsRef.current.add(c));
      setIsCloudReady(true);
    } catch (error) {
      console.error('Không thể tải lại dữ liệu từ Firebase:', error);
      setCloudError('Không thể đồng bộ dữ liệu trực tiếp từ máy chủ. Vui lòng kiểm tra kết nối mạng.');
    }
  }, []);
  // Sync theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemeMode(theme);
  }, [theme]);

  const summary = useMemo(() => calculateFinanceSummary(data), [data]);
  const history = useMemo(() => buildBalanceHistory(data), [data]);

  const handleSyncMarket = useCallback(async () => {
    setIsSyncingMarket(true);
    try {
      const snapshot = latestDataRef.current;
      const result = await syncMarketPrices(snapshot.stocks, snapshot.gold);
      const stockMap = new Map(result.stocks.map((s) => [s.id, s]));
      const goldMap = new Map(result.gold.map((g) => [g.id, g]));

      setData((prev) => ({
        ...prev,
        stocks: prev.stocks.map((s) => stockMap.get(s.id) ?? s),
        gold: prev.gold.map((g) => goldMap.get(g.id) ?? g),
        marketLastSync: result.syncedAt,
        marketSource: result.source,
      }));
    } finally {
      setIsSyncingMarket(false);
      setIsStockPriceReady(true);
    }
  }, []);

  // Automatically fetch real-time stock & gold prices once live cloud data arrives and every 60 seconds
  useEffect(() => {
    if (!isCloudReady) return;
    void handleSyncMarket();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void handleSyncMarket();
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [isCloudReady, handleSyncMarket]);

  const handleAdjustCash = async (targetCurrentCash: number) => {
    const txNet = latestDataRef.current.transactions.reduce(
      (sum, tx) => (tx.type === 'income' ? sum + tx.amount : sum - tx.amount),
      0
    );
    const nextOpeningCash = targetCurrentCash - txNet;
    setData((prev) => ({
      ...prev,
      openingCash: nextOpeningCash,
    }));
    try {
      await syncPushToCloud('settings', {
        id: 'cash',
        openingCash: nextOpeningCash,
      });
    } catch {
      await refreshFromCloud();
    }
  };

  const handleSaveStock = async (stock: StockHolding) => {
    setData((prev) => {
      const exists = prev.stocks.some((s) => s.id === stock.id);
      return {
        ...prev,
        stocks: exists
          ? prev.stocks.map((s) => (s.id === stock.id ? stock : s))
          : [stock, ...prev.stocks],
      };
    });
    try {
      await syncPushToCloud('stocks', stock);
    } catch {
      await refreshFromCloud();
    }
  };

  const handleDeleteStock = async (id: string) => {
    setData((prev) => ({
      ...prev,
      stocks: prev.stocks.filter((s) => s.id !== id),
    }));
    try {
      await deleteFromCloud('stocks', id);
    } catch {
      await refreshFromCloud();
    }
  };

  const handleSaveGold = async (item: GoldHolding) => {
    setData((prev) => {
      const exists = prev.gold.some((g) => g.id === item.id);
      return {
        ...prev,
        gold: exists
          ? prev.gold.map((g) => (g.id === item.id ? item : g))
          : [item, ...prev.gold],
      };
    });
    try {
      await syncPushToCloud('gold', item);
    } catch {
      await refreshFromCloud();
    }
  };

  const handleDeleteGold = async (id: string) => {
    setData((prev) => ({
      ...prev,
      gold: prev.gold.filter((g) => g.id !== id),
    }));
    try {
      await deleteFromCloud('gold', id);
    } catch {
      await refreshFromCloud();
    }
  };

  const handleSaveTransaction = async (tx: Transaction) => {
    setData((prev) => {
      const exists = prev.transactions.some((t) => t.id === tx.id);
      return {
        ...prev,
        transactions: exists
          ? prev.transactions.map((t) => (t.id === tx.id ? tx : t))
          : [tx, ...prev.transactions],
      };
    });
    try {
      await syncPushToCloud('transactions', tx);
    } catch {
      await refreshFromCloud();
    }
  };

  const handleDeleteTransaction = async (id: string) => {
    setData((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => t.id !== id),
    }));
    try {
      await deleteFromCloud('transactions', id);
    } catch {
      await refreshFromCloud();
    }
  };

  const handleSaveDebt = async (debt: DebtItem) => {
    setData((prev) => {
      const exists = prev.debts.some((d) => d.id === debt.id);
      return {
        ...prev,
        debts: exists
          ? prev.debts.map((d) => (d.id === debt.id ? debt : d))
          : [debt, ...prev.debts],
      };
    });
    try {
      await syncPushToCloud('debts', debt);
    } catch {
      await refreshFromCloud();
    }
  };

  const handleDeleteDebt = async (id: string) => {
    setData((prev) => ({
      ...prev,
      debts: prev.debts.filter((d) => d.id !== id),
    }));
    try {
      await deleteFromCloud('debts', id);
    } catch {
      await refreshFromCloud();
    }
  };

  const handleToggleDebtStatus = async (id: string) => {
    const target = latestDataRef.current.debts.find((d) => d.id === id);
    if (!target) return;
    const updated: DebtItem = {
      ...target,
      status: target.status === 'paid' ? 'unpaid' : 'paid',
    };
    setData((prev) => ({
      ...prev,
      debts: prev.debts.map((d) => (d.id === id ? updated : d)),
    }));
    try {
      await syncPushToCloud('debts', updated);
    } catch {
      await refreshFromCloud();
    }
  };

  const handleResetDemo = () => {
    const fresh = resetFinanceData();
    latestDataRef.current = fresh;
    setData(fresh);
    void handleSyncMarket();
  };

  const openQuickAddTransaction = () => {
    setEditingTx(null);
    setTxModalOpen(true);
  };

  const openEditTransaction = (tx: Transaction) => {
    setEditingTx(tx);
    setTxModalOpen(true);
  };

  const isAwaitingLiveStockPrices = isCloudReady && data.stocks.length > 0 && !isStockPriceReady;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        netWorth={summary.netWorth}
        isLoading={!isCloudReady || isAwaitingLiveStockPrices}
        alertDebtCount={summary.overdueDebtCount + summary.upcomingDebtCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onResetDemo={handleResetDemo}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <Header
          activeTab={activeTab}
          theme={theme}
          onToggleTheme={() =>
            setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))
          }
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onQuickAddTransaction={openQuickAddTransaction}
        />

        <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {!isCloudReady ? (
            <div className="space-y-6" aria-busy="true" aria-label="Đang tải dữ liệu tài chính trực tiếp">
              {cloudError ? (
                <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <p className="text-sm text-rose-700 dark:text-rose-300">{cloudError}</p>
                  <button
                    type="button"
                    onClick={() => void refreshFromCloud()}
                    className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold shrink-0"
                  >
                    Thử lại
                  </button>
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden animate-pulse">
                    <div className="p-6 border-b border-slate-200 dark:border-slate-800 space-y-3">
                      <div className="h-3.5 w-40 rounded bg-slate-200 dark:bg-slate-800" />
                      <div className="h-9 w-64 rounded bg-slate-200 dark:bg-slate-800" />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
                      {[0, 1, 2, 3].map((i) => (
                        <div key={i} className="p-5 space-y-2.5">
                          <div className="h-3 w-24 rounded bg-slate-200 dark:bg-slate-800" />
                          <div className="h-6 w-36 rounded bg-slate-200 dark:bg-slate-800" />
                          <div className="h-3 w-28 rounded bg-slate-100 dark:bg-slate-800/70" />
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
                    <div className="lg:col-span-7 h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
                    <div className="lg:col-span-5 h-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
                  </div>
                </>
              )}
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  data={data}
                  summary={summary}
                  history={history}
                  theme={theme}
                  isSyncingMarket={isSyncingMarket}
                  isStockPriceLoading={isAwaitingLiveStockPrices}
                  onSyncMarket={handleSyncMarket}
                  onAdjustCash={handleAdjustCash}
                  onToggleDebtStatus={handleToggleDebtStatus}
                  onNavigate={setActiveTab}
                />
              )}

              {activeTab === 'portfolio' && (
                <PortfolioView
                  stocks={data.stocks}
                  gold={data.gold}
                  summary={summary}
                  marketLastSync={data.marketLastSync}
                  marketSource={data.marketSource}
                  isSyncingMarket={isSyncingMarket}
                  isStockPriceLoading={isAwaitingLiveStockPrices}
                  onSyncMarket={handleSyncMarket}
                  onSaveStock={handleSaveStock}
                  onDeleteStock={handleDeleteStock}
                  onSaveGold={handleSaveGold}
                  onDeleteGold={handleDeleteGold}
                />
              )}

              {activeTab === 'transactions' && (
                <TransactionsView
                  transactions={data.transactions}
                  onAddTransaction={openQuickAddTransaction}
                  onEditTransaction={openEditTransaction}
                  onDeleteTransaction={handleDeleteTransaction}
                />
              )}

              {activeTab === 'debts' && (
                <DebtsView
                  debts={data.debts}
                  summary={summary}
                  onSaveDebt={handleSaveDebt}
                  onDeleteDebt={handleDeleteDebt}
                  onToggleStatus={handleToggleDebtStatus}
                />
              )}
            </>
          )}
        </main>
      </div>

      <TransactionModal
        open={txModalOpen}
        editingTransaction={editingTx}
        onClose={() => setTxModalOpen(false)}
        onSave={handleSaveTransaction}
      />
    </div>
  );
}

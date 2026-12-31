// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-green; icon-glyph: chart-line;
/**
* Wealthier iOS Medium Widget (Scriptable)
*
* Setup:
* 1. Set WIDGET_TOKEN below to match Render env `WIDGET_SECRET_TOKEN`.
* 2. Add a Medium Scriptable widget on your iPhone Home Screen and select this script.
*/


const CONFIG = {
  APP_URL: "https://wealthier-1-xwbt.onrender.com/",
  API_URL: "https://wealthier-1-xwbt.onrender.com/api/widget-summary",
  WIDGET_TOKEN: "d1e19af68355d22d8cb8a76bc827a079",
  CACHE_FILE: "wealthier-widget-cache.json",
  TIMEOUT_SECONDS: 30,
};

const COLORS = {
  bgTop: new Color("#0B1120"),
  bgBottom: new Color("#111A2E"),
  cardBg: new Color("#FFFFFF", 0.05),
  divider: new Color("#FFFFFF", 0.08),
  textPrimary: new Color("#F8FAFC"),
  textSecondary: new Color("#94A3B8"),
  textMuted: new Color("#64748B"),
  accent: new Color("#38BDF8"),
  positive: new Color("#00ffa2"),
  negative: new Color("#ff3131"),
  warning: new Color("#ff3633"),
  cash: new Color("#2df54b"),
  stocks: new Color("#6c7bff"),
  gold: new Color("#fbea00"),
};

function formatCompactVND(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return "0";
  const sign = num < 0 ? "-" : "";
  const abs = Math.abs(num);

  if (abs >= 1e9) {
    return `${sign}${(abs / 1e9).toFixed(2).replace(/\.?0+$/, "")}B`;
  }
  if (abs >= 1e6) {
    return `${sign}${(abs / 1e6).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (abs >= 1e3) {
    return `${sign}${Math.round(abs / 1e3)}K`;
  }
  return `${sign}${Math.round(abs)}`;
}

function formatSignedCompactVND(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || Math.round(num) === 0) return "0";
  const prefix = num > 0 ? "+" : "";
  return `${prefix}${formatCompactVND(num)}`;
}

function formatSignedPercent(pct) {
  const num = Number(pct);
  if (!Number.isFinite(num)) return "0.0%";
  const prefix = num > 0 ? "+" : "";
  return `${prefix}${num.toFixed(1)}%`;
}

function formatUpdatedTime(isoString) {
  if (!isoString) return "--:--";
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return "--:--";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  return `${hh}:${mm} · ${dd}/${mo}`;
}

function getCachePath() {
  const fm = FileManager.local();
  return fm.joinPath(fm.documentsDirectory(), CONFIG.CACHE_FILE);
}

function readCache() {
  try {
    const fm = FileManager.local();
    const path = getCachePath();
    if (!fm.fileExists(path)) return null;
    const raw = fm.readString(path);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function writeCache(data) {
  try {
    const fm = FileManager.local();
    fm.writeString(getCachePath(), JSON.stringify(data));
  } catch {
    // Ignore cache write errors so widget still renders
  }
}

async function fetchSummary() {
  try {
    const separator = CONFIG.API_URL.includes("?") ? "&" : "?";
    const url = `${CONFIG.API_URL}${separator}t=${Date.now()}`;
    const req = new Request(url);
    req.timeoutInterval = CONFIG.TIMEOUT_SECONDS;
    req.headers = {
      Authorization: `Bearer ${CONFIG.WIDGET_TOKEN}`,
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Pragma: "no-cache",
    };

    const raw = await req.loadString();
    const status = req.response ? req.response.statusCode : 0;

    let data;
    try {
      data = JSON.parse(raw);
    } catch {
      const snippet = raw.slice(0, 60).replace(/\s+/g, " ");
      throw new Error(`HTTP ${status} (Không phải JSON): ${snippet}`);
    }

    if (status < 200 || status >= 300 || typeof data?.netWorth !== "number") {
      throw new Error(`HTTP ${status}: ${data?.error || "Thiếu netWorth"}`);
    }

    writeCache(data);
    return { data, isCached: false, error: null };
  } catch (err) {
    const reason = err ? String(err.message || err) : "Offline";
    console.error(`[Wealthier Widget] Fetch failed: ${reason}`);
    const cached = readCache();
    return {
      data: cached,
      isCached: Boolean(cached),
      error: reason,
    };
  }
}

function addAllocationBar(parent, cash, stocks, gold) {
  const c = Math.max(0, Number(cash) || 0);
  const s = Math.max(0, Number(stocks) || 0);
  const g = Math.max(0, Number(gold) || 0);
  const total = c + s + g;

  const bar = parent.addStack();
  bar.layoutHorizontally();
  bar.spacing = 2;
  bar.size = new Size(0, 4);
  bar.cornerRadius = 2;

  if (total <= 0) {
    const empty = bar.addStack();
    empty.backgroundColor = COLORS.divider;
    empty.size = new Size(138, 4);
    empty.cornerRadius = 2;
    return;
  }

  const totalWidth = 138;
  const segments = [
    { val: c, color: COLORS.cash },
    { val: s, color: COLORS.stocks },
    { val: g, color: COLORS.gold },
  ].filter((seg) => seg.val > 0);

  for (const seg of segments) {
    const w = Math.max(4, Math.round((seg.val / total) * totalWidth));
    const piece = bar.addStack();
    piece.backgroundColor = seg.color;
    piece.size = new Size(w, 4);
    piece.cornerRadius = 2;
  }
}

function addAssetRow(parent, label, dotColor, valueText, subText, subColor, valueColor) {
  const row = parent.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  row.spacing = 5;

  const dot = row.addText("●");
  dot.font = Font.systemFont(7);
  dot.textColor = dotColor;

  const labelText = row.addText(label);
  labelText.font = Font.mediumSystemFont(11);
  labelText.textColor = COLORS.textSecondary;
  labelText.lineLimit = 1;

  row.addSpacer();

  if (subText) {
    const sub = row.addText(subText);
    sub.font = Font.mediumSystemFont(10);
    sub.textColor = subColor;
    sub.lineLimit = 1;
  }

  const val = row.addText(valueText);
  val.font = Font.semiboldSystemFont(12);
  val.textColor = valueColor || COLORS.textPrimary;
  val.lineLimit = 1;
}

function buildWidget(result) {
  const widget = new ListWidget();
  widget.url = CONFIG.APP_URL;
  widget.setPadding(14, 16, 14, 16);

  const gradient = new LinearGradient();
  gradient.colors = [COLORS.bgTop, COLORS.bgBottom];
  gradient.locations = [0, 1];
  widget.backgroundGradient = gradient;

  const { data, isCached } = result;

  // Header
  const header = widget.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();

  const brandDot = header.addText("◆ ");
  brandDot.font = Font.boldSystemFont(11);
  brandDot.textColor = COLORS.accent;

  const title = header.addText("Wealthier");
  title.font = Font.boldSystemFont(13);
  title.textColor = COLORS.textPrimary;

  header.addSpacer();

  const statusText = data
    ? `${isCached ? "Cache · " : ""}${formatUpdatedTime(data.updatedAt)}`
    : "Chưa có dữ liệu";
  const updated = header.addText(statusText);
  updated.font = Font.mediumSystemFont(10);
  updated.textColor = isCached ? COLORS.warning : COLORS.textMuted;
  updated.lineLimit = 1;

  if (!data) {
    widget.addSpacer();
    const errTitle = widget.addText("Không tải được dữ liệu");
    errTitle.font = Font.semiboldSystemFont(13);
    errTitle.textColor = COLORS.negative;

    const errSub = widget.addText(result.error || "Kiểm tra mạng hoặc WIDGET_TOKEN.");
    errSub.font = Font.systemFont(11);
    errSub.textColor = COLORS.textSecondary;
    errSub.lineLimit = 2;
    widget.addSpacer();
    return widget;
  }

  widget.addSpacer(10);

  // Main 2-column body
  const body = widget.addStack();
  body.layoutHorizontally();
  body.centerAlignContent();
  body.spacing = 12;

  // Left column: Net worth + Investment PnL + Allocation bar
  const left = body.addStack();
  left.layoutVertically();
  left.size = new Size(142, 0);

  const nwLabel = left.addText("Tài sản ròng");
  nwLabel.font = Font.mediumSystemFont(10);
  nwLabel.textColor = COLORS.textMuted;

  left.addSpacer(2);

  const nwValue = left.addText(formatCompactVND(data.netWorth));
  nwValue.font = Font.boldSystemFont(28);
  nwValue.textColor = data.netWorth >= 0 ? COLORS.textPrimary : COLORS.negative;
  nwValue.minimumScaleFactor = 0.65;
  nwValue.lineLimit = 1;

  left.addSpacer(3);

  const totalPnl = Number(data.totalInvestmentPnl) || 0;
  const totalPnlPct = Number(data.totalInvestmentPnlPercent) || 0;
  const pnlColor = totalPnl > 0 ? COLORS.positive : totalPnl < 0 ? COLORS.negative : COLORS.textMuted;

  const pnlText = left.addText(
    `Lãi/Lỗ ${formatSignedCompactVND(totalPnl)} (${formatSignedPercent(totalPnlPct)})`
  );
  pnlText.font = Font.mediumSystemFont(10);
  pnlText.textColor = pnlColor;
  pnlText.minimumScaleFactor = 0.8;
  pnlText.lineLimit = 1;

  left.addSpacer(8);
  addAllocationBar(left, data.totalCash, data.totalStockValue, data.totalGoldValue);

  // Vertical divider
  const vDiv = body.addStack();
  vDiv.backgroundColor = COLORS.divider;
  vDiv.size = new Size(1, 78);

  // Right column: 4 allocation rows
  const right = body.addStack();
  right.layoutVertically();
  right.spacing = 6;

  const stockPnl = Number(data.totalStockPnl) || 0;
  const stockPnlPct = Number(data.totalStockPnlPercent) || 0;
  const goldPnl = Number(data.totalGoldPnl) || 0;
  const goldPnlPct = Number(data.totalGoldPnlPercent) || 0;
  const liabilities = Number(data.totalLiabilities) || 0;

  addAssetRow(
    right,
    "Tiền mặt",
    COLORS.cash,
    formatCompactVND(data.totalCash),
    "",
    COLORS.textMuted
  );

  addAssetRow(
    right,
    "Cổ phiếu",
    COLORS.stocks,
    formatCompactVND(data.totalStockValue),
    formatSignedPercent(stockPnlPct),
    stockPnl > 0 ? COLORS.positive : stockPnl < 0 ? COLORS.negative : COLORS.textMuted
  );

  addAssetRow(
    right,
    "Vàng",
    COLORS.gold,
    formatCompactVND(data.totalGoldValue),
    formatSignedPercent(goldPnlPct),
    goldPnl > 0 ? COLORS.positive : goldPnl < 0 ? COLORS.negative : COLORS.textMuted
  );

  addAssetRow(
    right,
    "Nợ",
    COLORS.negative,
    liabilities > 0 ? `-${formatCompactVND(liabilities)}` : "0",
    "",
    COLORS.negative,
    liabilities > 0 ? COLORS.negative : COLORS.textSecondary
  );

  widget.addSpacer();

  if (isCached && result.error) {
    const errNote = widget.addText(`⚠ ${result.error}`);
    errNote.font = Font.mediumSystemFont(8);
    errNote.textColor = COLORS.warning;
    errNote.lineLimit = 1;
  }

  return widget;
}

const result = await fetchSummary();
const widget = buildWidget(result);

widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000); // 15 phút

if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();

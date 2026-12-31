import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      meta?: {
        regularMarketPrice?: number;
        chartPreviousClose?: number;
        previousClose?: number;
        longName?: string;
        shortName?: string;
      };
    }>;
  };
}

interface MihongGoldItem {
  buyingPrice?: number;
  sellingPrice?: number;
  code?: string;
  dateTime?: string;
}

async function fetchYahooStockQuote(symbol: string) {
  const clean = symbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!clean) return null;

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(clean)}.VN?interval=1d&range=2d`;
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; TaiChinh360/1.0)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(4500),
  });

  if (!res.ok) return null;
  const json = (await res.json()) as YahooChartResponse;
  const meta = json?.chart?.result?.[0]?.meta;
  if (!meta || typeof meta.regularMarketPrice !== 'number' || meta.regularMarketPrice <= 0) {
    return null;
  }

  const price = Math.round(meta.regularMarketPrice);
  const prevClose =
    typeof meta.chartPreviousClose === 'number' && meta.chartPreviousClose > 0
      ? Math.round(meta.chartPreviousClose)
      : typeof meta.previousClose === 'number' && meta.previousClose > 0
        ? Math.round(meta.previousClose)
        : price;

  return {
    symbol: clean,
    price,
    prevClose,
    name: meta.longName || meta.shortName || undefined,
    live: true,
  };
}

async function fetchMihongGoldPrices() {
  const url = 'https://api.mihong.vn/v1/gold-prices?market=domestic';
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; TaiChinh360/1.0)',
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(4500),
  });

  if (!res.ok) return null;
  const items = (await res.json()) as MihongGoldItem[];
  if (!Array.isArray(items) || items.length === 0) return null;

  const goldMap: Record<
    string,
    { buyPrice: number; sellPrice: number; dateTime: string }
  > = {};

  for (const item of items) {
    if (
      item.code &&
      typeof item.buyingPrice === 'number' &&
      item.buyingPrice > 0
    ) {
      goldMap[item.code.toUpperCase()] = {
        buyPrice: Math.round(item.buyingPrice),
        sellPrice:
          typeof item.sellingPrice === 'number' && item.sellingPrice > 0
            ? Math.round(item.sellingPrice)
            : Math.round(item.buyingPrice),
        dateTime: item.dateTime || '',
      };
    }
  }

  return Object.keys(goldMap).length > 0 ? goldMap : null;
}

interface ServiceAccountKey {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  booleanValue?: boolean;
  nullValue?: null;
}

let cachedAccessToken = '';
let cachedTokenExpiry = 0;

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function parseServiceAccount(): ServiceAccountKey | null {
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<ServiceAccountKey>;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
      return null;
    }
    return {
      project_id: parsed.project_id,
      client_email: parsed.client_email,
      private_key: parsed.private_key.replace(/\\n/g, '\n'),
      token_uri: parsed.token_uri || 'https://oauth2.googleapis.com/token',
    };
  } catch {
    return null;
  }
}

async function getGoogleAccessToken(sa: ServiceAccountKey): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && nowSec < cachedTokenExpiry - 60) {
    return cachedAccessToken;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );
  const unsigned = `${header}.${payload}`;
  const signature = crypto
    .createSign('RSA-SHA256')
    .update(unsigned)
    .sign(sa.private_key);
  const assertion = `${unsigned}.${base64UrlEncode(signature)}`;

  const res = await fetch(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
    signal: AbortSignal.timeout(6000),
  });

  if (!res.ok) {
    throw new Error(`OAuth token exchange failed (${res.status})`);
  }

  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error('Missing access_token in OAuth response');
  }

  cachedAccessToken = data.access_token;
  cachedTokenExpiry = nowSec + (data.expires_in || 3600);
  return cachedAccessToken;
}

function decodeFirestoreFields(fields?: Record<string, FirestoreValue>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [key, val] of Object.entries(fields)) {
    if (val.stringValue !== undefined) out[key] = val.stringValue;
    else if (val.integerValue !== undefined) out[key] = Number(val.integerValue);
    else if (val.doubleValue !== undefined) out[key] = val.doubleValue;
    else if (val.booleanValue !== undefined) out[key] = val.booleanValue;
    else if (val.nullValue !== undefined) out[key] = null;
  }
  return out;
}

async function fetchFirestoreCollection(
  sa: ServiceAccountKey,
  token: string,
  collectionName: string
): Promise<Array<{ id: string } & Record<string, unknown>>> {
  const docs: Array<{ id: string } & Record<string, unknown>> = [];
  let pageToken = '';

  do {
    const params = new URLSearchParams({ pageSize: '300' });
    if (pageToken) params.set('pageToken', pageToken);
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(sa.project_id)}/databases/(default)/documents/${encodeURIComponent(collectionName)}?${params.toString()}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) {
      throw new Error(`Firestore read failed for ${collectionName} (${res.status})`);
    }
    const json = (await res.json()) as {
      documents?: FirestoreDocument[];
      nextPageToken?: string;
    };
    for (const d of json.documents || []) {
      const id = d.name ? d.name.split('/').pop() || '' : '';
      docs.push({ id, ...decodeFirestoreFields(d.fields) });
    }
    pageToken = json.nextPageToken || '';
  } while (pageToken);

  return docs;
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function verifyWidgetToken(req: express.Request): 'ok' | 'unconfigured' | 'unauthorized' {
  const expected = process.env.WIDGET_SECRET_TOKEN?.trim();
  if (!expected) return 'unconfigured';

  const authHeader = req.get('authorization') || '';
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  const provided = (bearerMatch?.[1] || req.get('x-widget-token') || '').trim();
  if (!provided) return 'unauthorized';

  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return 'unauthorized';
  return crypto.timingSafeEqual(a, b) ? 'ok' : 'unauthorized';
}

async function startServer() {
  const app = express();

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    next();
  });

  // Read-only authenticated summary endpoint for iOS Scriptable widget
  app.get('/api/widget-summary', async (req, res) => {
    const authStatus = verifyWidgetToken(req);
    if (authStatus === 'unconfigured') {
      res.status(503).json({ error: 'WIDGET_SECRET_TOKEN is not configured on server' });
      return;
    }
    if (authStatus === 'unauthorized') {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }

    const sa = parseServiceAccount();
    if (!sa) {
      res.status(503).json({ error: 'FIREBASE_SERVICE_ACCOUNT_JSON is not configured on server' });
      return;
    }

    try {
      const token = await getGoogleAccessToken(sa);
      const [transactions, stocks, gold, debts, settings] = await Promise.all([
        fetchFirestoreCollection(sa, token, 'transactions'),
        fetchFirestoreCollection(sa, token, 'stocks'),
        fetchFirestoreCollection(sa, token, 'gold'),
        fetchFirestoreCollection(sa, token, 'debts'),
        fetchFirestoreCollection(sa, token, 'settings'),
      ]);

      const cashDoc = settings.find((d) => d.id === 'cash');
      const openingCash = num(cashDoc?.openingCash);
      const txNet = transactions.reduce(
        (acc, tx) => (tx.type === 'income' ? acc + num(tx.amount) : acc - num(tx.amount)),
        0
      );
      const totalCash = openingCash + txNet;

      const stockSymbols = Array.from(
        new Set(
          stocks
            .map((s) => String(s.symbol || '').trim().toUpperCase())
            .filter(Boolean)
        )
      ).slice(0, 30);

      const stockQuoteResults = await Promise.allSettled(
        stockSymbols.map((sym) => fetchYahooStockQuote(sym))
      );
      const liveStockPrices = new Map<string, number>();
      for (const result of stockQuoteResults) {
        if (result.status === 'fulfilled' && result.value) {
          liveStockPrices.set(result.value.symbol, result.value.price);
        }
      }

      let totalStockCost = 0;
      let totalStockValue = 0;
      for (const s of stocks) {
        const qty = num(s.quantity);
        const sym = String(s.symbol || '').trim().toUpperCase();
        const currentPrice = liveStockPrices.get(sym) ?? num(s.currentPrice);
        totalStockCost += qty * num(s.avgCost);
        totalStockValue += qty * currentPrice;
      }
      const totalStockPnl = totalStockValue - totalStockCost;
      const totalStockPnlPercent = totalStockCost > 0 ? (totalStockPnl / totalStockCost) * 100 : 0;

      let totalGoldCost = 0;
      let totalGoldValue = 0;
      for (const g of gold) {
        const qty = num(g.quantity);
        totalGoldCost += qty * num(g.buyPrice);
        totalGoldValue += qty * num(g.currentMarketPrice);
      }
      const totalGoldPnl = totalGoldValue - totalGoldCost;
      const totalGoldPnlPercent = totalGoldCost > 0 ? (totalGoldPnl / totalGoldCost) * 100 : 0;

      const totalInvestments = totalStockValue + totalGoldValue;
      const totalInvestmentCost = totalStockCost + totalGoldCost;
      const totalInvestmentPnl = totalInvestments - totalInvestmentCost;
      const totalInvestmentPnlPercent =
        totalInvestmentCost > 0 ? (totalInvestmentPnl / totalInvestmentCost) * 100 : 0;

      let totalLiabilities = 0;
      let totalReceivables = 0;
      for (const d of debts) {
        if (d.status !== 'unpaid') continue;
        if (d.direction === 'i_owe') totalLiabilities += num(d.amount);
        else if (d.direction === 'owed_to_me') totalReceivables += num(d.amount);
      }

      const netWorth = totalCash + totalInvestments + totalReceivables - totalLiabilities;

      res.json({
        netWorth,
        totalCash,
        totalStockValue,
        totalStockPnl,
        totalStockPnlPercent,
        totalGoldValue,
        totalGoldPnl,
        totalGoldPnlPercent,
        totalInvestments,
        totalInvestmentPnl,
        totalInvestmentPnlPercent,
        totalLiabilities,
        totalReceivables,
        updatedAt: new Date().toISOString(),
      });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error('Widget summary error:', msg);
      res.status(502).json({ error: 'Unable to fetch financial summary' });
    }
  });

  // Live Vietnamese stock & domestic gold market prices proxy
  app.get('/api/market-prices', async (req, res) => {
    const rawSymbols = String(req.query.symbols || '');
    const symbols = Array.from(
      new Set(
        rawSymbols
          .split(',')
          .map((s) => s.trim().toUpperCase())
          .filter(Boolean)
      )
    ).slice(0, 30);

    const [goldResult, ...stockResults] = await Promise.allSettled([
      fetchMihongGoldPrices(),
      ...symbols.map((sym) => fetchYahooStockQuote(sym)),
    ]);

    const stocks: Record<
      string,
      { price: number; prevClose: number; name?: string; live: boolean }
    > = {};
    let liveStocksCount = 0;

    for (const result of stockResults) {
      if (result.status === 'fulfilled' && result.value) {
        stocks[result.value.symbol] = {
          price: result.value.price,
          prevClose: result.value.prevClose,
          name: result.value.name,
          live: true,
        };
        liveStocksCount += 1;
      }
    }

    const gold =
      goldResult.status === 'fulfilled' && goldResult.value
        ? goldResult.value
        : {};

    res.json({
      stocks,
      gold,
      fetchedAt: new Date().toISOString(),
      liveStocksCount,
      liveGoldAvailable: Object.keys(gold).length > 0,
    });
  });

  app.get('/api/stock-quote', async (req, res) => {
    const symbol = String(req.query.symbol || '').trim().toUpperCase();
    if (!symbol) {
      res.status(400).json({ error: 'Missing symbol' });
      return;
    }

    try {
      const quote = await fetchYahooStockQuote(symbol);
      if (!quote) {
        res.status(404).json({ error: 'Quote not found' });
        return;
      }
      res.json(quote);
    } catch {
      res.status(502).json({ error: 'Upstream unavailable' });
    }
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TaiChinh360 server listening on http://localhost:${PORT}`);
  });
}

startServer();

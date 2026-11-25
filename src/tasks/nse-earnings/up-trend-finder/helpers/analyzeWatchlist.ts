import YahooFinance from "yahoo-finance2";
import { detectSupportRejection } from "../../up-trend-finder/helpers/rejectionDetector.js";
import type {
  Candle,
  RejectionResult,
} from "../../up-trend-finder/helpers/rejectionDetector.js";

const yahooFinance = new YahooFinance({
  validation: { logErrors: false },
});

export interface WatchlistItem {
  symbol: string; // e.g., "ITI", "NSE:ITI", "BOM:539336", or "^NSEI"
  name: string;
  change1W: number;
  change1D: number;
  price: number;
}

export interface EnrichedWatchlistItem extends WatchlistItem {
  resolvedSymbol: string | null;
  pattern: string | null;
  stage: RejectionResult["stage"];
  supportLevel: number | null;
  analysisReason: string | null;
}

const INDEX_MAP: Record<string, string> = {
  NIFTY: "^NSEI",
  NIFTY50: "^NSEI",
  BANKNIFTY: "^NSEBANK",
  SENSEX: "^BSESN",
  NIFTYIT: "^CNXIT",
  NIFTYAUTO: "^CNXAUTO",
  NIFTYPHARMA: "^CNXPHARMA",
  NIFTYFMCG: "^CNXFMCG",
  NIFTYMETAL: "^CNXMETAL",
  NIFTYMIDCAP50: "^NSEMDCP50",
};

function isIndexSymbol(symbol: string): boolean {
  const upper = symbol.trim().toUpperCase();
  return upper.startsWith("^") || Boolean(INDEX_MAP[upper]);
}

function toYahooSymbol(symbol: string): string {
  const upper = symbol.trim().toUpperCase();

  if (upper.startsWith("^")) return upper;
  if (upper.endsWith(".NS") || upper.endsWith(".BO")) return upper;
  if (INDEX_MAP[upper]) return INDEX_MAP[upper];
  if (upper.startsWith("NSE:")) return `${upper.replace("NSE:", "")}.NS`;
  if (upper.startsWith("BOM:")) return `${upper.replace("BOM:", "")}.BO`;

  return `${upper}.NS`;
}

async function searchFallbackSymbol(query: string): Promise<string | null> {
  try {
    const res: any = await yahooFinance.search(
      query,
      {},
      { validateResult: false },
    );
    const quotes: any[] = res?.quotes ?? [];

    const indianEquity =
      quotes.find(
        (q) => typeof q?.symbol === "string" && q.symbol.endsWith(".NS"),
      ) ??
      quotes.find(
        (q) => typeof q?.symbol === "string" && q.symbol.endsWith(".BO"),
      );

    return indianEquity?.symbol ?? null;
  } catch {
    return null;
  }
}

async function queryChartCandles(
  yfSymbol: string,
  interval: "1d" | "1wk",
): Promise<Candle[]> {
  const period1 = new Date();
  // Fetch ~4 months for daily, or ~1.5 years for weekly
  period1.setDate(period1.getDate() - (interval === "1wk" ? 500 : 120));

  const result: any = await yahooFinance.chart(yfSymbol, {
    period1,
    interval,
  });

  return (result?.quotes ?? [])
    .filter(
      (q: any) =>
        q.open !== null &&
        q.close !== null &&
        q.low !== null &&
        q.high !== null,
    )
    .map((q: any) => ({
      date: q.date,
      open: q.open as number,
      high: q.high as number,
      low: q.low as number,
      close: q.close as number,
      volume: q.volume ?? 0,
    }));
}

async function fetchCandles(
  symbol: string,
  companyName?: string,
  interval: "1d" | "1wk" = "1d",
): Promise<{ candles: Candle[]; resolvedSymbol: string }> {
  const primarySymbol = toYahooSymbol(symbol);

  try {
    const candles = await queryChartCandles(primarySymbol, interval);
    if (candles.length > 0) {
      return { candles, resolvedSymbol: primarySymbol };
    }
    throw new Error(`Empty candle data for ${primarySymbol}`);
  } catch (err) {
    // Fallback for numeric BSE codes (e.g. BOM:539336 -> "Gujarat Energy") or renamed tickers
    if (companyName) {
      const fallbackSymbol = await searchFallbackSymbol(companyName);
      if (fallbackSymbol && fallbackSymbol !== primarySymbol) {
        console.log(
          `Resolved ${symbol} (${companyName}) -> ${fallbackSymbol} via search`,
        );
        const candles = await queryChartCandles(fallbackSymbol, interval);
        return { candles, resolvedSymbol: fallbackSymbol };
      }
    }
    throw err;
  }
}

export async function enrichWatchlist(
  items: WatchlistItem[],
  interval: "1d" | "1wk" = "1d",
): Promise<EnrichedWatchlistItem[]> {
  const enriched: EnrichedWatchlistItem[] = [];

  for (const item of items) {
    try {
      const { candles, resolvedSymbol } = await fetchCandles(
        item.symbol,
        item.name,
        interval,
      );

      const isIndex = isIndexSymbol(item.symbol);
      const analysis = detectSupportRejection(candles, {
        minDropPct: isIndex ? 4 : interval === "1wk" ? 15 : 10,
        floorTolerancePct: isIndex ? 1.5 : 2.5,
      });

      enriched.push({
        ...item,
        resolvedSymbol,
        pattern: analysis.matched
          ? `SUPPORT REJECTION (${analysis.stage.toUpperCase()})`
          : null,
        stage: analysis.stage,
        supportLevel:
          analysis.supportLevel !== null
            ? Number(analysis.supportLevel.toFixed(2))
            : null,
        analysisReason: analysis.reason,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Failed for ${item.symbol} (${item.name}):`, message);

      enriched.push({
        ...item,
        resolvedSymbol: null,
        pattern: null,
        stage: "none",
        supportLevel: null,
        analysisReason: `Fetch failed: ${message}`,
      });
    }
  }

  return enriched;
}

// --- Local Test Data ---
const sampleWatchlist: WatchlistItem[] = [
  // Major Indian Indices
  { symbol: "^NSEI", name: "Nifty 50", change1W: 0, change1D: 0, price: 0 },
  {
    symbol: "^NSEBANK",
    name: "Nifty Bank",
    change1W: 0,
    change1D: 0,
    price: 0,
  },
  { symbol: "^BSESN", name: "BSE Sensex", change1W: 0, change1D: 0, price: 0 },
  { symbol: "^CNXIT", name: "Nifty IT", change1W: 0, change1D: 0, price: 0 },
  {
    symbol: "^CNXAUTO",
    name: "Nifty Auto",
    change1W: 0,
    change1D: 0,
    price: 0,
  },
  {
    symbol: "^CNXPHARMA",
    name: "Nifty Pharma",
    change1W: 0,
    change1D: 0,
    price: 0,
  },
  {
    symbol: "^CNXMETAL",
    name: "Nifty Metal",
    change1W: 0,
    change1D: 0,
    price: 0,
  },
  {
    symbol: "^NSEMDCP50",
    name: "Nifty Midcap 50",
    change1W: 0,
    change1D: 0,
    price: 0,
  },

  // Sample Stocks / ETFs
  {
    symbol: "TATSILV",
    name: "Tata Silver ETF",
    change1W: 0.13,
    change1D: 0,
    price: 14.87,
  },
  {
    symbol: "ITI",
    name: "ITI Limited",
    change1W: 8.49,
    change1D: 10.1,
    price: 273.05,
  },
  {
    symbol: "TCS",
    name: "Tata Consultancy Services",
    change1W: 3.25,
    change1D: 1.65,
    price: 2460.8,
  },
  {
    symbol: "BOM:539336",
    name: "Gujarat Energy",
    change1W: 2.81,
    change1D: 1.79,
    price: 230.3,
  },
];

export async function testWatchlistEnrichment() {
  const results = await enrichWatchlist(sampleWatchlist, "1d");
  console.table(
    results.map((r) => ({
      Symbol: r.symbol,
      Resolved: r.resolvedSymbol ?? "-",
      Name: r.name,
      Pattern: r.pattern ?? "None",
      Support: r.supportLevel ?? "-",
      Reason: r.analysisReason ?? "-",
    })),
  );
}

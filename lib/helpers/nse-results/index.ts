import type { EnrichedWatchlistItem } from "../../../src/tasks/nse-earnings/up-trend-finder/helpers/analyzeWatchlist.js";
import type { WatchlistStock } from "../../../types/index.js";

export function formatNSEResultMessage(data: any) {
  const {
    company_name = "",
    symbol = "",
    meeting_date = "",
    highlights = "",
    financials = {},
    dividend_declared = "",
    dividend_amount = "",
    marketCap = "",
  } = data;

  let msg = `**🏢 ${company_name} (${symbol})**\n`;
  msg += `📅 **Date:** ${meeting_date}\n\n`;

  // 2. Financials Section (Check if data exists)
  if (financials && financials.profit_current !== null) {
    msg += `\n📊 **Financial Performance:**\n`;
    msg += `💸 **Market Cap:** ₹${marketCap}\n`;
    msg += `💰 **Profit:** ₹${financials.profit_current} (YoY: ${financials.profit_yoy_chg_pct}%)\n`;
    msg += `📈 **EPS:** ${financials.eps_current} (YoY: ${financials.eps_yoy_chg_pct}%) (QoQ: ${financials.eps_qoq_chg_pct}%)\n`;
  } else {
    msg += `\n📊 *Financial results table not found in this filing.*\n`;
  }

  // 3. Dividend Section
  if (dividend_declared) {
    msg += `\n🤑 **Dividend:** ₹${dividend_amount} per share\n`;
  }

  return msg;
}

export const sortDataByMarketCap = (data: { marketCap?: string }[]) => {
  return data.sort((a, b) => {
    // Helper to convert string like "₹1,50,519 Cr" to a number
    const getNumericMCap = (item: { marketCap?: string }) => {
      if (!item.marketCap) return 0; // Move items without marketCap to the bottom

      // Remove Currency symbols, commas, and unit strings
      const numericString = item.marketCap.replace(/[₹,]|Cr/g, "").trim();

      return parseFloat(numericString);
    };

    // Sort descending: (b - a)
    return getNumericMCap(b) - getNumericMCap(a);
  });
};

export const formatCurrentPrice = (price: number) => {
  const priceInCrores = price / 10000000; // Convert to Crores
  const formatted = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0, // Removes .00 if you don't need paisa
  }).format(priceInCrores);

  return formatted + " Cr"; // Append "Cr" to indicate Crores
};

export const getRandomMarketDelay = (min: number, max: number) => {
  const minMs = min * 60 * 1000; // 3 mins
  const maxMs = max * 60 * 1000; // 6 mins
  return Math.floor(Math.random() * (maxMs - minMs + 1) + minMs);
};

export const parseEpsPercent = (percentStr: string, asDecimal = false) => {
  if (!percentStr) return false;

  // Remove the '%' sign and parse as a float
  const numericValue = parseFloat(percentStr.replace("%", ""));

  // Return either the whole number or the decimal equivalent
  return asDecimal ? numericValue / 100 : numericValue;
};

export const getDividendAmount = (subject = "") => {
  const regex = /(?:Rs|Re)\.?\s*(\d+(?:\.\d+)?)/gi;
  if (!subject) return 0;

  // Get all regex matches in the current subject string
  const matches = [...subject.matchAll(regex)];

  // Add up all the numbers found in this specific string
  const stringTotal = matches.reduce((subSum, match) => {
    return subSum + parseFloat(match[1] as string); // match[1] is the captured number
  }, 0);

  return Number(stringTotal.toFixed(2));
};

export const getSanitizedDataForRejectionDetection = (
  data: WatchlistStock[],
) => {
  return data.map((item) => {
    let updatedSymbol = item.symbol.trim().toUpperCase();

    if (updatedSymbol.startsWith("NSE:")) {
      updatedSymbol = `${updatedSymbol.replace("NSE:", "")}.NS`;
    } else if (updatedSymbol.startsWith("BOM:")) {
      updatedSymbol = `${updatedSymbol.replace("BOM:", "")}.BO`;
    }

    return {
      symbol: updatedSymbol,
      name: item.name,
      change1W: item.weekChange,
      change1D: item.todayChange,
      price: item.price,
    };
  });
};

export interface OriginalStockItem {
  _id: unknown; // ObjectId | string
  symbol: string;
  date: Date;
  name: string;
  price: number;
  todayChange: number;
  weekChange: number;
}

export type StockWithAnalysis<T extends OriginalStockItem = OriginalStockItem> =
  T & {
    pattern: string | null;
    stage: EnrichedWatchlistItem["stage"];
    supportLevel: number | null;
    analysisReason: string | null;
  };

const buildMatchKey = (name: string, price: number): string =>
  `${name.trim().toLowerCase()}|${Number(price).toFixed(2)}`;

export function mergeYahooAnalysis<T extends OriginalStockItem>(
  originalItems: T[],
  yahooResults: EnrichedWatchlistItem[],
): StockWithAnalysis<T>[] {
  const resultMap = new Map<string, EnrichedWatchlistItem>();

  for (const res of yahooResults) {
    resultMap.set(buildMatchKey(res.name, res.price), res);
  }

  return originalItems.map((item) => {
    const match = resultMap.get(buildMatchKey(item.name, item.price));

    return {
      ...item,
      pattern: match?.pattern ?? null,
      stage: match?.stage ?? "none",
      supportLevel: match?.supportLevel ?? null,
      analysisReason: match?.analysisReason ?? null,
    };
  });
}

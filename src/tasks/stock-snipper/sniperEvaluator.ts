import YahooFinance from "yahoo-finance2";
import type { Candle } from "../nse-earnings/up-trend-finder/helpers/rejectionDetector.js";

const yahooFinance = new YahooFinance({
  validation: { logErrors: false },
});

export type SniperStatus =
  | "WAITING"
  | "IN_ZONE"
  | "TRIGGERED"
  | "INVALIDATED"
  | "EXPIRED";

export interface SniperEvaluation {
  status: SniperStatus;
  latestPrice: number;
  todayChangePct: number;
  dayLow: number;
  distanceToSupportPct: number;
  wickPct: number;
  signalNote: string;
}

export function normalizeToYahooSymbol(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (upper.startsWith("^")) return upper;
  if (upper.endsWith(".NS") || upper.endsWith(".BO")) return upper;
  if (upper.startsWith("NSE:")) return `${upper.replace("NSE:", "")}.NS`;
  if (upper.startsWith("BOM:")) return `${upper.replace("BOM:", "")}.BO`;
  return `${upper}.NS`;
}

export function toTradingViewSymbol(yahooSymbol: string): string {
  if (yahooSymbol.endsWith(".NS"))
    return `NSE:${yahooSymbol.replace(".NS", "")}`;
  if (yahooSymbol.endsWith(".BO"))
    return `BSE:${yahooSymbol.replace(".BO", "")}`;
  return yahooSymbol;
}

export async function fetchRecentDailyCandles(
  yahooSymbol: string,
  lookbackDays = 45,
): Promise<Candle[]> {
  const period1 = new Date();
  period1.setDate(period1.getDate() - lookbackDays);

  const result: any = await yahooFinance.chart(yahooSymbol, {
    period1,
    interval: "1d",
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

export function autoDetectSupportFloor(candles: Candle[]): number | null {
  const recent = candles.slice(-15);
  if (recent.length === 0) return null;
  const minLow = Math.min(...recent.map((c) => c.low));
  return Number(minLow.toFixed(2));
}

export function evaluateSniperTarget(
  candles: Candle[],
  targetSupport: number,
  zonePct = 2.5,
): SniperEvaluation | null {
  const latest = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  if (!latest || !prev) return null;

  const totalRange = latest.high - latest.low;
  const body = Math.abs(latest.close - latest.open);
  const lowerWick = Math.min(latest.open, latest.close) - latest.low;

  const wickPct = totalRange > 0 ? (lowerWick / totalRange) * 100 : 0;
  const todayChangePct =
    prev.close > 0 ? ((latest.close - prev.close) / prev.close) * 100 : 0;
  const distanceToSupportPct =
    ((latest.close - targetSupport) / targetSupport) * 100;

  const zoneCeiling = targetSupport * (1 + zonePct / 100);
  const invalidationFloor = targetSupport * 0.97; // Closed >3% below floor = broken

  // 1. Floor Broken (Stop watching — don't catch a falling knife)
  if (latest.close < invalidationFloor) {
    return {
      status: "INVALIDATED",
      latestPrice: Number(latest.close.toFixed(2)),
      todayChangePct: Number(todayChangePct.toFixed(2)),
      dayLow: Number(latest.low.toFixed(2)),
      distanceToSupportPct: Number(distanceToSupportPct.toFixed(2)),
      wickPct: Number(wickPct.toFixed(1)),
      signalNote: `Closed ${Math.abs(distanceToSupportPct).toFixed(1)}% below support floor`,
    };
  }

  // Check if today or yesterday actually touched the support zone
  const touchedZone = latest.low <= zoneCeiling || prev.low <= zoneCeiling;

  // Rejection proof: long lower wick closing strong OR bullish bounce candle off the zone
  const hasRejectionWick =
    totalRange > 0 &&
    lowerWick / totalRange >= 0.38 &&
    lowerWick >= body * 1.2 &&
    latest.close >= latest.low + totalRange * 0.5;

  const isBullishBounce =
    latest.close > latest.open &&
    latest.close > prev.close &&
    latest.low >= targetSupport * 0.985 &&
    prev.low <= zoneCeiling;

  // 2. TRIGGERED (Buy-Zone Rejection Confirmed)
  if (touchedZone && (hasRejectionWick || isBullishBounce)) {
    const signalNote = hasRejectionWick
      ? `Lower-wick rejection (${wickPct.toFixed(0)}% wick) holding ₹${targetSupport}`
      : `Bullish bounce candle (+${todayChangePct.toFixed(2)}%) off ₹${targetSupport} zone`;

    return {
      status: "TRIGGERED",
      latestPrice: Number(latest.close.toFixed(2)),
      todayChangePct: Number(todayChangePct.toFixed(2)),
      dayLow: Number(latest.low.toFixed(2)),
      distanceToSupportPct: Number(distanceToSupportPct.toFixed(2)),
      wickPct: Number(wickPct.toFixed(1)),
      signalNote,
    };
  }

  // 3. IN_ZONE (At support, waiting for buyers to show up)
  if (latest.close <= zoneCeiling || latest.low <= zoneCeiling) {
    return {
      status: "IN_ZONE",
      latestPrice: Number(latest.close.toFixed(2)),
      todayChangePct: Number(todayChangePct.toFixed(2)),
      dayLow: Number(latest.low.toFixed(2)),
      distanceToSupportPct: Number(distanceToSupportPct.toFixed(2)),
      wickPct: Number(wickPct.toFixed(1)),
      signalNote: `Entered support zone (within ${zonePct}% of ₹${targetSupport}); awaiting rejection candle`,
    };
  }

  // 4. WAITING (Still above target support)
  return {
    status: "WAITING",
    latestPrice: Number(latest.close.toFixed(2)),
    todayChangePct: Number(todayChangePct.toFixed(2)),
    dayLow: Number(latest.low.toFixed(2)),
    distanceToSupportPct: Number(distanceToSupportPct.toFixed(2)),
    wickPct: Number(wickPct.toFixed(1)),
    signalNote: `${distanceToSupportPct.toFixed(1)}% above target floor`,
  };
}

export async function fetchWeeklyCandles(
  yahooSymbol: string,
  lookbackDays = 550,
): Promise<Candle[]> {
  const period1 = new Date();
  period1.setDate(period1.getDate() - lookbackDays);

  const result: any = await yahooFinance.chart(yahooSymbol, {
    period1,
    interval: "1wk",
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

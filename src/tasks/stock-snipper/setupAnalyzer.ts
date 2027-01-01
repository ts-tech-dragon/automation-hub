import type { Candle } from "../nse-earnings/up-trend-finder/helpers/rejectionDetector.js";
import type { SniperStatus } from "./sniperEvaluator.js";

export type SetupVerdict = "BUY_SETUP" | "WATCH_CLOSE" | "WAIT" | "AVOID";

export interface ChartDecisionSummary {
  verdict: SetupVerdict;
  verdictLabel: string;
  score: number; // 0 to 100
  distToFloorPct: number;
  rsi14: number | null;
  rsiRising: boolean;
  volumeRatio: number | null;
  ema20Weekly: number | null;
  aboveWeeklyEma: boolean | null;
  resistance12W: number | null;
  riskReward: number | null;
  summaryText: string;
}

function calcEMA(values: number[], period: number): (number | null)[] {
  const result: (number | null)[] = new Array(values.length).fill(null);
  if (values.length < period) return result;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i] ?? 0;
  }

  let ema = sum / period;
  result[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    const val = values[i];
    if (val === undefined) continue;
    ema = val * k + ema * (1 - k);
    result[i] = ema;
  }

  return result;
}

function calcRSISeries(closes: number[], period = 14): (number | null)[] {
  const result: (number | null)[] = new Array(closes.length).fill(null);
  if (closes.length <= period) return result;

  let avgGain = 0;
  let avgLoss = 0;

  for (let i = 1; i <= period; i++) {
    const prev = closes[i - 1];
    const curr = closes[i];
    if (prev === undefined || curr === undefined) continue;
    const diff = curr - prev;
    if (diff >= 0) avgGain += diff;
    else avgLoss += Math.abs(diff);
  }

  avgGain /= period;
  avgLoss /= period;

  result[period] =
    avgLoss === 0
      ? avgGain === 0
        ? 50
        : 100
      : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const prev = closes[i - 1];
    const curr = closes[i];
    if (prev === undefined || curr === undefined) continue;
    const diff = curr - prev;
    const gain = diff >= 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;

    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;

    result[i] =
      avgLoss === 0
        ? avgGain === 0
          ? 50
          : 100
        : 100 - 100 / (1 + avgGain / avgLoss);
  }

  return result;
}

function hasLowerWickRejection(c: Candle): boolean {
  const range = c.high - c.low;
  if (range <= 0) return false;
  const body = Math.abs(c.close - c.open);
  const lowerWick = Math.min(c.open, c.close) - c.low;
  return (
    lowerWick / range >= 0.38 &&
    lowerWick >= body * 1.2 &&
    c.close >= c.low + range * 0.5
  );
}

export function analyzeStockSetup(
  dailyCandles: Candle[],
  weeklyCandles: Candle[],
  targetSupport: number,
  status: SniperStatus,
): ChartDecisionSummary {
  const latestDaily = dailyCandles[dailyCandles.length - 1];
  const prevDaily = dailyCandles[dailyCandles.length - 2];
  const latestWeekly = weeklyCandles[weeklyCandles.length - 1];

  const latestClose = latestDaily?.close ?? latestWeekly?.close ?? 0;
  const distToFloorPct =
    targetSupport > 0
      ? ((latestClose - targetSupport) / targetSupport) * 100
      : 0;

  // 1. Weekly 20 EMA trend context
  const weeklyCloses = weeklyCandles.map((c) => c.close);
  const weeklyEmaSeries = calcEMA(weeklyCloses, 20);
  const ema20Raw = weeklyEmaSeries[weeklyEmaSeries.length - 1] ?? null;
  const prevEma20Raw = weeklyEmaSeries[weeklyEmaSeries.length - 4] ?? null;
  const ema20Weekly = ema20Raw !== null ? Number(ema20Raw.toFixed(2)) : null;
  const aboveWeeklyEma = ema20Raw !== null ? latestClose >= ema20Raw : null;
  const emaFalling =
    ema20Raw !== null && prevEma20Raw !== null
      ? ema20Raw < prevEma20Raw
      : false;

  // 2. Daily RSI(14) + direction
  const dailyCloses = dailyCandles.map((c) => c.close);
  const rsiSeries = calcRSISeries(dailyCloses, 14);
  const rsiRaw = rsiSeries[rsiSeries.length - 1] ?? null;
  const prevRsiRaw = rsiSeries[rsiSeries.length - 2] ?? null;
  const rsi14 = rsiRaw !== null ? Number(rsiRaw.toFixed(1)) : null;
  const rsiRising =
    rsiRaw !== null && prevRsiRaw !== null ? rsiRaw > prevRsiRaw : false;

  // 3. Volume ratio (latest daily vs prior 20-day average)
  let volumeRatio: number | null = null;
  if (dailyCandles.length >= 10 && latestDaily && latestDaily.volume > 0) {
    const priorVolSlice = dailyCandles.slice(-21, -1).map((c) => c.volume);
    const validVols = priorVolSlice.filter((v) => v > 0);
    if (validVols.length >= 5) {
      const avgVol =
        validVols.reduce((sum, v) => sum + v, 0) / validVols.length;
      if (avgVol > 0) {
        volumeRatio = Number((latestDaily.volume / avgVol).toFixed(2));
      }
    }
  }

  // 4. Nearest 12-week resistance & rough R:R (stop reference: 3% below floor)
  const recent12W = weeklyCandles.slice(-12);
  const resistance12W =
    recent12W.length > 0
      ? Number(Math.max(...recent12W.map((c) => c.high)).toFixed(2))
      : null;

  const stopRef = targetSupport * 0.97;
  const risk = latestClose - stopRef;
  const reward = resistance12W !== null ? resistance12W - latestClose : 0;
  const riskReward =
    risk > 0 && reward > 0 ? Number((reward / risk).toFixed(1)) : null;

  // 5. Candle rejection / bounce check
  const dailyWick = latestDaily ? hasLowerWickRejection(latestDaily) : false;
  const weeklyWick = latestWeekly ? hasLowerWickRejection(latestWeekly) : false;
  const isBullishBounce = Boolean(
    latestDaily &&
    prevDaily &&
    latestDaily.close > latestDaily.open &&
    latestDaily.close > prevDaily.close,
  );
  const isRedCandle = Boolean(
    latestDaily && latestDaily.close < latestDaily.open,
  );

  // --- Scoring (0 to 100) ---
  let score = 0;
  const reasons: string[] = [];

  // A. Distance to floor (0–25)
  if (distToFloorPct >= -1 && distToFloorPct <= 3.5) {
    score += 25;
    reasons.push(
      `Right at floor (${distToFloorPct >= 0 ? "+" : ""}${distToFloorPct.toFixed(1)}%)`,
    );
  } else if (distToFloorPct > 3.5 && distToFloorPct <= 6) {
    score += 16;
    reasons.push(`Approaching floor (+${distToFloorPct.toFixed(1)}%)`);
  } else if (distToFloorPct > 6 && distToFloorPct <= 10) {
    score += 8;
    reasons.push(`Still +${distToFloorPct.toFixed(1)}% above floor`);
  } else if (distToFloorPct >= -3 && distToFloorPct < -1) {
    score += 10;
    reasons.push(`Dipping below floor (${distToFloorPct.toFixed(1)}%)`);
  } else if (distToFloorPct > 10) {
    reasons.push(`Extended +${distToFloorPct.toFixed(1)}% above floor`);
  }

  // B. Rejection / bounce confirmation (0–25)
  let priceActionPts = 0;
  if (dailyWick || weeklyWick) {
    priceActionPts += 18;
    reasons.push(weeklyWick ? "weekly wick rejection" : "daily wick rejection");
  }
  if (isBullishBounce) {
    priceActionPts += 12;
    if (!dailyWick && !weeklyWick) reasons.push("bullish bounce candle");
  }
  score += Math.min(25, priceActionPts);

  // C. Weekly 20 EMA trend (0–20)
  if (ema20Raw !== null) {
    const pctVsEma = ((latestClose - ema20Raw) / ema20Raw) * 100;
    if (latestClose >= ema20Raw) {
      score += 20;
      reasons.push("above 20W EMA");
    } else if (pctVsEma >= -5) {
      score += 12;
      reasons.push("near 20W EMA");
    } else {
      score += emaFalling ? 2 : 5;
      reasons.push("below 20W EMA (downtrend)");
    }
  } else {
    score += 10;
  }

  // D. RSI(14) momentum (0–15)
  if (rsi14 !== null) {
    if (rsi14 >= 30 && rsi14 <= 50) {
      score += rsiRising ? 15 : 8;
      if (rsiRising) reasons.push(`RSI ${rsi14} turning up`);
    } else if (rsi14 > 50 && rsi14 <= 65) {
      score += 10;
    } else if (rsi14 < 30) {
      score += rsiRising ? 5 : 0;
      reasons.push(
        rsiRising ? `oversold RSI ${rsi14} ticking up` : `weak RSI ${rsi14}`,
      );
    } else {
      score += 2;
      reasons.push(`stretched RSI ${rsi14}`);
    }
  } else {
    score += 7;
  }

  // E. Volume confirmation (0–15)
  if (volumeRatio !== null) {
    if (volumeRatio >= 1.2 && (isBullishBounce || dailyWick)) {
      score += 15;
      reasons.push(`${volumeRatio}x buyer volume`);
    } else if (volumeRatio >= 1.2 && isRedCandle) {
      score += 0;
      reasons.push(`heavy ${volumeRatio}x selling vol`);
    } else if (volumeRatio >= 0.8 && !isRedCandle) {
      score += 8;
    } else {
      score += 4;
    }
  } else {
    score += 7;
  }

  score = Math.max(0, Math.min(100, Math.round(score)));

  // --- Final Verdict ---
  let verdict: SetupVerdict = "WAIT";
  let verdictLabel = "WAIT • PATIENCE";
  let summaryText = "";

  const floorBroken = status === "INVALIDATED" || distToFloorPct < -3;
  const hasReversalProof = dailyWick || weeklyWick || isBullishBounce;

  if (floorBroken) {
    verdict = "AVOID";
    verdictLabel = "AVOID • BROKEN";
    score = Math.min(score, 25);
    summaryText = `Closed ${Math.abs(distToFloorPct).toFixed(1)}% below ₹${targetSupport} support. Avoid catching a breakdown; wait for reclaim.`;
  } else if (score >= 72 && distToFloorPct <= 5 && hasReversalProof) {
    verdict = "BUY_SETUP";
    verdictLabel = "BUY SETUP";
    summaryText = `${reasons.slice(0, 3).join(", ")}.${riskReward !== null ? ` Est. R:R ~1:${riskReward} to ₹${resistance12W}.` : ""} Confirm chart before entry.`;
  } else if (score >= 55 && distToFloorPct <= 6.5) {
    verdict = "WATCH_CLOSE";
    verdictLabel = "WATCH CLOSE";
    summaryText = `${reasons.slice(0, 3).join(", ")}. Waiting for stronger rejection/volume near ₹${targetSupport}.`;
  } else if (distToFloorPct <= 5 && aboveWeeklyEma === false && score < 35) {
    verdict = "AVOID";
    verdictLabel = "CAUTION • WEAK";
    summaryText = `${reasons.slice(0, 3).join(", ")}. Falling-knife risk — wait for a base & higher low.`;
  } else {
    verdict = "WAIT";
    verdictLabel = "WAIT • TOO FAR";
    if (distToFloorPct <= 5) {
      verdictLabel = "WAIT • NO PROOF";
    }
    summaryText = `${reasons.slice(0, 3).join(", ")}. ${
      distToFloorPct > 5
        ? `Let price pull closer to ₹${targetSupport}.`
        : "No clear reversal candle yet."
    }`;
  }

  return {
    verdict,
    verdictLabel,
    score,
    distToFloorPct: Number(distToFloorPct.toFixed(1)),
    rsi14,
    rsiRising,
    volumeRatio,
    ema20Weekly,
    aboveWeeklyEma,
    resistance12W,
    riskReward,
    summaryText: summaryText.charAt(0).toUpperCase() + summaryText.slice(1),
  };
}

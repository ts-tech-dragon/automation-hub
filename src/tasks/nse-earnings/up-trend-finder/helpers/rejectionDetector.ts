export interface Candle {
  date: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface RejectionConfig {
  minDropPct: number; // Min drop from prior peak to qualify as downtrend (e.g., 10%)
  baseWindow: number; // How many recent candles to look for the floor/rejection (e.g., 12)
  priorWindow: number; // How many candles before the base to find the prior peak (e.g., 25)
  floorTolerancePct: number; // How close another candle must come to count as a retest (e.g., 2.5%)
}

export interface RejectionResult {
  matched: boolean;
  stage: "forming_base" | "just_reversed" | "extended" | "none";
  supportLevel: number | null;
  dropFromHighPct: number;
  retestCount: number;
  reason: string;
}

const DEFAULT_CONFIG: RejectionConfig = {
  minDropPct: 10,
  baseWindow: 12,
  priorWindow: 25,
  floorTolerancePct: 2.5,
};

function isRejectionCandle(c: Candle): boolean {
  const totalRange = c.high - c.low;
  if (totalRange <= 0) return false;

  const body = Math.abs(c.close - c.open);
  const lowerWick = Math.min(c.open, c.close) - c.low;

  // Long lower wick: at least 40% of total candle range AND >= 1.5x the body
  const hasLongLowerWick =
    lowerWick / totalRange >= 0.4 && lowerWick >= body * 1.5;

  // Close in the upper half of the candle (buyers absorbed the selling)
  const closedStrong = c.close >= c.low + totalRange * 0.5;

  return hasLongLowerWick && closedStrong;
}

export function detectSupportRejection(
  candles: Candle[],
  cfg: Partial<RejectionConfig> = {},
): RejectionResult {
  const config: RejectionConfig = {
    minDropPct: cfg.minDropPct ?? DEFAULT_CONFIG.minDropPct,
    baseWindow: cfg.baseWindow ?? DEFAULT_CONFIG.baseWindow,
    priorWindow: cfg.priorWindow ?? DEFAULT_CONFIG.priorWindow,
    floorTolerancePct:
      cfg.floorTolerancePct ?? DEFAULT_CONFIG.floorTolerancePct,
  };

  const minRequired = config.priorWindow + config.baseWindow;

  if (candles.length < minRequired) {
    return {
      matched: false,
      stage: "none",
      supportLevel: null,
      dropFromHighPct: 0,
      retestCount: 0,
      reason: "Insufficient candle history",
    };
  }

  // Split into: [prior trend candles] + [recent base/reversal candles]
  const recent: Candle[] = candles.slice(-config.baseWindow);
  const prior: Candle[] = candles.slice(
    -(config.priorWindow + config.baseWindow),
    -config.baseWindow,
  );

  let floorCandle = recent[0];
  const latest = recent[recent.length - 1];

  if (!floorCandle || !latest) {
    return {
      matched: false,
      stage: "none",
      supportLevel: null,
      dropFromHighPct: 0,
      retestCount: 0,
      reason: "Insufficient recent candles",
    };
  }

  // 1. Find the floor ("Blue Line") in the recent window
  let floorIdx = 0;
  for (let i = 1; i < recent.length; i++) {
    const current = recent[i];
    if (current && current.low < floorCandle.low) {
      floorIdx = i;
      floorCandle = current;
    }
  }

  const supportLevel = floorCandle.low;
  const roundedSupport = Number(supportLevel.toFixed(2));

  // Ensure the floor wasn't just formed on the very last candle (need at least 1 follow-through candle)
  if (floorIdx === recent.length - 1) {
    return {
      matched: false,
      stage: "none",
      supportLevel: roundedSupport,
      dropFromHighPct: 0,
      retestCount: 0,
      reason: "New low made on latest candle; waiting for hold",
    };
  }

  // 2. Check Prior Downtrend (drop from peak to supportLevel)
  const priorPeak = Math.max(
    ...prior.map((c) => c.high),
    ...recent.slice(0, floorIdx + 1).map((c) => c.high),
  );
  const dropFromHighPct =
    priorPeak > 0 ? ((priorPeak - supportLevel) / priorPeak) * 100 : 0;

  if (dropFromHighPct < config.minDropPct) {
    return {
      matched: false,
      stage: "none",
      supportLevel: roundedSupport,
      dropFromHighPct: Number(dropFromHighPct.toFixed(2)),
      retestCount: 0,
      reason: `No significant prior downtrend (-${dropFromHighPct.toFixed(1)}%)`,
    };
  }

  // 3. Check for Rejection Wick near the floor & Count Retests
  const toleranceCeiling = supportLevel * (1 + config.floorTolerancePct / 100);
  let hasRejectionWick = false;
  let retestCount = 0;

  for (let i = floorIdx; i < recent.length; i++) {
    const c = recent[i];
    if (!c) continue;

    if (c.low <= toleranceCeiling) {
      retestCount++;
      if (isRejectionCandle(c)) {
        hasRejectionWick = true;
      }
    }
  }

  // 4. Floor Hold: No candle after the floor should CLOSE below support
  const afterFloor = recent.slice(floorIdx + 1);
  const brokeFloor = afterFloor.some((c) => c.close < supportLevel * 0.995);

  if (brokeFloor) {
    return {
      matched: false,
      stage: "none",
      supportLevel: roundedSupport,
      dropFromHighPct: Number(dropFromHighPct.toFixed(2)),
      retestCount,
      reason: "Support floor broken on a closing basis",
    };
  }

  // 5. Early Reversal Check (Higher Low + Bullish Momentum)
  const lastThree = recent.slice(-3);
  const recentLow = Math.min(...lastThree.map((c) => c.low));
  const formingHigherLow = recentLow > supportLevel;
  const pctAboveSupport =
    supportLevel > 0 ? ((latest.close - supportLevel) / supportLevel) * 100 : 0;

  // Must have either a clear rejection wick OR at least 2 floor tests holding cleanly
  if (!hasRejectionWick && retestCount < 2) {
    return {
      matched: false,
      stage: "none",
      supportLevel: roundedSupport,
      dropFromHighPct: Number(dropFromHighPct.toFixed(2)),
      retestCount,
      reason: "No clear rejection wick or multi-candle base",
    };
  }

  // Classify Stage
  let stage: RejectionResult["stage"] = "forming_base";
  if (pctAboveSupport > 15) {
    stage = "extended";
  } else if (formingHigherLow && pctAboveSupport >= 3) {
    stage = "just_reversed";
  }

  return {
    matched: true,
    stage,
    supportLevel: roundedSupport,
    dropFromHighPct: Number(dropFromHighPct.toFixed(2)),
    retestCount,
    reason: `Held ₹${roundedSupport.toFixed(2)} (${retestCount} tests, -${dropFromHighPct.toFixed(1)}% prior drop)`,
  };
}

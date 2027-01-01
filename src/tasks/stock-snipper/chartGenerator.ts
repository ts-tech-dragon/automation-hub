import type { BrowserContext } from "playwright";
import type { Candle } from "../nse-earnings/up-trend-finder/helpers/rejectionDetector.js";
import type { ChartDecisionSummary, SetupVerdict } from "./setupAnalyzer.js";

export interface ChartRenderInput {
  symbol: string;
  candles: Candle[];
  targetSupport: number;
  status: string;
  summary: ChartDecisionSummary;
}

const LIGHTWEIGHT_CHARTS_URL =
  "https://unpkg.com/lightweight-charts@5.4.0/dist/lightweight-charts.standalone.production.js";

let cachedChartScript: string | null = null;

async function getLightweightChartsScript(): Promise<string> {
  if (cachedChartScript) return cachedChartScript;
  const res = await fetch(LIGHTWEIGHT_CHARTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch lightweight-charts (${res.status})`);
  }
  cachedChartScript = await res.text();
  return cachedChartScript;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildWeeklyEmaPoints(
  chartData: { time: string; close: number }[],
  period = 20,
): { time: string; value: number }[] {
  if (chartData.length < period) return [];
  const points: { time: string; value: number }[] = [];

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += chartData[i]?.close ?? 0;
  }

  let ema = sum / period;
  const startItem = chartData[period - 1];
  if (startItem) {
    points.push({ time: startItem.time, value: Number(ema.toFixed(2)) });
  }

  const k = 2 / (period + 1);
  for (let i = period; i < chartData.length; i++) {
    const item = chartData[i];
    if (!item) continue;
    ema = item.close * k + ema * (1 - k);
    points.push({ time: item.time, value: Number(ema.toFixed(2)) });
  }

  return points;
}

const VERDICT_STYLE: Record<
  SetupVerdict,
  { bg: string; border: string; text: string }
> = {
  BUY_SETUP: {
    bg: "rgba(46, 213, 115, 0.16)",
    border: "#2ed573",
    text: "#2ed573",
  },
  WATCH_CLOSE: {
    bg: "rgba(255, 165, 2, 0.15)",
    border: "#ffa502",
    text: "#ffb732",
  },
  WAIT: {
    bg: "rgba(56, 189, 248, 0.12)",
    border: "#38bdf8",
    text: "#7dd3fc",
  },
  AVOID: {
    bg: "rgba(255, 71, 87, 0.14)",
    border: "#ff4757",
    text: "#ff6b78",
  },
};

export async function renderWeeklyChartBuffer(
  context: BrowserContext,
  input: ChartRenderInput,
): Promise<Buffer> {
  const seen = new Set<string>();
  const chartData = input.candles
    .map((c) => {
      const time = new Date(c.date).toISOString().slice(0, 10);
      return {
        time,
        open: Number(c.open.toFixed(2)),
        high: Number(c.high.toFixed(2)),
        low: Number(c.low.toFixed(2)),
        close: Number(c.close.toFixed(2)),
      };
    })
    .filter((c) => {
      if (
        seen.has(c.time) ||
        !Number.isFinite(c.open) ||
        !Number.isFinite(c.high) ||
        !Number.isFinite(c.low) ||
        !Number.isFinite(c.close)
      ) {
        return false;
      }
      seen.add(c.time);
      return true;
    })
    .sort((a, b) => a.time.localeCompare(b.time));

  const latestCandle = chartData[chartData.length - 1];
  if (!latestCandle) {
    throw new Error(`No valid weekly candles to render for ${input.symbol}`);
  }

  const ema20Points = buildWeeklyEmaPoints(chartData, 20);
  const { summary } = input;
  const vStyle = VERDICT_STYLE[summary.verdict];
  const latestClose = latestCandle.close;

  const distStr = `${summary.distToFloorPct >= 0 ? "+" : ""}${summary.distToFloorPct.toFixed(1)}%`;
  const rsiStr =
    summary.rsi14 !== null
      ? `${summary.rsi14}${summary.rsiRising ? " ↑" : " ↓"}`
      : "N/A";
  const volStr =
    summary.volumeRatio !== null ? `${summary.volumeRatio}x` : "N/A";
  const rrStr = summary.riskReward !== null ? `1:${summary.riskReward}` : "N/A";
  const emaStr =
    summary.ema20Weekly !== null
      ? `₹${summary.ema20Weekly} (${summary.aboveWeeklyEma ? "Above" : "Below"})`
      : "N/A";

  const chartLibScript = await getLightweightChartsScript();
  const page = await context.newPage();

  try {
    page.on("pageerror", (err) => {
      console.error(`Chart page error (${input.symbol}):`, err.message);
    });

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      width: 960px;
      height: 640px;
      background: #131722;
      color: #d1d4dc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .topbar {
      height: 52px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 0 20px;
      border-bottom: 1px solid #2a2e39;
      background: #181c27;
      flex-shrink: 0;
    }
    .title {
      font-size: 18px;
      font-weight: 700;
      color: #ffffff;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .tf-badge {
      font-size: 11px;
      background: #2962ff;
      color: #fff;
      padding: 2px 7px;
      border-radius: 4px;
      font-weight: 700;
    }
    .ema-legend {
      font-size: 11px;
      color: #f59e0b;
      font-weight: 600;
      margin-left: 6px;
    }
    .meta {
      font-size: 13.5px;
      font-weight: 600;
      color: #94a3b8;
      display: flex;
      gap: 16px;
    }
    .meta span strong { color: #ffffff; }
    .support-val { color: #38bdf8 !important; }
    #chart {
      width: 960px;
      height: 470px;
      flex-shrink: 0;
    }
    .summary-panel {
      height: 118px;
      background: #161b26;
      border-top: 2px solid ${vStyle.border};
      padding: 12px 20px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      flex-shrink: 0;
    }
    .summary-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .verdict-group {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .verdict-pill {
      background: ${vStyle.bg};
      border: 1.5px solid ${vStyle.border};
      color: ${vStyle.text};
      font-size: 13px;
      font-weight: 800;
      letter-spacing: 0.4px;
      padding: 4px 12px;
      border-radius: 4px;
      white-space: nowrap;
    }
    .score-pill {
      font-size: 12.5px;
      font-weight: 700;
      color: #e2e8f0;
      background: #232a3a;
      border: 1px solid #334155;
      padding: 4px 10px;
      border-radius: 4px;
      white-space: nowrap;
    }
    .metrics-strip {
      display: flex;
      gap: 10px;
      align-items: center;
      flex-wrap: nowrap;
    }
    .m-item {
      background: #1e2533;
      border: 1px solid #2e374a;
      border-radius: 4px;
      padding: 4px 9px;
      font-size: 11.5px;
      color: #94a3b8;
      white-space: nowrap;
    }
    .m-item strong {
      color: #f8fafc;
      margin-left: 4px;
    }
    .summary-line {
      font-size: 13px;
      color: #cbd5e1;
      line-height: 1.35;
      border-left: 3px solid ${vStyle.border};
      padding-left: 10px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .summary-footnote {
      font-size: 10.5px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
    }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="title">
      <span>${escapeHtml(input.symbol)}</span>
      <span class="tf-badge">1W</span>
      ${ema20Points.length >= 2 ? `<span class="ema-legend">— 20W EMA</span>` : ""}
    </div>
    <div class="meta">
      <span>LTP: <strong>₹${latestClose}</strong></span>
      <span>Floor: <strong class="support-val">₹${input.targetSupport}</strong></span>
      <span>Status: <strong>${escapeHtml(input.status)}</strong></span>
    </div>
  </div>

  <div id="chart"></div>

  <div class="summary-panel">
    <div class="summary-top">
      <div class="verdict-group">
        <span class="verdict-pill">${escapeHtml(summary.verdictLabel)}</span>
        <span class="score-pill">Score: ${summary.score}/100</span>
      </div>
      <div class="metrics-strip">
        <span class="m-item">Dist<strong>${escapeHtml(distStr)}</strong></span>
        <span class="m-item">RSI(14)<strong>${escapeHtml(rsiStr)}</strong></span>
        <span class="m-item">Vol<strong>${escapeHtml(volStr)}</strong></span>
        <span class="m-item">R:R<strong>${escapeHtml(rrStr)}</strong></span>
        <span class="m-item">20W EMA<strong>${escapeHtml(emaStr)}</strong></span>
      </div>
    </div>
    <div class="summary-line">${escapeHtml(summary.summaryText)}</div>
    <div class="summary-footnote">
      <span>Signal from Yahoo Finance OHLCV (1D + 1W) • Stop ref: 3% below floor</span>
      <span>12W High: ${summary.resistance12W !== null ? `₹${summary.resistance12W}` : "N/A"}</span>
    </div>
  </div>
</body>
</html>`;

    await page.setViewportSize({ width: 960, height: 640 });
    await page.setContent(html, { waitUntil: "domcontentloaded" });

    await page.addScriptTag({ content: chartLibScript });
    await page.addScriptTag({
      content: `
        (function () {
          const LWC = window.LightweightCharts;
          if (!LWC) throw new Error("LightweightCharts missing on window");

          const container = document.getElementById("chart");
          if (!container) throw new Error("#chart container not found");

          const chart = LWC.createChart(container, {
            width: 960,
            height: 470,
            layout: {
              background: { type: "solid", color: "#131722" },
              textColor: "#d1d4dc",
            },
            grid: {
              vertLines: { color: "rgba(42, 46, 57, 0.5)" },
              horzLines: { color: "rgba(42, 46, 57, 0.5)" },
            },
            rightPriceScale: { borderColor: "#2a2e39" },
            timeScale: {
              borderColor: "#2a2e39",
              rightOffset: 4,
            },
          });

          const candleSeries = chart.addSeries(LWC.CandlestickSeries, {
            upColor: "#26a69a",
            downColor: "#ef5350",
            borderVisible: false,
            wickUpColor: "#26a69a",
            wickDownColor: "#ef5350",
          });

          candleSeries.setData(${JSON.stringify(chartData)});

          ${
            ema20Points.length >= 2
              ? `
          const emaSeries = chart.addSeries(LWC.LineSeries, {
            color: "#f59e0b",
            lineWidth: 2,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          emaSeries.setData(${JSON.stringify(ema20Points)});
          `
              : ""
          }

          candleSeries.createPriceLine({
            price: ${Number(input.targetSupport)},
            color: "#38bdf8",
            lineWidth: 2,
            lineStyle: 2,
            axisLabelVisible: true,
            title: "SUPPORT",
          });

          chart.timeScale().fitContent();
        })();
      `,
    });

    await page.waitForSelector("#chart canvas", { timeout: 5000 });
    await page.evaluate(
      "new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))",
    );

    const buffer = await page.locator("body").screenshot({
      type: "png",
      animations: "disabled",
    });

    return Buffer.from(buffer);
  } finally {
    await page.close().catch(() => {});
  }
}

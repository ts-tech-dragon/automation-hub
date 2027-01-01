import type { Page } from "playwright";
import type { Candle } from "../nse-earnings/up-trend-finder/helpers/rejectionDetector.js";

export interface ChartRenderInput {
  symbol: string;
  candles: Candle[];
  targetSupport: number;
  status: string;
}

export async function renderWeeklyChartBuffer(
  page: Page,
  input: ChartRenderInput,
): Promise<Buffer> {
  // Format candles for Lightweight Charts (YYYY-MM-DD, sorted & deduplicated)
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
      if (seen.has(c.time)) return false;
      seen.add(c.time);
      return true;
    })
    .sort((a, b) => a.time.localeCompare(b.time));

  const latestClose = chartData[chartData.length - 1]?.close ?? 0;

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <script src="https://unpkg.com/lightweight-charts@5.4.0/dist/lightweight-charts.standalone.production.js"></script>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      width: 960px;
      height: 540px;
      background: #131722;
      color: #d1d4dc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    .topbar {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 12px 20px;
      border-bottom: 1px solid #2a2e39;
      background: #181c27;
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
      font-size: 12px;
      background: #2962ff;
      color: #fff;
      padding: 2px 8px;
      border-radius: 4px;
      font-weight: 700;
    }
    .meta {
      font-size: 14px;
      font-weight: 600;
      color: #94a3b8;
      display: flex;
      gap: 16px;
    }
    .meta span strong { color: #ffffff; }
    .support-val { color: #38bdf8 !important; }
    #chart {
      flex: 1;
      width: 100%;
    }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="title">
      <span>${input.symbol}</span>
      <span class="tf-badge">1W</span>
    </div>
    <div class="meta">
      <span>LTP: <strong>₹${latestClose}</strong></span>
      <span>Floor: <strong class="support-val">₹${input.targetSupport}</strong></span>
      <span>Status: <strong>${input.status}</strong></span>
    </div>
  </div>
  <div id="chart"></div>

  <script>
    const container = document.getElementById("chart");
    const chart = LightweightCharts.createChart(container, {
      width: 960,
      height: 488,
      layout: {
        background: { type: "solid", color: "#131722" },
        textColor: "#d1d4dc",
      },
      grid: {
        vertLines: { color: "rgba(42, 46, 57, 0.5)" },
        horzLines: { color: "rgba(42, 46, 57, 0.5)" },
      },
      rightPriceScale: { borderColor: "#2a2e39" },
      timeScale: { borderColor: "#2a2e39",rightOffset: 4, },
    });

    const candleSeries = chart.addSeries(LightweightCharts.CandlestickSeries, {
      upColor: "#26a69a",
      downColor: "#ef5350",
      borderVisible: false,
      wickUpColor: "#26a69a",
      wickDownColor: "#ef5350",
    });

    candleSeries.setData(${JSON.stringify(chartData)});

    // Draw your "Blue Line" support floor
    candleSeries.createPriceLine({
      price: ${input.targetSupport},
      color: "#38bdf8",
      lineWidth: 2,
      lineStyle: 2, // Dashed
      axisLabelVisible: true,
      title: "SUPPORT",
    });

    chart.timeScale().fitContent();
  </script>
</body>
</html>`;

  await page.setViewportSize({ width: 960, height: 540 });
  await page.setContent(html, { waitUntil: "networkidle" });
  const buffer = await page.locator("body").screenshot({ type: "png" });
  return Buffer.from(buffer);
}

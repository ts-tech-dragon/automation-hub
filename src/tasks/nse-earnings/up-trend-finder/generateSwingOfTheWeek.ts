import { ObjectId } from "mongodb";
import { TSFINNEWS_ICONS } from "../../../../lib/constants/index.js";
import { getFormattedDateInIST } from "../../../../lib/helpers/day.js";
import { uploadBufferToImgBB } from "../../../core/imgbb.js";
import { scrapperBrowser } from "../../../core/scrapper/index.js";

export type RejectionStage =
  | "forming_base"
  | "just_reversed"
  | "extended"
  | "none";

export interface IUpTrendDbDoc {
  _id?: ObjectId | string;
  symbol: string; // e.g., "NSE:POLICYBZR"
  date: Date | string; // e.g., 2026-11-15T00:00:00.000Z
  name: string; // e.g., "PB Fintech Ltd"
  price: number; // e.g., 1105
  todayChange: number; // e.g., 6.21
  weekChange: number; // e.g., 14.41
  pattern?: string | null;
  stage?: RejectionStage;
  supportLevel?: number | null;
  analysisReason?: string | null;
}

const STAGE_PRIORITY: Record<RejectionStage, number> = {
  just_reversed: 1,
  forming_base: 2,
  extended: 3,
  none: 4,
};

const STAGE_META: Record<
  RejectionStage,
  { label: string; shortLabel: string; cssClass: string }
> = {
  just_reversed: {
    label: "★ REVERSAL",
    shortLabel: "★ REV",
    cssClass: "stage-reversed",
  },
  forming_base: {
    label: "◆ BASE HOLD",
    shortLabel: "◆ BASE",
    cssClass: "stage-base",
  },
  extended: {
    label: "↗ EXTENDED",
    shortLabel: "↗ EXT",
    cssClass: "stage-extended",
  },
  none: {
    label: "",
    shortLabel: "",
    cssClass: "stage-none",
  },
};

export async function generateSwingOfTheWeekImage(
  swingData: IUpTrendDbDoc[],
  options: { prioritizePatterns?: boolean } = { prioritizePatterns: true },
) {
  if (!swingData || swingData.length === 0) {
    console.warn("⚠️ No swing data provided to generateSwingOfTheWeekImage.");
    return "";
  }

  const { page, context, browser } = await scrapperBrowser();

  try {
    const todayDate = getFormattedDateInIST("DD MMM YYYY", 0);
    const prioritizePatterns = options.prioritizePatterns ?? true;

    // Sort by setup priority first (if enabled), then by weekChange descending
    const stocks = [...swingData]
      .sort((a, b) => {
        if (prioritizePatterns) {
          const stageA = STAGE_PRIORITY[a.stage ?? "none"];
          const stageB = STAGE_PRIORITY[b.stage ?? "none"];
          if (stageA !== stageB) return stageA - stageB;
        }
        return Number(b.weekChange) - Number(a.weekChange);
      })
      .slice(0, 50);

    const count = stocks.length;

    // Stage counts for the header legend
    const stageCounts = stocks.reduce(
      (acc, s) => {
        const st = s.stage ?? "none";
        acc[st] = (acc[st] ?? 0) + 1;
        return acc;
      },
      { just_reversed: 0, forming_base: 0, extended: 0, none: 0 } as Record<
        RejectionStage,
        number
      >,
    );

    // Dynamic Layout Scaling Engine (1 to 50 items)
    const getLayoutConfig = (total: number) => {
      if (total <= 10) {
        return {
          cols: 2,
          gridGap: "16px 32px",
          cardPadding: "0 20px",
          rankSize: "40px",
          rankFont: "14px",
          symbolFont: "20px",
          nameFont: "12.5px",
          nameMaxW: "215px",
          weekFont: "21px",
          subMetricFont: "12px",
          badgeFont: "10px",
          borderWidth: "2px",
          showCompanyName: true,
          showSupportText: true,
          useShortBadge: false,
        };
      }
      if (total <= 20) {
        return {
          cols: 2,
          gridGap: "10px 24px",
          cardPadding: "0 15px",
          rankSize: "32px",
          rankFont: "12px",
          symbolFont: "16.5px",
          nameFont: "11px",
          nameMaxW: "195px",
          weekFont: "17.5px",
          subMetricFont: "10.5px",
          badgeFont: "9.5px",
          borderWidth: "1.5px",
          showCompanyName: true,
          showSupportText: true,
          useShortBadge: false,
        };
      }
      if (total <= 36) {
        return {
          cols: 3,
          gridGap: "8px 14px",
          cardPadding: "0 11px",
          rankSize: "26px",
          rankFont: "10.5px",
          symbolFont: "13.5px",
          nameFont: "9.5px",
          nameMaxW: "110px",
          weekFont: "14.5px",
          subMetricFont: "9.5px",
          badgeFont: "8.5px",
          borderWidth: "1.5px",
          showCompanyName: true,
          showSupportText: false,
          useShortBadge: true,
        };
      }
      // 37 to 50 stocks (4 columns x up to 13 rows)
      return {
        cols: 4,
        gridGap: "7px 10px",
        cardPadding: "0 9px",
        rankSize: "22px",
        rankFont: "9.5px",
        symbolFont: "12px",
        nameFont: "9px",
        nameMaxW: "85px",
        weekFont: "13px",
        subMetricFont: "9px",
        badgeFont: "8px",
        borderWidth: "1.5px",
        showCompanyName: false,
        showSupportText: false,
        useShortBadge: true,
      };
    };

    const cfg = getLayoutConfig(count);

    const renderCard = (stock: IUpTrendDbDoc, index: number) => {
      const rank = String(index + 1).padStart(2, "0");
      const cleanSymbol = stock.symbol.replace(/^(NSE|BOM):\s*/i, "").trim();
      const cleanName = stock.name.replace(/\b(Limited|Ltd\.?)\b/gi, "").trim();

      const stage: RejectionStage = stock.stage ?? "none";
      const meta = STAGE_META[stage];
      const badgeLabel = cfg.useShortBadge ? meta.shortLabel : meta.label;

      const formattedPrice = Number(stock.price).toLocaleString("en-IN", {
        minimumFractionDigits: count > 30 ? 0 : 2,
        maximumFractionDigits: 2,
      });

      const formattedSupport =
        stock.supportLevel != null
          ? Number(stock.supportLevel).toLocaleString("en-IN", {
              maximumFractionDigits: 1,
            })
          : null;

      const weekPct = Number(stock.weekChange).toFixed(2);
      const todayPct = Number(stock.todayChange).toFixed(2);

      return `
        <div class="card ${meta.cssClass}">
          <div class="card-left">
            <div class="rank-badge">#${rank}</div>
            <div class="meta-details">
              <div class="symbol-row">
                <span class="symbol">${cleanSymbol}</span>
                ${
                  badgeLabel
                    ? `<span class="stage-pill">${badgeLabel}</span>`
                    : ""
                }
              </div>
              <div class="sub-info-row">
                ${
                  cfg.showCompanyName
                    ? `<span class="company-name">${cleanName}</span>`
                    : `<span class="company-price-inline">₹${formattedPrice}</span>`
                }
                ${
                  cfg.showSupportText && stage !== "none" && formattedSupport
                    ? `<span class="support-tag">SUP ₹${formattedSupport}</span>`
                    : ""
                }
              </div>
            </div>
          </div>
          <div class="card-right">
            <div class="metrics-week">
              <span>+${weekPct}%</span>
              <span class="week-tag">1W</span>
            </div>
            <div class="metrics-sub">
              <span class="today-pill">1D: +${todayPct}%</span>
              ${
                cfg.showCompanyName
                  ? `<span class="metrics-price">₹${formattedPrice}</span>`
                  : ""
              }
            </div>
          </div>
        </div>
      `;
    };

    const htmlContent = `<!DOCTYPE html>
<html>
<head>
  <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600;700;800&display=swap" rel="stylesheet">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }

    body {
      background-color: #1b1f21;
      background-image:
        radial-gradient(circle at 50% 50%, rgba(46, 213, 115, 0.05) 0%, transparent 70%);
      font-family: 'Outfit', sans-serif;
      width: 1080px;
      height: 1080px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 44px 52px;
      color: #ffffff;
      position: relative;
      overflow: hidden;
    }

    /* HEADER */
    .header {
      width: 100%;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      border-bottom: 1.5px solid rgba(255, 255, 255, 0.14);
      padding-bottom: 16px;
      flex-shrink: 0;
    }
    .header .title-main {
      font-size: 36px;
      font-weight: 800;
      color: #ffffff;
      letter-spacing: -0.5px;
    }
    .header .title-sub {
      font-size: 14.5px;
      font-weight: 400;
      color: rgba(255, 255, 255, 0.65);
      margin-top: 4px;
    }
    .header .date-badge {
      background: rgba(46, 213, 115, 0.08);
      border: 1.5px solid #2ed573;
      padding: 8px 18px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 14px;
      color: #ffffff;
      font-weight: 700;
      letter-spacing: 0.5px;
      text-transform: uppercase;
    }

    /* SUBHEADER + LEGEND */
    .section-header {
      width: 100%;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-top: 14px;
      padding-bottom: 10px;
      border-bottom: 1.5px solid rgba(46, 213, 115, 0.65);
      flex-shrink: 0;
    }
    .legend-bar {
      display: flex;
      align-items: center;
      gap: 14px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 11.5px;
      font-weight: 700;
    }
    .legend-item {
      display: flex;
      align-items: center;
      gap: 6px;
    }
    .dot {
      width: 9px;
      height: 9px;
      display: inline-block;
    }
    .dot-rev { background-color: #2ed573; }
    .dot-base { background-color: #ffa502; }
    .dot-ext { background-color: #38bdf8; }
    .dot-none { background-color: rgba(255, 255, 255, 0.28); }

    .legend-rev { color: #2ed573; }
    .legend-base { color: #ffa502; }
    .legend-ext { color: #38bdf8; }
    .legend-none { color: rgba(255, 255, 255, 0.55); }

    .section-subtitle {
      font-family: 'JetBrains Mono', monospace;
      font-size: 11.5px;
      color: rgba(255, 255, 255, 0.72);
      font-weight: 600;
    }

    /* DYNAMIC AUTO-SHRINKING GRID */
    .grid-container {
      display: grid;
      grid-template-columns: repeat(${cfg.cols}, 1fr);
      grid-auto-rows: 1fr;
      gap: ${cfg.gridGap};
      width: 100%;
      flex: 1;
      margin: 16px 0;
      min-height: 0;
    }

    .card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: ${cfg.cardPadding};
      border-width: ${cfg.borderWidth};
      border-style: solid;
      min-height: 0;
      overflow: hidden;
    }

    /* STAGE 1: JUST REVERSED (PRIMARY FOCUS) */
    .stage-reversed {
      background-color: rgba(46, 213, 115, 0.14);
      border-color: #2ed573;
      box-shadow: inset 4px 0 0 #2ed573;
    }
    .stage-reversed .rank-badge {
      background: rgba(46, 213, 115, 0.24);
      border: 1px solid #2ed573;
      color: #ffffff;
    }
    .stage-reversed .stage-pill {
      background: #2ed573;
      color: #111615;
    }
    .stage-reversed .support-tag {
      color: #7bed9f;
    }

    /* STAGE 2: FORMING BASE (EARLY RADAR) */
    .stage-base {
      background-color: rgba(255, 165, 2, 0.11);
      border-color: #ffa502;
      box-shadow: inset 4px 0 0 #ffa502;
    }
    .stage-base .rank-badge {
      background: rgba(255, 165, 2, 0.22);
      border: 1px solid #ffa502;
      color: #ffe2a8;
    }
    .stage-base .stage-pill {
      background: #ffa502;
      color: #1b160d;
    }
    .stage-base .support-tag {
      color: #ffc864;
    }

    /* STAGE 3: EXTENDED (ALREADY MOVED) */
    .stage-extended {
      background-color: rgba(56, 189, 248, 0.09);
      border-color: rgba(56, 189, 248, 0.8);
      box-shadow: inset 4px 0 0 #38bdf8;
    }
    .stage-extended .rank-badge {
      background: rgba(56, 189, 248, 0.18);
      border: 1px solid rgba(56, 189, 248, 0.8);
      color: #bae6fd;
    }
    .stage-extended .stage-pill {
      background: rgba(56, 189, 248, 0.22);
      border: 1px solid #38bdf8;
      color: #7dd3fc;
    }
    .stage-extended .support-tag {
      color: #7dd3fc;
    }

    /* STAGE 4: NONE (STANDARD MOMENTUM - MUTED SO SETUPS POP) */
    .stage-none {
      background-color: rgba(255, 255, 255, 0.035);
      border-color: rgba(255, 255, 255, 0.16);
    }
    .stage-none .rank-badge {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.2);
      color: rgba(255, 255, 255, 0.72);
    }
    .stage-none .symbol {
      color: rgba(255, 255, 255, 0.85);
    }
    .stage-none .week-tag {
      background: rgba(46, 213, 115, 0.35);
      color: #d9ffe8;
    }

    .card-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
      flex: 1;
    }

    .rank-badge {
      width: ${cfg.rankSize};
      height: ${cfg.rankSize};
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: 'JetBrains Mono', monospace;
      font-size: ${cfg.rankFont};
      font-weight: 800;
      flex-shrink: 0;
    }

    .meta-details {
      display: flex;
      flex-direction: column;
      gap: 3px;
      min-width: 0;
      flex: 1;
    }

    .symbol-row {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
    }

    .symbol {
      font-family: 'JetBrains Mono', monospace;
      font-size: ${cfg.symbolFont};
      font-weight: 800;
      color: #ffffff;
      letter-spacing: -0.3px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .stage-pill {
      font-family: 'JetBrains Mono', monospace;
      font-size: ${cfg.badgeFont};
      font-weight: 800;
      padding: 1.5px 5px;
      letter-spacing: 0.3px;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .sub-info-row {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
    }

    .company-name {
      font-size: ${cfg.nameFont};
      font-weight: 400;
      color: rgba(255, 255, 255, 0.78);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: ${cfg.nameMaxW};
    }

    .support-tag {
      font-family: 'JetBrains Mono', monospace;
      font-size: ${cfg.badgeFont};
      font-weight: 700;
      white-space: nowrap;
      flex-shrink: 0;
    }

    .company-price-inline {
      font-family: 'JetBrains Mono', monospace;
      font-size: ${cfg.subMetricFont};
      color: rgba(255, 255, 255, 0.75);
      font-weight: 500;
    }

    .card-right {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 2px;
      flex-shrink: 0;
      margin-left: 6px;
    }

    .metrics-week {
      font-family: 'JetBrains Mono', monospace;
      font-size: ${cfg.weekFont};
      font-weight: 800;
      color: #ffffff;
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .week-tag {
      font-size: ${cfg.subMetricFont};
      background: #2ed573;
      color: #141819;
      padding: 1px 4px;
      font-weight: 800;
    }

    .metrics-sub {
      display: flex;
      align-items: center;
      gap: 6px;
      font-family: 'JetBrains Mono', monospace;
      font-size: ${cfg.subMetricFont};
    }

    .today-pill {
      color: #2ed573;
      font-weight: 700;
    }

    .metrics-price {
      color: rgba(255, 255, 255, 0.85);
      font-weight: 500;
    }

    /* FOOTER */
    .footer {
      width: 100%;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-top: 1.5px solid rgba(255, 255, 255, 0.14);
      padding-top: 16px;
      flex-shrink: 0;
    }
    .social-block {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 15px;
      font-weight: 600;
      color: #ffffff;
    }
    .social-icons { display: flex; gap: 10px; }
    .social-icons img { width: 19px; height: 19px; filter: brightness(0) invert(1); opacity: 0.9; }
    .disclaimer {
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
      color: rgba(255, 255, 255, 0.65);
      text-transform: uppercase;
      letter-spacing: 0.5px;
      font-weight: 600;
    }
  </style>
</head>
<body>

  <!-- HEADER -->
  <div class="header">
    <div>
      <div class="title-main">Weekly Swing Watchlist</div>
      <div class="title-sub">NSE Support Rejection Setups & Multi-Day Momentum Leaders</div>
    </div>
    <div class="date-badge">${todayDate}</div>
  </div>

  <!-- SUBHEADER + STAGE LEGEND -->
  <div class="section-header">
    <div class="legend-bar">
      <span class="legend-item legend-rev"><span class="dot dot-rev"></span>REVERSAL (${stageCounts.just_reversed})</span>
      <span class="legend-item legend-base"><span class="dot dot-base"></span>BASE (${stageCounts.forming_base})</span>
      <span class="legend-item legend-ext"><span class="dot dot-ext"></span>EXTENDED (${stageCounts.extended})</span>
      <span class="legend-item legend-none"><span class="dot dot-none"></span>TREND (${stageCounts.none})</span>
    </div>
    <div class="section-subtitle">${String(count).padStart(2, "0")} STOCKS | ${prioritizePatterns ? "SORTED BY SETUP" : "SORTED BY 1W %"}</div>
  </div>

  <!-- AUTO-SCALING GRID -->
  <div class="grid-container">
    ${stocks.map((stock, idx) => renderCard(stock, idx)).join("")}
  </div>

  <!-- FOOTER -->
  <div class="footer">
    <div class="social-block">
      <div class="social-icons">
        <img src="data:image/png;base64,${TSFINNEWS_ICONS.instagram}" />
        <img src="data:image/png;base64,${TSFINNEWS_ICONS.threads}" />
        <img src="data:image/png;base64,${TSFINNEWS_ICONS.facebook}" />
        <img src="data:image/png;base64,${TSFINNEWS_ICONS.x}" />
      </div>
      @tsfinnews
    </div>
    <div class="disclaimer">
      1D & 1W > 0% | SUP = REJECTION FLOOR | MCAP ≥ ₹10,000 CR
    </div>
  </div>

</body>
</html>`;

    await page.setContent(htmlContent);
    const container = await page.locator("body");
    const imageBuffer = await container.screenshot({
      type: "jpeg",
      animations: "disabled",
      quality: 100,
    });

    console.log(
      `📸 Weekly Swing Watchlist (${count} stocks | ${stageCounts.just_reversed} reversals, ${stageCounts.forming_base} bases) captured.`,
    );
    const imageUrl = await uploadBufferToImgBB(imageBuffer);
    console.log(`🔗 Production Swing Image Ready: ${imageUrl}`);

    return imageUrl;
  } catch (error) {
    console.error(
      "generateUpTrendImage processing error: ",
      (error as Error).message,
    );
    return "";
  } finally {
    await page?.close().catch(() => {});
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
  }
}

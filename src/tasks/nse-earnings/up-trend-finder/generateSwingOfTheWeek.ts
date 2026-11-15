import { ObjectId } from "mongodb";
import { TSFINNEWS_ICONS } from "../../../../lib/constants/index.js";
import { getFormattedDateInIST } from "../../../../lib/helpers/day.js";
import { uploadBufferToImgBB } from "../../../core/imgbb.js";
import { scrapperBrowser } from "../../../core/scrapper/index.js";

export interface IUpTrendDbDoc {
  _id?: ObjectId | string;
  symbol: string; // e.g., "NSE:POLICYBZR"
  date: Date | string; // e.g., 2026-11-15T00:00:00.000Z
  name: string; // e.g., "PB Fintech Ltd"
  price: number; // e.g., 1105
  todayChange: number; // e.g., 6.21
  weekChange: number; // e.g., 14.41
}

export async function generateSwingOfTheWeekImage(swingData: IUpTrendDbDoc[]) {
  if (!swingData || swingData.length === 0) {
    console.warn("⚠️ No swing data provided to generateSwingOfTheWeekImage.");
    return "";
  }

  const { page, context, browser } = await scrapperBrowser();

  try {
    const todayDate = getFormattedDateInIST("DD MMM YYYY", 0);

    // Cap at 50 max (10 * 5 days) and sort by weekChange descending
    const stocks = [...swingData]
      .sort((a, b) => Number(b.weekChange) - Number(a.weekChange))
      .slice(0, 50);

    const count = stocks.length;

    // Dynamic Layout Scaling Engine (1 to 50 items)
    const getLayoutConfig = (total: number) => {
      if (total <= 10) {
        return {
          cols: 2,
          gridGap: "16px 32px",
          cardPadding: "0 22px",
          rankSize: "40px",
          rankFont: "14px",
          symbolFont: "21px",
          nameFont: "13px",
          nameMaxW: "200px",
          weekFont: "22px",
          subMetricFont: "12px",
          borderWidth: "2px",
          showCompanyName: true,
        };
      }
      if (total <= 20) {
        return {
          cols: 2,
          gridGap: "10px 24px",
          cardPadding: "0 16px",
          rankSize: "32px",
          rankFont: "12px",
          symbolFont: "17px",
          nameFont: "11.5px",
          nameMaxW: "190px",
          weekFont: "18px",
          subMetricFont: "11px",
          borderWidth: "1.5px",
          showCompanyName: true,
        };
      }
      if (total <= 36) {
        return {
          cols: 3,
          gridGap: "8px 14px",
          cardPadding: "0 12px",
          rankSize: "26px",
          rankFont: "10.5px",
          symbolFont: "14px",
          nameFont: "10px",
          nameMaxW: "110px",
          weekFont: "15px",
          subMetricFont: "10px",
          borderWidth: "1.5px",
          showCompanyName: true,
        };
      }
      // 37 to 50 stocks (4 columns x up to 13 rows)
      return {
        cols: 4,
        gridGap: "7px 10px",
        cardPadding: "0 10px",
        rankSize: "22px",
        rankFont: "9.5px",
        symbolFont: "12.5px",
        nameFont: "9px",
        nameMaxW: "85px",
        weekFont: "13.5px",
        subMetricFont: "9.5px",
        borderWidth: "1px",
        showCompanyName: false, // Hides full name on 37-50 density to keep price & % ultra-readable
      };
    };

    const cfg = getLayoutConfig(count);

    const renderCard = (stock: IUpTrendDbDoc, index: number) => {
      const rank = String(index + 1).padStart(2, "0");
      const cleanSymbol = stock.symbol.replace(/^NSE:\s*/i, "").trim();
      const cleanName = stock.name.replace(/\b(Limited|Ltd\.?)\b/gi, "").trim();

      const formattedPrice = Number(stock.price).toLocaleString("en-IN", {
        minimumFractionDigits: count > 30 ? 0 : 2,
        maximumFractionDigits: 2,
      });

      const weekPct = Number(stock.weekChange).toFixed(2);
      const todayPct = Number(stock.todayChange).toFixed(2);

      return `
        <div class="card">
          <div class="card-left">
            <div class="rank-badge">#${rank}</div>
            <div class="meta-details">
              <span class="symbol">${cleanSymbol}</span>
              ${
                cfg.showCompanyName
                  ? `<span class="company-name">${cleanName}</span>`
                  : `<span class="company-price-inline">₹${formattedPrice}</span>`
              }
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
      background-color: #202426;
      background-image: 
        radial-gradient(circle at 50% 50%, rgba(46, 213, 115, 0.05) 0%, transparent 70%);
      font-family: 'Outfit', sans-serif;
      width: 1080px;
      height: 1080px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 46px 55px;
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
      padding-bottom: 18px;
      flex-shrink: 0;
    }
    .header .title-main {
      font-size: 38px;
      font-weight: 800;
      color: #ffffff;
      letter-spacing: -0.5px;
    }
    .header .title-sub {
      font-size: 15px;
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

    /* SUBHEADER */
    .section-header {
      width: 100%;
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-top: 16px;
      padding-bottom: 10px;
      border-bottom: 1.5px solid #2ed573;
      flex-shrink: 0;
    }
    .section-title {
      font-size: 18px;
      font-weight: 700;
      color: #ffffff;
      letter-spacing: 0.5px;
      text-transform: uppercase;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .green-dot {
      width: 10px;
      height: 10px;
      background-color: #2ed573;
      display: inline-block;
    }
    .section-subtitle {
      font-family: 'JetBrains Mono', monospace;
      font-size: 12.5px;
      color: rgba(255, 255, 255, 0.75);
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
      margin: 18px 0;
      min-height: 0; /* Critical for flex child grid shrinking */
    }

    .card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: ${cfg.cardPadding};
      background-color: rgba(46, 213, 115, 0.10);
      border: ${cfg.borderWidth} solid #2ed573;
      min-height: 0;
      overflow: hidden;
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
      color: #ffffff;
      background: rgba(46, 213, 115, 0.18);
      border: 1px solid #2ed573;
      flex-shrink: 0;
    }

    .meta-details {
      display: flex;
      flex-direction: column;
      gap: 2px;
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

    .company-name {
      font-size: ${cfg.nameFont};
      font-weight: 400;
      color: rgba(255, 255, 255, 0.85);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: ${cfg.nameMaxW};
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
      padding-top: 18px;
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
      font-size: 11.5px;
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
      <div class="title-sub">NSE Multi-Day Uptrend & Momentum Leaders (1D & 1W Positive)</div>
    </div>
    <div class="date-badge">${todayDate}</div>
  </div>

  <!-- SUBHEADER -->
  <div class="section-header">
    <div class="section-title">
      <span class="green-dot"></span>
      <span>Active Positive Trend Stocks</span>
    </div>
    <div class="section-subtitle">TRACKING ${String(count).padStart(2, "0")} STOCKS | SORTED BY 1W %</div>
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
      Both 1D & 1W Change > 0% | Minimum Market Cap: ₹10,000 CR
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

    console.log(`📸 Weekly Swing Watchlist (${count} stocks) layout captured.`);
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

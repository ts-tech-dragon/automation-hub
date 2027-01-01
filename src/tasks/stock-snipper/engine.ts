import "dotenv/config";
import type { Db } from "mongodb";
import { ENV_VARS } from "../../../lib/constants/index.js";
import {
  fetchNewDiscordMessages,
  reactToDiscordMessage,
  sendDiscordSniperEmbed,
  sendErrorToDiscord,
} from "../../core/notifier/discord.js"; // <-- adjust to your existing Discord file path
import connectDB, { closeDB } from "../../db/index.js";
import {
  autoDetectSupportFloor,
  evaluateSniperTarget,
  fetchRecentDailyCandles,
  normalizeToYahooSymbol,
  toTradingViewSymbol,
  type SniperStatus,
} from "./sniperEvaluator.js";
import { scrapperBrowser } from "../../core/scrapper/index.js";
import { renderWeeklyChartBuffer } from "./chartGenerator.js";
import { fetchWeeklyCandles } from "./sniperEvaluator.js";
import { analyzeStockSetup, type SetupVerdict } from "./setupAnalyzer.js";

const VERDICT_COLORS: Record<SetupVerdict, number> = {
  BUY_SETUP: 0x2ed573, // Green
  WATCH_CLOSE: 0xffa502, // Amber
  WAIT: 0x38bdf8, // Blue
  AVOID: 0xff4757, // Red
};

interface SniperWatchDoc {
  symbol: string; // e.g. "LAURUSLABS"
  yahooSymbol: string; // e.g. "LAURUSLABS.NS"
  targetSupport: number;
  zonePct: number;
  status: SniperStatus;
  addedAt: Date;
  expiresAt: Date;
  lastCheckedPrice?: number;
  lastAlertedStatus?: SniperStatus;
  lastAlertedAt?: Date;
}

const COLORS = {
  TRIGGERED: 0x2ed573, // Green
  IN_ZONE: 0xffa502, // Amber
  INVALIDATED: 0xff4757, // Red
  INFO: 0x38bdf8, // Blue
};

async function syncDiscordCommands(db: Db) {
  const metaCol = db.collection<{ _id: string; lastMessageId: string }>(
    "sniper_meta",
  );
  const watchCol = db.collection<SniperWatchDoc>("sniper_watchlist");

  const meta = await metaCol.findOne({ _id: "discord_cursor" });
  const messages = await fetchNewDiscordMessages(meta?.lastMessageId);

  if (messages.length === 0) return;

  let newestId = meta?.lastMessageId ?? "";

  for (const msg of messages) {
    newestId = msg.id;
    if (msg.author.bot) continue;

    const text = msg.content.trim();
    if (!text) continue;

    const parts = text.split(/\s+/);
    const cmd = (parts[0] ?? "").toUpperCase();

    // Command 1: LIST
    if (cmd === "LIST") {
      const active = await watchCol
        .find({ status: { $in: ["WAITING", "IN_ZONE"] } })
        .toArray();

      if (active.length === 0) {
        await sendDiscordSniperEmbed({
          title: "📋 Active Sniper Watchlist (0)",
          description: "No active stocks being tracked.",
          color: COLORS.INFO,
          timestamp: new Date().toISOString(),
        });
        await reactToDiscordMessage(msg.id, "✅");
        continue;
      }

      // Fetch & score all stocks first so we can sort highest score first
      const analyzed = await Promise.all(
        active.map(async (stock) => {
          const [dailyCandles, weeklyCandles] = await Promise.all([
            fetchRecentDailyCandles(stock.yahooSymbol, 90),
            fetchWeeklyCandles(stock.yahooSymbol),
          ]);
          const summary = analyzeStockSetup(
            dailyCandles,
            weeklyCandles,
            stock.targetSupport,
            stock.status,
          );
          return { stock, weeklyCandles, summary };
        }),
      );

      analyzed.sort((a, b) => b.summary.score - a.summary.score);

      const { page, context, browser } = await scrapperBrowser();
      try {
        for (const { stock, weeklyCandles, summary } of analyzed) {
          const chartBuffer =
            weeklyCandles.length > 0
              ? await renderWeeklyChartBuffer(context, {
                  symbol: stock.symbol,
                  candles: weeklyCandles,
                  targetSupport: stock.targetSupport,
                  status: stock.status,
                  summary,
                })
              : undefined;

          const tvSymbol = toTradingViewSymbol(stock.yahooSymbol);

          await sendDiscordSniperEmbed(
            {
              title: `📊 ${stock.symbol} — ${summary.verdictLabel} (${summary.score}/100)`,
              url: `https://in.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}`,
              description: summary.summaryText,
              color: VERDICT_COLORS[summary.verdict],
              fields: [
                {
                  name: "Floor",
                  value: `₹${stock.targetSupport}`,
                  inline: true,
                },
                {
                  name: "Last Price",
                  value: `₹${stock.lastCheckedPrice ?? "-"}`,
                  inline: true,
                },
                { name: "Status", value: stock.status, inline: true },
              ],
              footer: { text: "1W Chart • Blue = Support | Amber = 20W EMA" },
              timestamp: new Date().toISOString(),
            },
            chartBuffer,
            `${stock.symbol.toLowerCase()}_1w.png`,
          );
        }
      } finally {
        await page?.close().catch(() => {});
        await context?.close().catch(() => {});
        await browser?.close().catch(() => {});
      }

      await reactToDiscordMessage(msg.id, "✅");
      continue;
    }

    // Command 2: REMOVE <SYMBOL>
    if (cmd === "REMOVE" || cmd === "DEL") {
      const target = (parts[1] ?? "")
        .toUpperCase()
        .replace(/^(NSE:|BOM:)/, "")
        .replace(/\.(NS|BO)$/, "");

      if (!target) {
        await reactToDiscordMessage(msg.id, "❌");
        continue;
      }

      await watchCol.deleteOne({ symbol: target });
      await reactToDiscordMessage(msg.id, "🗑️");
      continue;
    }

    // Command 3: <SYMBOL> [OPTIONAL_SUPPORT_PRICE]
    const cleanSymbol = cmd
      .replace(/^(NSE:|BOM:)/, "")
      .replace(/\.(NS|BO)$/, "");
    const yahooSymbol = normalizeToYahooSymbol(cmd);
    const manualSupport = parts[1] ? Number(parts[1]) : NaN;

    try {
      const candles = await fetchRecentDailyCandles(yahooSymbol, 35);
      if (candles.length === 0) throw new Error("No candles found");

      const targetSupport =
        !Number.isNaN(manualSupport) && manualSupport > 0
          ? manualSupport
          : autoDetectSupportFloor(candles);

      if (!targetSupport) throw new Error("Could not determine support floor");

      const now = new Date();
      const expiresAt = new Date(now);
      expiresAt.setDate(expiresAt.getDate() + 21);

      const latestCandle = candles[candles.length - 1];

      await watchCol.updateOne(
        { symbol: cleanSymbol },
        {
          $set: {
            symbol: cleanSymbol,
            yahooSymbol,
            targetSupport,
            zonePct: 2.5,
            status: "WAITING",
            addedAt: now,
            expiresAt,
            ...(latestCandle
              ? { lastCheckedPrice: Number(latestCandle.close.toFixed(2)) }
              : {}),
          },
          $unset: { lastAlertedStatus: "", lastAlertedAt: "" },
        },
        { upsert: true },
      );

      await reactToDiscordMessage(msg.id, "✅");
      console.log(
        `🎯 Added ${cleanSymbol} (${yahooSymbol}) | Floor: ₹${targetSupport}`,
      );
    } catch (err) {
      console.error(`Could not add ${cmd}:`, (err as Error).message);
      await reactToDiscordMessage(msg.id, "❌");
    }
  }

  if (newestId) {
    await metaCol.updateOne(
      { _id: "discord_cursor" },
      { $set: { lastMessageId: newestId } },
      { upsert: true },
    );
  }
}

async function runSniperScan(db: Db) {
  const watchCol = db.collection<SniperWatchDoc>("sniper_watchlist");
  const now = new Date();

  // Auto-expire stale items older than 21 days
  await watchCol.updateMany(
    { status: { $in: ["WAITING", "IN_ZONE"] }, expiresAt: { $lt: now } },
    { $set: { status: "EXPIRED" } },
  );

  const activeItems = await watchCol
    .find({ status: { $in: ["WAITING", "IN_ZONE"] } })
    .toArray();

  console.log(`🔎 Scanning ${activeItems.length} active sniper stocks...`);

  // Lazy-init browser only if at least one stock actually needs a chart alert
  let browserSession: Awaited<ReturnType<typeof scrapperBrowser>> | null = null;

  try {
    for (const item of activeItems) {
      try {
        const candles = await fetchRecentDailyCandles(item.yahooSymbol, 90);
        const evalResult = evaluateSniperTarget(
          candles,
          item.targetSupport,
          item.zonePct,
        );

        if (!evalResult) continue;

        const shouldAlert =
          (evalResult.status === "TRIGGERED" ||
            evalResult.status === "INVALIDATED" ||
            evalResult.status === "IN_ZONE") &&
          item.lastAlertedStatus !== evalResult.status;
        if (shouldAlert) {
          let chartBuffer: Buffer | undefined;
          try {
            const weeklyCandles = await fetchWeeklyCandles(item.yahooSymbol);
            const summary = analyzeStockSetup(
              candles,
              weeklyCandles,
              item.targetSupport,
              evalResult.status,
            );
            if (weeklyCandles.length > 0) {
              browserSession ??= await scrapperBrowser();
              chartBuffer = await renderWeeklyChartBuffer(
                browserSession.context,
                {
                  symbol: item.symbol,
                  candles: weeklyCandles,
                  targetSupport: item.targetSupport,
                  status: evalResult.status,
                  summary,
                },
              );
            }
          } catch (chartErr) {
            console.error(
              `Chart render failed for ${item.symbol}:`,
              (chartErr as Error).message,
            );
          }

          const tvSymbol = toTradingViewSymbol(item.yahooSymbol);
          const titlePrefix =
            evalResult.status === "TRIGGERED"
              ? "🎯 SNIPER BUY REJECTION"
              : evalResult.status === "IN_ZONE"
                ? "👀 ENTERED SUPPORT ZONE"
                : "🛑 SUPPORT BROKEN (REMOVED)";

          await sendDiscordSniperEmbed(
            {
              title: `${titlePrefix}: ${item.symbol}`,
              url: `https://in.tradingview.com/chart/?symbol=${encodeURIComponent(tvSymbol)}`,
              description: evalResult.signalNote,
              color:
                COLORS[evalResult.status as keyof typeof COLORS] ?? COLORS.INFO,
              fields: [
                {
                  name: "Current Price",
                  value: `₹${evalResult.latestPrice} (${evalResult.todayChangePct >= 0 ? "+" : ""}${evalResult.todayChangePct}%)`,
                  inline: true,
                },
                {
                  name: "Your Floor",
                  value: `₹${item.targetSupport}`,
                  inline: true,
                },
                {
                  name: "Day Low / Wick",
                  value: `₹${evalResult.dayLow} (${evalResult.wickPct}% wick)`,
                  inline: true,
                },
              ],
              footer: { text: "1W Chart • Click title to open TradingView" },
              timestamp: now.toISOString(),
            },
            chartBuffer,
            `${item.symbol.toLowerCase()}_1w.png`,
          );
        }

        await watchCol.updateOne(
          { _id: item._id },
          {
            $set: {
              status: evalResult.status,
              lastCheckedPrice: evalResult.latestPrice,
              ...(shouldAlert
                ? { lastAlertedStatus: evalResult.status, lastAlertedAt: now }
                : {}),
            },
          },
        );
      } catch (err) {
        console.error(
          `Scan failed for ${item.symbol}:`,
          (err as Error).message,
        );
      }
    }
  } finally {
    await browserSession?.page?.close().catch(() => {});
    await browserSession?.context?.close().catch(() => {});
    await browserSession?.browser?.close().catch(() => {});
  }
}

async function main() {
  if (!ENV_VARS.DISCORD_BOT_TOKEN || !ENV_VARS.DISCORD_SNIPER_CHANNEL_ID) {
    throw new Error("Missing DISCORD_BOT_TOKEN or DISCORD_SNIPER_CHANNEL_ID");
  }

  const db = await connectDB();
  if (!db) throw new Error("Failed to connect to MongoDB");

  try {
    await syncDiscordCommands(db);
    await runSniperScan(db);
  } catch (error) {
    console.error("Stock Sniper Engine failed:", (error as Error).message);
    await sendErrorToDiscord(error, "STOCK SNIPER ENGINE ERROR");
  } finally {
    await closeDB();
  }
}

await main();

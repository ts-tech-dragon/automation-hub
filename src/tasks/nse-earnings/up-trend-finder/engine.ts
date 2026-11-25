import "dotenv/config";
import {
  gainersLosersDescription,
  getToppersAndLossers,
  getToppersOfTheDay,
} from "../../../../lib/helpers/index.js";
import { broadcastUpdate } from "../../../core/social/facebook.js";
import { ENV_VARS } from "../../../../lib/constants/index.js";
import { generateWeeklyMoversImage } from "../top-gainers-losers/generateGainersLosersPost.js";
import { generateUpTrendImage } from "./generateUpTrendPost.js";
import {
  sendTelegramStockGallery,
  sendTelegramStockImage,
} from "../../../core/notifier/telegram.js";
import { getFormattedDateInIST } from "../../../../lib/helpers/day.js";
import {
  getAllSymbols,
  saveUpTrendData,
} from "../../../db/services/upTrendForWeek.js";
import type { IUpTrendExcelData } from "../../../db/models/index.js";
import { generateSwingOfTheWeekImage } from "./generateSwingOfTheWeek.js";
import { closeDB } from "../../../db/index.js";
import {
  getSanitizedDataForRejectionDetection,
  mergeYahooAnalysis,
} from "../../../../lib/helpers/nse-results/index.js";
import type { WatchlistStock } from "../../../../types/index.js";
import { enrichWatchlist } from "./helpers/analyzeWatchlist.js";

async function runUpTrendFinderEngine() {
  const scriptURL = ENV_VARS.STOCK_AGENT_GOOGLE_SHEET as string;

  // Append the action you want to trigger
  const url = `${scriptURL}?action=getWeeklyGainerLoser`;

  try {
    console.log("Fetching live data from Google Sheet API...");

    // Explicitly configure redirect handling
    const response = await fetch(url, {
      method: "GET",
      redirect: "follow",
    });

    // Debugging safeguard: Check what Google is actually serving back
    const contentType = response.headers.get("content-type");
    if (contentType && contentType.includes("text/html")) {
      const htmlText = await response.text();
      if (htmlText.includes("Service Login")) {
        throw new Error(
          "Google is demanding a login page. Please check your deployment 'Who has access' configuration and set it to 'Anyone'.",
        );
      }
      throw new Error(
        `Expected JSON but received HTML. Snapshot: ${htmlText.slice(0, 150)}...`,
      );
    }

    const data = await response.json();
    const updatedData = data.sort((a: any, b: any) => {
      return b.todaychange - a.todaychange;
    });

    // Get the top gainers of the day
    const gainers = getToppersOfTheDay(updatedData);

    //Get the Swing of the week data;
    const swingSymbols = await getAllSymbols();

    const swingData = updatedData.filter((stock: any) =>
      swingSymbols.includes(stock.symbol),
    );

    const santizedSwingData = [...gainers, ...swingData];
    const upTrendData = await saveUpTrendData(santizedSwingData);
    const upTrendImageURL = await generateUpTrendImage(gainers);

    //Swing of the Week
    const rejectionData = getSanitizedDataForRejectionDetection(
      upTrendData as any,
    );

    const enrichedData = await enrichWatchlist(rejectionData);
    const mergedData = mergeYahooAnalysis(upTrendData as any, enrichedData);

    const swingOfTheWeekImageURL = await generateSwingOfTheWeekImage(
      mergedData as any,
    );

    console.log("Generated Up-trend Image URL:", swingOfTheWeekImageURL);

    if (upTrendImageURL && swingOfTheWeekImageURL) {
      const todayDate = getFormattedDateInIST("DD MMM YYYY", 0);
      await sendTelegramStockImage(
        { headline: `Daily Swing Trend ${todayDate}`, xCaption: "" },
        upTrendImageURL,
        true,
      );
      await sendTelegramStockImage(
        { headline: `Swing of the Week ${todayDate}`, xCaption: "" },
        swingOfTheWeekImageURL,
        true,
      );
      console.log("Successfully retrieved data:");
      await closeDB();
      return;
    }
  } catch (error: any) {
    console.error("Error calling sheet API:", error.message);
    await closeDB();
  }
}

runUpTrendFinderEngine();

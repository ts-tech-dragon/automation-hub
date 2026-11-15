import "dotenv/config";
import { sendTelegramStockGallery } from "../../core/notifier/telegram.js";
import { concallEarningsFetcher } from "./concall-fetcher.js";
import { generateEarningsImage } from "./generateEarningImage.js";
import {
  isAfter6PMInIST,
  santizeEarningResultCaption,
} from "../../../lib/helpers/index.js";
import {
  broadcastMultipleUpdates,
  broadcastUpdate,
} from "../../core/social/facebook.js";
import { syncConcallDataToDB } from "../../db/services/index.js";
import { closeDB } from "../../db/index.js";
import { EARNINGS_MOCK_DATA } from "../../../lib/constants/insta-earning-results/mock.js";
import { EARNING_POST_DESCRIPTION } from "../../../lib/constants/insta-earning-results/index.js";

async function runEarningsGenerator() {
  try {
    const isEPSRequired = isAfter6PMInIST();

    let earningResult: any = await concallEarningsFetcher();
    // let earningResult: any = EARNINGS_MOCK_DATA;

    if (isEPSRequired) {
      earningResult = earningResult.filter((item: { eps: string }) => {
        if (Boolean(item.eps)) return item;
      });
    }

    if (earningResult.length === 0)
      return console.log("No Earnings Result Found 😐!!!");

    const earningsURLArr = [];

    if (earningResult.length > 10) {
      const chunkSize = 10;
      for (let i = 0; i < earningResult.length; i += chunkSize) {
        const chunk = earningResult.slice(i, i + chunkSize);
        const earningsURL = await generateEarningsImage(chunk, isEPSRequired);
        earningsURLArr.push(earningsURL);
      }
    } else {
      const earningsURL = await generateEarningsImage(
        earningResult,
        isEPSRequired,
      );
      earningsURLArr.push(earningsURL);
    }

    if (earningsURLArr.length === 0) return null;

    const description = EARNING_POST_DESCRIPTION[
      Math.floor(Math.random() * EARNING_POST_DESCRIPTION.length)
    ] as any;

    const fiveMaxMarketCapResults = earningResult.slice(0, 5);

    const { instagramCaption, xCaption, headline } =
      santizeEarningResultCaption(description, fiveMaxMarketCapResults);

    if (earningsURLArr.length === 1) {
      await broadcastUpdate(
        earningsURLArr[0] as string,
        {
          caption: instagramCaption,
          xCaption: xCaption,
        },
        true,
      );
    } else {
      await broadcastMultipleUpdates(earningsURLArr, {
        caption: instagramCaption,
        xCaption: xCaption,
      });
    }

    await sendTelegramStockGallery(
      { headline, xCaption },
      earningsURLArr,
      true,
    );
    await syncConcallDataToDB(earningResult);

    await closeDB();
  } catch (error) {
    console.log("runEarningsGenerator Error : ", (error as Error).message);
    await closeDB();
  }
}

runEarningsGenerator();

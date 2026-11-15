import dayjs from "dayjs";
import connectDB, { closeDB } from "../index.js";
import type { IUpTrendData, IUpTrendExcelData } from "../models/index.js";
import { convertDateToIST } from "../../../lib/helpers/day.js";

export const saveUpTrendData = async (data: IUpTrendExcelData[]) => {
  if (!data || data.length === 0) return;

  const db = await connectDB();
  if (!db) {
    console.error("Not able to connect with DB 😢");
    return;
  }

  try {
    const now = new Date();
    const todayDate = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );

    const collection = db.collection<IUpTrendData>("up_trend_data");

    const bulkOps: any[] = data.map((stock) => {
      const price = Number(stock.currentPrice);
      const todayChange = Number((Number(stock.todaychange) * 100).toFixed(2));
      const weekChange = Number((Number(stock.Change) * 100).toFixed(2));

      return {
        updateOne: {
          filter: { symbol: stock.symbol },
          update: {
            $set: {
              symbol: stock.symbol,
              name: stock.stockName,
              price: price,
              todayChange: todayChange,
              weekChange: weekChange,
              date: todayDate,
            },
          },
          upsert: true,
        },
      };
    });

    const result = await collection.bulkWrite(bulkOps);
    console.log(
      `✅ Up-trend data saved for ${todayDate} (Matched: ${result.matchedCount}, Upserted: ${result.upsertedCount})`,
    );
    return await getThisWeeksData(); // Call the function and return its result
  } catch (error) {
    console.error("Error saving up-trend data:", (error as Error).message);
  }
};

export async function getAllSymbols(): Promise<string[]> {
  const db = await connectDB();
  if (!db) return [];

  const [res] = await db
    .collection("up_trend_data")
    .aggregate([{ $group: { _id: null, symbols: { $addToSet: "$symbol" } } }])
    .toArray();

  return res?.symbols ?? [];
}

export async function getThisWeeksData() {
  const db = await connectDB();

  const weeklyData = await db
    .collection("up_trend_data")
    .find({
      todayChange: { $gt: 0 },
      weekChange: { $gt: 0 },
    })
    .sort({ weekChange: -1 }) // Optional: sorts strongest weekly gainers first
    .toArray();

  console.log("Up-trend data service loaded successfully.");

  return weeklyData;
}

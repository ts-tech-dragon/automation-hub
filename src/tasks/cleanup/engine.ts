import { closeDB } from "../../db/index.js";
import { clearCollectionData } from "../../db/services/dbCleanUp.js";

const dbCleanUpEngine = async () => {
  try {
    const upTrendDB = await clearCollectionData("up_trend_data");
    const fiiDiiDB = await clearCollectionData("fii_dii_data");
    await closeDB();
  } catch (error) {
    await closeDB();
  }
};

dbCleanUpEngine();

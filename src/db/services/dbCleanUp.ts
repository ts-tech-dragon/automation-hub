import connectDB from "../index.js";

export const clearCollectionData = async (
  collectionName: string,
): Promise<number> => {
  if (!collectionName) {
    throw new Error("Collection name is required.");
  }

  const db = await connectDB();
  if (!db) {
    console.error("Not able to connect with DB 😢");
    return 0;
  }

  try {
    const result = await db.collection(collectionName).deleteMany({});
    console.log(
      `🧹 Cleared ${result.deletedCount} documents from "${collectionName}"`,
    );
    return result.deletedCount;
  } catch (error) {
    console.error(
      `Error clearing collection "${collectionName}":`,
      (error as Error).message,
    );
    return 0;
  }
};

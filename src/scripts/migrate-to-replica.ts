import mongoose from "mongoose";

async function main() {
  const sourceUri = process.env.SOURCE_MONGO_URI || "mongodb://127.0.0.1:27017/eventhub";
  const destUri =
    process.env.DEST_MONGO_URI ||
    "mongodb://127.0.0.1:27018/eventhub?replicaSet=rs0&directConnection=true";

  const src = await mongoose.createConnection(sourceUri).asPromise();
  const dest = await mongoose.createConnection(destUri).asPromise();
  if (!src.db || !dest.db) throw new Error("Database handles unavailable");

  const names = (await src.db.listCollections().toArray())
    .map((collection) => collection.name)
    .filter((name) => !name.startsWith("system."));

  console.log("Migrating collections:", names.join(", ") || "(none)");

  for (const name of names) {
    const docs = await src.db.collection(name).find({}).toArray();
    await dest.db.collection(name).deleteMany({});
    if (docs.length) {
      await dest.db.collection(name).insertMany(docs, { ordered: false });
    }
    console.log(`  ${name}: ${docs.length}`);
  }

  await src.close();
  await dest.close();
  console.log("Migration complete");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';

/**
 * Spins up a REAL mongod process via mongodb-memory-server for a test file,
 * and connects mongoose to it. Same "test against real infra" principle
 * used for Postgres in quickcart-nextjs - no mocked driver, no fakes.
 */
export async function startTestDb() {
  const mongod = await MongoMemoryServer.create({
    instance: { launchTimeout: 120000 },
  });
  const uri = mongod.getUri();
  await mongoose.connect(uri);
  return {
    uri,
    async stop() {
      await mongoose.disconnect();
      await mongod.stop();
    },
    async clear() {
      const collections = mongoose.connection.collections;
      for (const key of Object.keys(collections)) {
        await collections[key].deleteMany({});
      }
    },
  };
}

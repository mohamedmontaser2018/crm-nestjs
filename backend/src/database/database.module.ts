import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';

/**
 * Dev convenience / production split:
 *
 * - If MONGO_URI is set (production, CI, or "I have a real MongoDB"), we
 *   connect to it directly.
 * - If MONGO_URI is NOT set, we boot an in-process mongodb-memory-server.
 *   This downloads and runs a REAL mongod binary (not a mock) the first
 *   time it's used, so `npm run start:dev` works out of the box on a
 *   machine with no MongoDB installed, while still exercising genuine
 *   MongoDB semantics (atomic findOneAndUpdate, indexes, etc).
 *
 * Data does not persist across restarts in the in-memory mode - that's
 * expected for local dev/demo purposes. Point MONGO_URI at a real
 * deployment (Atlas, a Docker container, etc) for anything persistent.
 */
async function resolveMongoUri(): Promise<string> {
  if (process.env.MONGO_URI) {
    return process.env.MONGO_URI;
  }

  const { MongoMemoryServer } = await import('mongodb-memory-server');
  const mem = await MongoMemoryServer.create({
    instance: { launchTimeout: 60000 },
  });
  const uri = mem.getUri('crm_lite');
  // eslint-disable-next-line no-console
  console.log(
    `[database] MONGO_URI not set - booted in-process mongodb-memory-server at ${uri}`,
  );
  return uri;
}

@Module({
  imports: [
    MongooseModule.forRootAsync({
      useFactory: async () => ({
        uri: await resolveMongoUri(),
      }),
    }),
  ],
})
export class DatabaseModule {}

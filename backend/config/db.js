import mongoose from 'mongoose';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { config } from './env.js';

const backendDir = path.resolve(import.meta.dirname, '..');

/**
 * Connects to MongoDB. With no MONGO_URI (local testing only) it starts a private MongoDB
 * on this computer and keeps its data in backend/.local-db.
 */
export async function connectDb() {
  let uri = config.mongoUri;
  if (!uri) {
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    const dbPath = path.join(backendDir, '.local-db');
    mkdirSync(dbPath, { recursive: true });
    const local = await MongoMemoryServer.create({
      instance: { dbPath, storageEngine: 'wiredTiger', launchTimeout: 90000 },
      // Fixed version and folder, so the MongoDB program is downloaded once and reused.
      binary: { version: '7.0.24', downloadDir: path.join(backendDir, 'node_modules', '.cache', 'mongodb-memory-server') },
    });
    uri = local.getUri('guestrooms');
    const stop = () => local.stop({ doCleanup: false }).finally(() => process.exit(0));
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    console.log('Using the local test database in backend/.local-db');
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(uri);
}

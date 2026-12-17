import mongoose from 'mongoose';
import config from '../config';

let dbConnectPromise: Promise<typeof mongoose> | null = null;

export async function connectDB(): Promise<typeof mongoose> {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  if (!config.database_url) {
    throw new Error('MONGODB_URI environment variable is not defined');
  }

  if (!dbConnectPromise) {
    dbConnectPromise = mongoose
      .connect(config.database_url, {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 10000,
      })
      .then((conn) => {
        console.log('[DB] MongoDB connected');
        return conn;
      })
      .catch((err) => {
        dbConnectPromise = null;
        console.error('[DB] MongoDB connection error:', err.message);
        throw err;
      });
  }

  return dbConnectPromise;
}

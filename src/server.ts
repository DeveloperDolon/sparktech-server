import './polyfills';
import { Server } from 'http';
import mongoose from 'mongoose';
import config from './app/config';
import app from './app';
import { httpServer } from './app/lib/socket';

let server: Server | undefined;
let dbConnectPromise: Promise<typeof mongoose> | null = null;

export async function connectDB() {
  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }
  if (!dbConnectPromise) {
    dbConnectPromise = mongoose
      .connect(config.database_url as string)
      .catch((err) => {
        dbConnectPromise = null;
        throw err;
      });
  }
  return dbConnectPromise;
}

async function main() {
  try {
    await connectDB();

    if (!process.env.VERCEL) {
      httpServer.listen(config.port, () => {
        console.log(`Server is running on port ${config.port}`);
      });
    }

    return httpServer;
  } catch (err) {
    console.log(err);
  }
}

if (!process.env.VERCEL) {
  main().then((s) => {
    server = s;
  });

  process.on('unhandledRejection', (error) => {
    console.log('unhandledRejection is detected, shutting down...', error);
    if (server) {
      server.close(() => {
        console.log('Server is closed');
        process.exit(1);
      });
    }
  });

  process.on('uncaughtException', (error) => {
    console.log('uncaughtException is detected, shutting down...', error);
    if (server) {
      server.close(() => {
        console.log('Server is closed');
        process.exit(1);
      });
    }
  });
}

// Vercel serverless handler
export default async function handler(
  req: Parameters<typeof app>[0],
  res: Parameters<typeof app>[1],
) {
  await connectDB();
  return app(req, res);
}

import './polyfills';
import { Server } from 'http';
import config from './app/config';
import { connectDB } from './app/DB/connect';
import { ensureSocketAdapter, httpServer } from './app/lib/socket';

let server: Server | undefined;

async function main() {
  try {
    await connectDB();
    await ensureSocketAdapter();

    if (!process.env.VERCEL) {
      httpServer.listen(config.port, () => {
        console.log(`[Server] Listening on port ${config.port}`);
      });
    }

    return httpServer;
  } catch (err) {
    console.error('[Server] Startup error:', err);
  }
}

if (!process.env.VERCEL) {
  main().then((s) => {
    server = s;
  });

  process.on('unhandledRejection', (error) => {
    console.error('unhandledRejection is detected, shutting down...', error);
    if (server) {
      server.close(() => {
        console.log('Server is closed');
        process.exit(1);
      });
    }
  });

  process.on('uncaughtException', (error) => {
    console.error('uncaughtException is detected, shutting down...', error);
    if (server) {
      server.close(() => {
        console.log('Server is closed');
        process.exit(1);
      });
    }
  });
}

export default httpServer;

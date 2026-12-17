import '../src/polyfills';
import { httpServer } from '../src/app/lib/socket';

// Export the HTTP server (wrapping Express + Socket.IO) for Vercel Fluid Compute
export default httpServer;

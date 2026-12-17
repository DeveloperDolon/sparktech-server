// Ensure Node 24/25+ compatibility for legacy dependencies (e.g. buffer-equal-constant-time via jsonwebtoken)
// where buffer.SlowBuffer was removed.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const bufferModule = require('buffer') as {
  Buffer: typeof Buffer;
  SlowBuffer?: typeof Buffer;
};

if (!bufferModule.SlowBuffer) {
  bufferModule.SlowBuffer = bufferModule.Buffer;
}

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAppHttpServer } from './httpServer.js';
import { RoomManager } from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function startServer(port = Number(process.env.PORT ?? 3000), distDir?: string) {
  const resolvedDist = distDir ?? path.resolve(__dirname, '../../dist');
  const httpServer = createAppHttpServer(resolvedDist);
  const roomManager = new RoomManager();
  roomManager.attachToServer(httpServer);

  const host = '0.0.0.0';
  httpServer.listen(port, host, () => {
    const addr = httpServer.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : port;
    console.log(`[sky-capy] listening on http://${host}:${actualPort}`);
  });

  const shutdown = () => {
    roomManager.close();
    httpServer.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return { httpServer, roomManager };
}

// Only start automatically when run as main module
const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  startServer();
}

import { pathToFileURL } from 'node:url';
import { createAppServer } from './http/app.js';
import { Router } from './http/router.js';
import { registerApiRoutes } from './http/routes.js';
import { startMaintenanceJob } from './jobs/maintenance.js';
import { systemClock } from './lib/clock.js';
import { createMockPaymentGateway } from './lib/mockPaymentGateway.js';
import { createSqliteRepository } from './repositories/sqlite.js';
import { createAuthService } from './services/authService.js';
import { createBookingService } from './services/bookingService.js';
import { createEventService } from './services/eventService.js';
import { createSeatService } from './services/seatService.js';
import { createWaitlistService } from './services/waitlistService.js';
import { DATABASE_PATH, PORT } from './config.js';

// The one place where the layers are wired together. Tests call this too, and
// can pass in their own repository, payment gateway, or clock.
export function createTicketingServer({
  repository = createSqliteRepository(),
  paymentGateway = createMockPaymentGateway(),
  clock = systemClock,
  holdMs,
  offerTtlMs,
} = {}) {
  const authService = createAuthService({ repository });
  const eventService = createEventService({ repository });
  const seatService = createSeatService({ repository, clock, offerTtlMs });
  const bookingService = createBookingService({ repository, paymentGateway, seatService, clock, holdMs });
  const waitlistService = createWaitlistService({ repository, seatService, clock });
  const router = registerApiRoutes(new Router(), {
    authService,
    eventService,
    bookingService,
    waitlistService,
  });
  const server = createAppServer({ router });
  server.context = { repository, paymentGateway, clock, seatService, bookingService, waitlistService };
  return server;
}

// The real server keeps its data in a SQLite file, so it survives a restart.
export function startServer(port = PORT, databasePath = DATABASE_PATH) {
  const repository = createSqliteRepository({ path: databasePath });
  const server = createTicketingServer({ repository });
  const maintenance = startMaintenanceJob({
    repository,
    seatService: server.context.seatService,
    clock: server.context.clock,
  });
  server.on('close', () => {
    maintenance.stop();
    repository.close();
  });
  server.listen(port, () => {
    console.log(`Event ticketing server listening on port ${port}`);
    console.log(`Data is stored in ${databasePath}`);
  });

  const shutDown = () => server.close(() => process.exit(0));
  process.once('SIGINT', shutDown);
  process.once('SIGTERM', shutDown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  startServer();
}

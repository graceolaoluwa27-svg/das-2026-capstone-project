// Build 5: open a SQLite database with node:sqlite (built into Node 22.13+).
//
// openDatabase(':memory:') gives a fresh, empty database that disappears when it
// is closed. Tests use that. The server passes a file path, so data survives a
// restart.

import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

export const MEMORY = ':memory:';

export function openDatabase(path = MEMORY) {
  if (path !== MEMORY) mkdirSync(dirname(path), { recursive: true });

  const db = new DatabaseSync(path);
  // SQLite does not check FOREIGN KEY constraints unless it is asked to.
  db.exec('PRAGMA foreign_keys = ON;');
  if (path !== MEMORY) {
    // Readers do not block the writer, and a second process waits up to 5 s
    // for a lock instead of failing at once.
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA busy_timeout = 5000;');
  }
  db.exec(SCHEMA);
  const userCols = db.prepare('PRAGMA table_info(users)').all();
  if (!userCols.some((col) => col.name === 'password_hash')) {
    db.exec('ALTER TABLE users ADD COLUMN password_hash TEXT;');
  }
  const bookingCols = db.prepare('PRAGMA table_info(bookings)').all();
  if (!bookingCols.some((col) => col.name === 'refunded_cents')) {
    db.exec('ALTER TABLE bookings ADD COLUMN refunded_cents INTEGER;');
  }
  if (!bookingCols.some((col) => col.name === 'expired_at')) {
    db.exec('ALTER TABLE bookings ADD COLUMN expired_at TEXT;');
  }
  if (!bookingCols.some((col) => col.name === 'checked_in_at')) {
    db.exec('ALTER TABLE bookings ADD COLUMN checked_in_at TEXT;');
  }
  return db;
}

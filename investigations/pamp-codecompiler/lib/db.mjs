// Shared helpers for the PAMP / CodeCompiler case database.
// Uses node:sqlite (built into Node 22), so no native install is needed.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const CASE_DIR = resolve(here, '..');
export const DB_PATH = join(CASE_DIR, 'case.db');
export const EXPORT_DIR = join(CASE_DIR, 'exports');

export function openDb() {
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(readFileSync(join(CASE_DIR, 'schema.sql'), 'utf8'));
  return db;
}

export const nowUtc = () => new Date().toISOString();

export function addSource(db, kind, locator, note = null) {
  const r = db.prepare(
    'INSERT INTO sources (kind, locator, retrieved_utc, note) VALUES (?, ?, ?, ?)'
  ).run(kind, locator, nowUtc(), note);
  return Number(r.lastInsertRowid);
}

// Write rows to a CSV file. Values are quoted when needed; null becomes an empty cell.
export function writeCsv(relPath, columns, rows) {
  const esc = (v) => {
    if (v === null || v === undefined) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const full = join(EXPORT_DIR, relPath);
  mkdirSync(dirname(full), { recursive: true });
  const lines = [columns.join(',')];
  for (const row of rows) lines.push(columns.map((c) => esc(row[c])).join(','));
  writeFileSync(full, lines.join('\n') + '\n', 'utf8');
  return full;
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

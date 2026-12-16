#!/usr/bin/env node
import fs from 'node:fs';
import { createRequire } from 'node:module';

const FRONT_DIR = '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/front';

function loadDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  for (const envFile of [
    `${FRONT_DIR}/.env`,
    `${FRONT_DIR}/.env.production`,
    '/opt/releases/20261110-customer-workbench-b7f3a2a7e317/.env',
  ]) {
    if (!fs.existsSync(envFile)) continue;
    for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*DATABASE_URL\s*=\s*(.+?)\s*$/);
      if (m) return m[1].replace(/^['"]|['"]$/g, '');
    }
  }
  throw new Error('DATABASE_URL not found in environment or front/.env');
}

async function main() {
  const url = loadDatabaseUrl();
  const require = createRequire(`${FRONT_DIR}/package.json`);
  const mysql = require('mysql2/promise');
  const conn = await mysql.createConnection(url);
  try {
    const [existing] = await conn.execute(
      `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'inbound_orders'
         AND COLUMN_NAME = 'plannedSalePrice'`,
    );
    if (existing.length > 0) {
      console.log('MIGRATION_ALREADY_APPLIED', JSON.stringify(existing[0]));
      return;
    }
    await conn.execute(
      `ALTER TABLE inbound_orders
       ADD COLUMN plannedSalePrice DECIMAL(18, 6) NULL AFTER unitCostTaxExcluded`,
    );
    const [verified] = await conn.execute(
      `SELECT COLUMN_NAME, COLUMN_TYPE, IS_NULLABLE
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = 'inbound_orders'
         AND COLUMN_NAME = 'plannedSalePrice'`,
    );
    if (verified.length !== 1) throw new Error('plannedSalePrice column missing after ALTER TABLE');
    console.log('MIGRATION_APPLIED_OK', JSON.stringify(verified[0]));
  } finally {
    await conn.end();
  }
}

main().catch(err => {
  console.error('MIGRATION_FAILED', err);
  process.exit(1);
});

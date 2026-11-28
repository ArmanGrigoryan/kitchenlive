import "dotenv/config";
import pg from "pg";

/** Removes the orders, menu items and stations an e2e run created. */
export async function cleanup() {
  const c = new pg.Client({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL });
  await c.connect();
  try {
    await c.query(`delete from "Order" where label like 'E2E%'`);
    await c.query(`delete from "MenuItem" where "nameEn" like 'E2E%'`);
    await c.query(`delete from "Station" where name like 'E2E%'`);
  } finally {
    await c.end();
  }
}

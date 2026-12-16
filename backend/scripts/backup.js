// npm run backup: saves a copy of the database as a file, even while the server is running.
// With DATABASE_URL set it copies the online database, otherwise the one on this computer.
import { existsSync } from 'node:fs'
import { openDb } from '../src/config/db.js'

const source = process.env.DATABASE_URL || process.env.DATABASE_PATH || './data/palmstory.db'
if (!process.env.DATABASE_URL && !existsSync(source)) throw new Error(`There is no database at ${source}`)
const file = `./backups/palmstory-${new Date().toISOString().replace(/[:.]/g, '-')}.db`

const from = await openDb(source)
const to = await openDb(file)
// in the order they were created, so that the rows others point to come first
const tables = (await to.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid")).map((t) => t.name)
// read in one transaction, so the copy is of a single moment
const data = await from.tx(async () => {
  const d = {}
  for (const t of tables) d[t] = await from.all(`SELECT * FROM ${t}`)
  d.lastIds = await from.lastIds()
  return d
})
await to.tx(async () => {
  for (const t of tables) {
    for (const row of data[t]) await to.run(`INSERT INTO ${t} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, ...Object.values(row))
  }
  // the last numbers given out, so that a deleted one is not used again
  await to.run('DELETE FROM sqlite_sequence')
  for (const { name, seq } of data.lastIds) if (seq) await to.run('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)', name, seq)
})
await from.close()
await to.close()
console.log(`Saved ${file} (${data.orders.length} orders, ${data.quotations.length} quotations, ${data.invoices.length} invoices)`)

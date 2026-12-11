// npm run backup — saves a safe copy of the order database, even while the server is running
import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'

const db = new Database(process.env.DATABASE_PATH || './data/palmstory.db', { fileMustExist: true })
mkdirSync('./backups', { recursive: true })
const file = `./backups/palmstory-${new Date().toISOString().replace(/[:.]/g, '-')}.db`
await db.backup(file)
console.log(`Saved ${file}`)

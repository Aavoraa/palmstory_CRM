// the same tests again, on Postgres as used online
process.env.TEST_DB = 'pglite:'
await import('./api.test.js')
await import('./invoices.test.js')
await import('./quotations.test.js')
await import('./leads.test.js')

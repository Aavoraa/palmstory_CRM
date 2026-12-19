# The Palm Story CRM

Manages orders from the [website](https://github.com/Aavoraa/thepalmstory_website) and offline orders (phone, WhatsApp, Instagram, corporate) in one place.

| Folder | What it holds |
| --- | --- |
| `app/` | The screens your team uses (React, Vite, Tailwind) |
| `backend/` | The server: orders, customers, logins and the database (Node.js, Express, SQLite) |

## Run it

Needs Node.js 22 or newer. The first time only:

```bash
npm run setup
```

Then:

```bash
npm start
```

Open http://localhost:4000. The very first time, the server window prints a **setup code** for creating the owner login. Add your team under Settings; the **Activity list** there shows owners who changed what, and when.

While changing the screens, also run `npm --prefix app run dev` and open http://localhost:5174.

## When prices change on the website

The CRM keeps its own copy of products, prices, shipping and promo codes in `backend/catalog.json`. **If it differs from the website, website orders are refused**, so nobody is charged a wrong price. After changing prices on the website:

```bash
npm run sync-catalog
```

Restart the CRM, then commit `catalog.json`. This expects the website project in a folder next to this one; otherwise set `WEBSITE_PATH`.

Products sold only through the CRM, not on the website, go in `backend/crm-products.json`. Website products listed there under `hidden` are left out of the CRM's product lists, but website orders for them still work. Syncing leaves that file alone.

Those files are only the starting list for the team’s own orders, quotations and invoices. The owner changes it under **Products** in the menu; after the first change there, the list is kept in the database. It never changes the website or the prices website orders are checked against.

## Leads from Google Sheets

**Switched off.** The menu item, pages, Settings section and automatic reading are disconnected; the code and saved leads are kept.

Reads the Google Sheet that Meta (Facebook and Instagram) lead forms fill, through its link. The owner pastes the link under **Settings**.

- The sheet must be shared as **Anyone with the link: Viewer**, so anyone who gets the link can read the leads in it. Keep the link private.
- Every sub-sheet with a phone or email column is read. The owner can leave some out; new ones are added by themselves.
- New rows become leads within two minutes. Nothing is ever written to the sheet; follow-ups stay in the CRM.

## Quotations

**Quotations** in the menu makes price quotations in the format of The Palm Story's Word form. They can be edited or deleted at any time and are not counted as sales. **Create invoice** on a quotation opens the invoice form filled in from it; a quotation can have one active invoice. GST is added on top of the prices, unlike on invoices, where prices already include it.

## Format of quotations and invoices

The owner changes the logo, colours, lettering, wording and which parts are shown under **Settings → Change format**, with a preview. It applies to every quotation and invoice, old ones too; their names, items and amounts never change. **Standard format** there brings back the look of The Palm Story's Word forms.

Instead, the owner can upload a Word sample (`.docx`) there for the invoice, the quotation or both. The CRM finds where each detail belongs, puts marks such as `{number}` there (`app/src/wordLayout.js`), and uses the file as the layout, on screen and in print.

## Invoices

An invoice made without an order adds its customer to **Customers** by mobile number (only empty details are filled in for one already there), and is listed on their page.

Printed in the format of The Palm Story's Word tax invoice. The company line, website, bank account and GSTIN come from **Settings**. With a GSTIN, the GST is taken out of the prices and shown on its own lines.

Open **Invoices** in the menu (or any order) and choose **Create invoice**, then print it or save it as a PDF. **New invoice** there makes one by hand, without an order; it isn’t listed under Orders, but counts in the monthly comparison and best sellers on the Overview.

- Numbers run in order and restart each April, e.g. `INV/2627/0001`. You can type your own instead; the next one carries on from it (`PS-101`, then `PS-102`), or create an invoice without a number. Active invoices can’t share a number. The invoice date defaults to today and can be changed before creation.
- An invoice never changes once created. To correct one, cancel it and create another; a cancelled invoice’s number can be used again.
- GST is optional and typed on each invoice. With a GSTIN in Settings, it is shown as one GST line within your state (CGST and SGST together), IGST outside it. Order prices already include it; on typed invoices you choose whether it is included or added on top. Delivery and discounts are shared across the items by value.
- Typed invoice totals are rounded to the nearest rupee. The round-off is included in the total but is not printed as a separate line on the invoice.

## Put it online

Any host that runs Node.js **with a persistent disk** works.

1. Build: `npm run setup`
2. Start: `npm start`
3. Settings on the host (see `backend/.env.example`):
   - `NODE_ENV=production`
   - `DATABASE_PATH`: a full path on the persistent disk. Otherwise **orders are lost** on every update.
   - `FRONTEND_URL`: the website's address, e.g. `https://thepalmstory.in`
   - `SETUP_CODE`: a long random code for creating the owner login
   - `TRUST_PROXY=1` on most hosts
4. Build the website with `VITE_API_URL` set to this server's address. Without it, live checkout cannot place orders.

### Vercel

`vercel.json` sets up two services on one domain: `backend` for `/api/…` and `app` for everything else. The browser calls `/api` on the same address, so no service bindings are needed. Vercel doesn't keep files, so the data lives in [Neon](https://vercel.com/marketplace/neon) (Postgres).

1. Import this repository in Vercel. The first deployment fails on purpose until a database is connected.
2. Add **Neon** from the project's Storage tab, in **Singapore**, the same region as the server (`sin1`). Far apart, saving becomes slow. Connect it to Production only, so that test deployments never touch real data. This adds `DATABASE_URL`.
3. Add these settings (Environment Variables):
   - `SETUP_CODE`: a long random code for creating the owner login
   - `FRONTEND_URL`: the website's address, e.g. `https://thepalmstory.in`
4. Deploy again, open the address and create the owner login with the setup code. The tables are created by themselves.
5. Build the website with `VITE_API_URL` set to the CRM's address.

The limit on wrong passwords is counted separately in each running copy of the server, so use long passwords.

## Backups and tests

`npm run backup` saves a copy of the database into `backend/backups`. With `DATABASE_URL` in `backend/.env` it saves the online one; remove it afterwards, or the CRM on this computer uses the online database too. Run it daily and keep copies somewhere else.
`npm test` runs the server tests, on both SQLite and Postgres.

## Not included yet

- **Online payment.** Website orders arrive unpaid. Staff collect the money and record it.
- **Automatic messages.** Customers are not emailed or messaged about their order.
- **Contact and corporate gifting forms.** The website does not send these anywhere yet.

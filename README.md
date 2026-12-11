# The Palm Story CRM

Manages orders from the [website](https://github.com/Aavoraa/thepalmstory_website) and offline orders (walk-in, phone, WhatsApp, Instagram, corporate) in one place.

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

Open http://localhost:4000. The very first time, the server window prints a **setup code** for creating the owner login. Add your team under Settings.

While changing the screens, also run `npm --prefix app run dev` and open http://localhost:5174.

## When prices change on the website

The CRM keeps its own copy of products, prices, shipping and promo codes in `backend/catalog.json`. **If it differs from the website, website orders are refused**, so nobody is charged a wrong price. After changing prices on the website:

```bash
npm run sync-catalog
```

Restart the CRM, then commit `catalog.json`. This expects the website project in a folder next to this one; otherwise set `WEBSITE_PATH`.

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

## Backups and tests

`npm run backup` saves a copy of the database into `backend/backups`. Run it daily and keep copies somewhere else.
`npm test` runs the server tests.

## Not included yet

- **Online payment.** Website orders arrive unpaid. Staff collect the money and record it.
- **Automatic messages.** Customers are not emailed or messaged about their order.
- **Contact and corporate gifting forms.** The website does not send these anywhere yet.

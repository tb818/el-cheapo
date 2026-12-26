# El Cheapo

Split trip costs without the arguments. An installable web app: make a trip, share the link, and everyone adds what they spent in whatever currency they spent it.

## How it works

- **Trips** open by link, with no accounts. Anyone who has the link can see and change the trip.
- **Money** is counted in whole pence. Each expense keeps the exchange rate from when it was saved, so balances don't drift. The rate can be typed in by hand.
- **Settling up** finds the fewest payments that clear everyone (exact for up to 16 people with a balance, close to it beyond that). Each trip can turn this off.
- **Paying** opens [Monzo](https://monzo.me) or [PayPal](https://www.paypal.com/paypalme/pages/faqs) with the amount filled in. Neither tells the app what happened next, so the payer confirms it. Each phone remembers the payment usernames it has seen and warns when one changes, because anyone with the trip link can change them.
- **Offline**, changes wait on the phone and are sent once there's a connection. Every change is a small operation (`src/core/trip.ts`) that both the phone and the server apply, so two people editing at once don't overwrite each other.

Rates are from [Exchange Rate API](https://www.exchangerate-api.com), updated daily, with [Frankfurter](https://frankfurter.dev) as a backup.

## Put it online

1. Import this repository at [vercel.com/new](https://vercel.com/new). The settings are already in `vercel.json`.
2. In the project, open **Storage** and add a **Neon** database on the free plan. This sets `DATABASE_URL`. The table is created on first use.
3. Redeploy, so the app picks up the database.

After that, every push to `main` goes live.

## Work on it

```sh
npm install
npm run dev     # http://localhost:3000, with trips saved in .data
npm test        # the sums, the API and both kinds of storage
node scripts/e2e.mjs   # two phones sharing a trip, against the running app (needs Chrome)
```

| Folder | What's in it |
| --- | --- |
| `src/core` | The rules: money, splits, settling up. Shared by the app and the server |
| `src` | The app |
| `api`, `server` | Vercel functions and storage |

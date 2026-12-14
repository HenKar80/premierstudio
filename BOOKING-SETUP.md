# Booking system — setup & guide

Two new pages:

| Page | Who | What |
|---|---|---|
| `/booking.html` | Visitors | Pick a day → choose packages → enter details. Lands as a **pending request**. |
| `/studio/` | Henrik + son (login) | Fullscreen calendar (month / week / list), request inbox, earnings, clients. |

Until Supabase is connected, `/studio/` runs in **demo mode** (data only in that browser) and `/booking.html` simply emails requests through the existing Formspree form, so nothing breaks if this is merged first.

## Why Supabase

The site is static HTML on GitHub Pages, so a password typed into a page can't protect anything: anyone can read the page source. Requests from visitors also need to land somewhere you both can see. Supabase (free tier) gives a real database, real logins, and database rules (Row Level Security) that decide who sees what:

- Visitors can **only** send a request and see which days are unavailable. They can't read anyone's bookings, names or prices.
- Only emails listed in the `staff` table can open the studio calendar.
- Changes show up live for both of you.

## One-time setup (about 10 minutes)

1. **Create the project.** Go to [supabase.com](https://supabase.com), sign up (free), click *New project*. Name it `premierstudio`, pick region *East US*, save the database password somewhere safe.
2. **Create the tables.** Open *SQL Editor → New query*. Paste all of [`supabase/schema.sql`](supabase/schema.sql). At the very bottom, put in the emails you two will log in with (e.g. uncomment the son's line). Click **Run**.
3. **Create your logins.** *Authentication → Users → Add user → Create new user*. Enter email + password, tick **Auto Confirm User**. Do it for both of you (same emails as step 2).
4. **Turn off public sign-ups.** *Authentication → Sign In / Providers* → switch off **Allow new users to sign up**. (Extra safety: even if someone signed up, they aren't in `staff`, so they'd see nothing.)
5. **Set the site address.** *Authentication → URL Configuration*: Site URL `https://premierstudiofl.com`, and add `https://premierstudiofl.com/studio/` under Redirect URLs (used by "Forgot password").
6. **Connect the website.** *Project Settings → API*. Copy **Project URL** and the **anon public** key into `js/booking-config.js`:
   ```js
   supabaseUrl: 'https://xxxx.supabase.co',
   supabaseAnonKey: 'eyJhbGciOi...',
   ```
   The anon key is meant to be public. **Never** paste the `service_role` key anywhere in the site.
7. In the same file, change `photographers: ['Henrik', 'Son']` to your real names.

Done. Open `premierstudiofl.com/studio/` and sign in.

> Free Supabase projects pause after 7 days with zero activity. Normal use keeps it awake; if it ever pauses, click *Restore* in the Supabase dashboard.

## Daily use

- **Add a booking:** click any day (or an hour in week view), or click **New booking**. Type the client, pick the service and the amount fills in. Everything else is under *More details*.
- **Players and money:** under *More details → Players*, add each player and what they paid. Tap *Owes/Paid* per player, or flip *Paid* for the whole booking.
- **Requests:** the *Requests* tab lists what clients sent from the booking page. **Accept** puts it on the calendar with the price filled in, then offers a ready-made confirmation email. **Decline** removes it. Formspree also emails you each new request.
- **Unavailable days:** right-click a day → *Mark unavailable*, or use the link at the bottom of a new booking. Clients can't pick that day. A day with 4 confirmed sessions also closes automatically.
- **Earnings:** week / month / year totals, paid vs. owed, and an export for taxes. Tap *Owed* on a row to mark it paid.
- **Full screen:** the ⋯ menu top right, or press `F`. Other shortcuts: `N` new · `T` today · `←/→` move · `M/W/L` month/week/list.
- On a phone, add `/studio/` to your home screen and it opens like an app.

## Changing services or prices

Edit `services` in `js/booking-config.js` (the public page and the price estimates both read from it). Remember to update the Services section on `index.html` too.

## Photo galleries

Run `supabase/galleries.sql` once in Supabase → SQL Editor (already done for premierstudio). In the studio, open a booking → **Gallery**, drop the full-size photos (the browser uploads small watermarked copies only), set the price and paste the Dropbox link to the full-size photos. Copy the gallery link and send it to the client.

Payments run through the Edge Function `supabase/functions/gallery-pay` (deployed in Supabase → Edge Functions, with "Verify JWT" off). Parents press **Pay**, pay on Stripe Checkout, come back to the gallery and get the Download button; the booking is marked paid. One-time setup: in Stripe → Developers → API keys, create a restricted key with only **Checkout Sessions: Write**, then add it in Supabase → Edge Functions → Secrets as `STRIPE_SECRET_KEY`. The Dropbox link is never sent to the page until Stripe confirms the payment.

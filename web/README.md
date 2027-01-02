# Gym back office demo

A demo for showing one gym owner: a back office on Payload CMS with a year of made-up data, and the gym's public website. Every person, phone number and rupee in it is invented.

| Address | What it is |
|---|---|
| `/admin` | The back office, in Payload's own look: dashboard, follow-ups, check-in, members, leads, payments, plans, staff |
| `/` | The gym's public website. Marketing only: what the gym offers, prices, and a form for a free trial |

## Start

You need Node 24, pnpm 10 and PostgreSQL on `localhost:5432` with an empty database called `gym_demo` that your own OS user can open without a password (`createdb gym_demo`). If Node 24 is not your default version, begin every terminal session with its path, for example with nvm:

```bash
export PATH=~/.nvm/versions/node/v24.24.0/bin:$PATH
```

Then, in this folder:

```bash
cp .env.example .env     # first time only: then set PAYLOAD_SECRET and the five demo passwords in it
pnpm install
pnpm migrate             # creates the tables
pnpm seed                # fills in the demo data; run it again on the day of the demo
pnpm build
pnpm start               # http://127.0.0.1:3310/admin
```

The server listens on this computer only. While changing code use `pnpm dev` instead of build and start (same port, so stop the other one first).

## Log in

With `DEMO_MODE=true` in `.env` the login page is filled in with the owner's details. This only works while the database is `gym_demo`, or one of the test databases, on this computer. With any other database the page stays empty and the server's log says why. The passwords are the `DEMO_..._PASSWORD` values in `.env`, which you choose yourself: the seed refuses empty ones and the placeholder.

| Who | Email | Sees |
|---|---|---|
| Owner, Anita Rao | `DEMO_OWNER_EMAIL` in `.env` | Everything, staff and gym settings |
| Manager, Suresh Iyer | `manager@northline.test` | Everything. Cannot change staff or gym settings |
| Front desk, Kavya | `desk@northline.test` | Members, leads, payments, check-in, follow-ups. No revenue totals, no refunds to give |
| Trainers | `vikram@`, `meera@`, `arun@`, `nisha@northline.test` | Every member of the gym, follow-ups, check-in. No money anywhere |
| The other gym's owner | `owner@southside.test` | Southside Strength only: proof that one gym never sees another's records |

## Reset

```bash
pnpm seed
```

This empties `gym_demo` and writes the same story again, placed around today: history ends yesterday, and today's follow-up list and check-in desk start fresh. It refuses any database that is not on this computer, or not called `gym_demo` or `gym_demo_test` (also with an ending, such as `gym_demo_test_2`). Anyone signed in has to sign in again afterwards, and a demo WhatsApp number has to be entered again. Run it on the morning of the demo, because "plan ends in 3 days" is counted from the day of seeding.

To start from nothing: `dropdb gym_demo && createdb gym_demo && pnpm migrate && pnpm seed`.

## Present

A route that takes about ten minutes. The names are in the data after every seed.

Before you start: seed, sign in as the owner, and put your own mobile number in Gym settings as the demo number. A list remembers the sorting and page size you last chose. 
0. **The website** (`/`), if you want to start there. Ask for a free trial with a made-up number: the request is in Leads at once, with the source Website.
1. **Dashboard** (`/admin`). Four numbers, revenue over time, leads from enquiry to joining, and up to three sentences under "Worth a look". Change the period, pick a trainer or a plan, and they follow. Every number opens the list behind it, with one exception: with a plan chosen, Money due opens no list, because the members list adds up what somebody owes on all their plans. The two Export links give the payments or the leads of the period as CSV. Payload's own cards are below.
2. **Follow-ups.** The most urgent is at the top. Karthik Varma has been away 24 days and is the owner's call. Sneha Pillai (12 days) is a phone call. Farhan Sheikh (8 days) gets a message from his trainer, and Divya Ramesh missed one planned day. Priya Gupta's plan ends in 3 days and Sameer Khanna's today. Anjali Chopra owes ₹500. Joseph Mathew has not agreed to messages, so WhatsApp is switched off for him and a call is offered. Nobody is listed for resting on a day they never planned to train.
3. **WhatsApp.** Press it on any row: the message is written, you can edit it, and the button opens a chat in WhatsApp with the text typed in. The log then says "opened in WhatsApp", never "sent", because only you press send. To show it without messaging a made-up number, put your own Indian mobile number in Gym settings as the demo number: every button then opens a chat with you, and says so.
4. **What the member said.** Note a call for Sneha Pillai and choose "Wants a pause": the plan pauses and its end moves. "Coming back" takes someone off the list for three days, "Wants a call" makes a call-back for their trainer, "No answer" brings them back tomorrow.
5. **Leads.** "Show as a board" puts the stages side by side. Tanvi Mehta is new from Instagram, Gokul Raj is overdue, Asha Kulkarni had a free trial yesterday, Kabir Anand has one tomorrow. Move a card, book a trial, or move one to Joined: the plan and first payment are taken in the same step, also in part.
6. **Check-in.** Type the start of a name and press Enter. When several people match, choose with the arrow keys or type more. Try `imr` for Imran Hussain, whose plan ended two days ago (the visit is recorded and the desk is warned), and `anjali` for Anjali Chopra, who owes money.
7. **A member's page.** What the desk needs is at the top; plans and payments, attendance, follow-ups and measurements fold out. Deepa Lal has a 33-week streak. Arjun Nair has measurements and a refunded session. Rohit Bhatt's plan was ended by a refund. Renew, take a part payment, pause, print a receipt.
8. **Roles.** Sign in as Kavya at the front desk (no revenue), as Vikram, a trainer (no money anywhere), and as `owner@southside.test` (another gym, nothing of Northline).

The three screens work on a phone-sized window, and in Payload's light and dark themes (account menu, top right).

## What is real and what is not

**Real**, stored in PostgreSQL and checked by tests:
- Staff log in with a role, and each gym sees only its own records through the screens, REST and GraphQL.
- Joining, renewing, part payments, refunds, receipts with running numbers, pauses, check-ins, the follow-up log and call-backs. Each change is one database transaction.
- The follow-up list, from the rules in `src/lib/attention.ts`.
- The free-trial form on the website. It adds a lead to the gym whose name is the one in `src/config/gym.ts` (or to the only gym there is). An open lead who asks again is due for a call today, and a member gets a call-back, one at a time. The visitor sees the same answer in every case. It takes at most 100 new leads a day.
- Every dashboard number, from SQL in `src/server/reports.ts`. What each number means is written down in `../docs/metric-definitions.md`.

**Not real, and not pretended:**
- Nothing is sent. WhatsApp buttons open a chat with the text typed in; a person presses send. There is no WhatsApp Business API, no SMS and no email.
- No online payments. Staff record what was paid and how.
- Members do not log in. That can come later.
- One server on one computer: no hosting, no backups, no Google Sheets sync. The next section says what comes first.
- The public website's prices, names and opening hours come from `src/config/gym.ts`, not from the back office.
- All data is invented. Do not enter real members' details into a demo.

## Before real members' data goes in

The demo is safe to show on this computer. These are still missing before a gym's real records go in, or before the back office gets an address on the internet:

- **The first gym.** Nobody can create a gym on the screens. Write a script that makes the gym and its owner in one step. While a gym has no staff yet, somebody who knows its id could register as its owner through Payload's "create first user" page.
- **The website's own details.** The address, phone number, hours and prices in `src/config/gym.ts` are placeholders, so search engines are told not to list the site (`robots` in `src/app/(frontend)/layout.tsx`). Put in the real ones, then take that line out.
- **Protection of the free-trial form.** Its daily limit keeps the lead list from filling up, but one person could use the limit up. With a day's worth of made-up requests they could also find out whether one number is known. Add a limit per network address.
- **Email.** The app sends none, so Payload's link "Forgot password?" is hidden and the owner sets new passwords under Staff.
- **Its own web address in `csrf`** (`src/payload.config.ts`). The list holds this computer's addresses only. At any other address every save would be treated as signed out.
- **A login cookie that only travels over https.** Payload does not mark it as secure by itself.
- **Security headers** in `next.config.ts`, for example against showing the back office inside somebody else's page.
- **Account lockout.** Ten wrong passwords lock an account for ten minutes, so anybody who knows an email address can keep its owner out. Limit the attempts per network address as well.
- **Members who are marked as under 18 later.** New body measurements are refused for them, but the ones taken before stay. Decide whether marking them deletes those.
- **Queries that grow with the years.** The follow-up list loads every visit its members ever made (`src/server/state.ts`), the payments page loads all payments to add them up (`src/admin/payments/PaymentTabs.tsx`), and the members page puts the id of every slipping member into its address (`src/admin/members/MemberTabs.tsx`). Limit the visits by date, and add up in the database.
- **The length of a month's plan.** A first plan from 5 January ends on 5 February, and a renewal from 6 February on 5 March, so the first is a day longer. Plans sold at the end of a month drift: 31 January, 28 February, 28 March. Ask the gym whether that is right.
- **New secrets.** Passwords and a `PAYLOAD_SECRET` that were never in a repository, a chat or a demo, and `DEMO_MODE=false`.
- **Backups**, and one rehearsal of restoring them.

## Check it

```bash
pnpm lint
pnpm typecheck
pnpm test            # 42 rule tests, then about 850 server tests against the database gym_demo_test
pnpm check:numbers   # every dashboard number against independently written SQL, on gym_demo
pnpm build
```

`pnpm test` needs a second empty database, `gym_demo_test` (`createdb gym_demo_test`); it migrates and empties it by itself and never touches `gym_demo`. To use another one, name it in `TEST_DATABASE`. Its name has to start with `gym_demo_test_`. With several of them, test files can run side by side: `TEST_DATABASE=gym_demo_test_2 node --test --test-concurrency=1 tests/actions.test.ts`.

## Where things are

| Path | What |
|---|---|
| `src/collections/` | The data model and who may read or write what |
| `src/access/gym.ts` | The rules that keep each gym and each role to its own records |
| `src/server/actions.ts` | Join, renew, pay, refund, pause, check in, follow up: the only code that writes money and attendance |
| `src/server/reports.ts` | All dashboard SQL |
| `src/server/website.ts` | What the website's form does |
| `src/lib/` | The follow-up, streak and plan rules |
| `src/admin/` | The gym's own screens inside Payload. They use Payload's buttons, labels and colours (`src/admin/styles/admin.css`) and set no theme of their own |
| `src/app/(frontend)/` | The public website |
| `src/seed/` | The demo data |
| `src/migrations/` | The database schema. After `pnpm payload migrate:create`, write the new file's first import as `import { type MigrateDownArgs, type MigrateUpArgs, sql }`, which plain Node needs for the tests. If you make the first migration again, copy the index `leads_open_phone_idx` over by hand, in `up` and in `down`: Payload cannot describe it |
| `tests/`, `checks/` | Server tests and the numbers check |
| `../docs/metric-definitions.md` | What each number on the dashboard means |

## Rules worth knowing

They are a proposal to test with a real gym, not a proven standard.

- Nobody is flagged on a normal rest day. Only a missed planned day starts a follow-up.
- Missed day: light message. 7 days: trainer. 10 days: call. 21 days: owner.
- After a message about missed training, or a call that was answered, no missed-day follow-up for a week. This holds back the missed-day step only: 7 days away is a new step, first offered 1 to 5 days after the missed-day one, depending on the planned days. The two messages can go out on days in a row.
- A call instead of a third message about missed training in 30 days. Messages about a plan ending or money due do not count here.
- A message counts once it was opened in WhatsApp, also when "no answer" is noted: then the next step follows. A call about missed training that nobody answered comes back the next day.
- No absence follow-up, streaks or progress tracking for under-18s.
- A streak counts weeks, and forgives one missed week in any four.
- Time without a plan is not time away: someone who rejoins starts afresh.

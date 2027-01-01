# Gym prototype

A clickable demo for showing one gym owner. All people and numbers are made up.

For the pitch, run this. It is faster, and once built it works without internet.

```bash
pnpm install
pnpm build && pnpm start      # http://localhost:3310
```

While changing things, use `pnpm dev` instead (same address, so stop the other one first).
`pnpm test` checks the follow-up, streak and plan rules.

| Address | Who it is for |
|---|---|
| `/` | The gym's public website |
| `/desk` | Owner, trainers and front desk |
| `/m` | Members, on their phone |

## Before the pitch

- Put the gym's real name, hours, plans, trainers, rewards and website promises in `src/config/gym.ts`, then build again.
- Press **Reset** in the top bar to start the story again.
- Don't enter real members' details. This has no login and no server.

## What is real and what is not

- **Works:** enquiry to member, part payments, check-in, pauses, renewals, the follow-up list, replies, streaks, rewards, workout log.
- **Pretend:** WhatsApp sending and phone scanning. Nothing leaves the browser.
- Data lives in this browser only, so two phones won't see each other. It is rebuilt each day, so "8 days ago" stays true.

## Rules worth knowing

They are in `src/lib/attention.ts` and `src/lib/streak.ts`, and are a proposal to test, not a proven standard.

- Nobody is flagged on a normal rest day. Only a missed planned day starts a follow-up.
- Missed day: light message. 7 days: trainer. 10 days: call. 21 days: owner.
- At most one light message a week, and a call instead of a third message in 30 days.
- No follow-up, streaks or progress tracking for under-18s.
- A streak counts weeks, and forgives one missed week in any four.

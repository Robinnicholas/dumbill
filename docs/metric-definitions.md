# What each dashboard number means

The dashboard, the tests and the `psql` checks all work from this page. If a number is computed differently anywhere, that is a bug in the code or in this page, and one of them has to change.

All SQL for these lives in `web/src/server/reports.ts`.

## Words used below

- **Today** is the calendar day in India (`Asia/Kolkata`) at the moment the page is built.
- **Period** is every day from `from` to `to`, both included. The default is the last 30 days: `today - 29` to `today`.
- **Previous period** is the same number of days ending the day before `from`. For 1 to 30 January it is 2 to 31 December. The two month presets are the exception, because a few days of a month beside the 31 before them read as a collapse:
  - "This month" (`range=month`, the 1st to today) is compared with the same days of the month before: from its 1st to the same date, or to its last day when it is shorter. On 2 January that is 1 to 2 December; on 30 or 31 March it is 1 to 28 February (29 in a leap year).
  - "Last month" (`range=last-month`) is compared with the whole month before it. December is compared with 1 to 30 November.
  - A custom range is always compared with the same number of days before it, also when its days happen to be a month.

  When the previous period would begin before the gym's first plan started (the earliest `memberships.starts_on`), the gym has no full period to compare with: the screen says from which day its records begin, and shows no change and no rise-or-fall insight. The functions still return the previous values.
- A `to` after today is read as today, and a `from` before 2000-01-01 as 2000-01-01.
- **Plan term** is one row of `memberships`: one plan bought once. A renewal is a new row. A plan term refunded before its first day (`cancelled_on` before `starts_on`) never ran: it keeps its row, but it is left out wherever this page says plan term. It covers no day, renews nothing, and does not lapse. Its payment and its refund stay in revenue.
- **A member's lead source** is the `source` of the lead that became that member: the lead of the same gym whose `member_id` is the member. If more than one lead points at the member, only one counts: the one that closed first (earliest `closed_on`, a lead with none last; then earliest `enquired_on`, again with none last; then smallest `id`). The filter and every grouping read the source the same way (`MEMBER_SOURCE` in `reports.ts`), as a lookup for each member and not a join, so two leads cannot make a payment, a plan or a check-in appear twice. So a member has one lead source or none, and nothing is counted twice. A member with no such lead has none, shown as "Not recorded". It is never guessed from anything else.
- A stored **day** is `YYYY-MM-DD` text (for example `memberships.ends_on`). A stored **timestamp** (`payments.paid_at`, `attendance.checked_in_at`) is turned into a day with `(column at time zone 'Asia/Kolkata')::date`.
- Every query is limited to one gym with `gym_id`.
- Money is whole rupees. A refund is a `payments` row with a negative `amount`, so sums take refunds off by themselves.

## Filters

| Filter | URL | Meaning |
|---|---|---|
| Date range | `range=7d`, `30d`, `90d`, `month`, `last-month`, `12m`, or `from=` and `to=` | The period |
| Plan | `plan=<plan id>` | See each number |
| Trainer | `trainer=<user id>` | The member's trainer as recorded now (`members.trainer_id`) |
| Lead source | `source=walk-in`, `website`, `phone`, `instagram`, `referral`, `google` | For numbers about leads, `leads.source`. For numbers about members, plans, money and check-ins, the member's lead source (above): members with none drop out when a source is chosen |
| Payment method | `method=cash`, `upi`, `card`, `bank` | `payments.method` |

A filter changes only the numbers it can apply to. A panel that a chosen filter cannot apply to says so ("Not affected by: lead source").

| Number or chart | Date range | Plan | Trainer | Lead source | Payment method |
|---|---|---|---|---|---|
| Revenue collected; revenue over time, by plan, by method, by lead source; the payments export | yes | yes | yes | yes | yes |
| Active members | as of the period's last day | yes | yes | yes | no |
| New members; members joined against lapsed | yes | yes | yes | yes | no |
| Leads; conversion; lead funnel; leads by source; the leads export | yes | no | no | yes | no |
| Renewal rate | yes | yes | yes | yes | no |
| Money due; plans ending in 7 and 30 days | no: always as of today | yes | yes | yes | no |
| Busy hours | yes | yes | yes | yes | no |
| Act today | no | no | no | no | no |

In every row but the leads row, "lead source" means the member's lead source. Act today is the follow-up list for today and takes no filter; the panel says so.

## Headline numbers

**Revenue collected.** The sum of `payments.amount` for payments whose India day of `paid_at` is in the period.
- Plan filter: only payments whose plan term (`payments.membership_id`) is for that plan. Payments with no plan term are left out.
- Trainer filter: only payments of members with that trainer.
- Source filter: only payments of members with that lead source.
- Method filter: only payments by that method.

**Active members.** Members who have at least one plan term with `starts_on <= D <= ends_on`, where `D` is the last day of the period. Each member counts once. The previous value uses the last day of the previous period.
- Plan filter: the term covering `D` must be for that plan.
- Trainer filter: the member's trainer. Source filter: the member's lead source.
- Terms are read as they stand now. A pause moves a term's end later and a refund can cut it short, so a value for a past day is what today's records say about that day.

**New members.** Plan terms with `kind = 'new'` whose `starts_on` is in the period. Each member has exactly one.
- Plan filter: the term's plan. Trainer filter: the member's trainer. Source filter: the member's lead source.

**Leads.** Leads whose `enquired_on` is in the period.
- Source filter: `leads.source`.

**Lead-to-member conversion.** Of the leads counted above, the share whose `stage` is `joined`. Shown as a percentage with both counts. It follows the enquiry date: a lead who enquired in the period and joined after it still counts as joined. The lead board counts differently, on purpose: its "Joined" column shows leads by the day they joined (`closed_on` in the last 30 days), whenever they enquired. So "Joined 13 in the last 30 days" on the board and "12 of 37 joined" here can both be right. The lead funnel panel says so.

**Renewal rate.** Take the plan terms that are not cancelled (`cancelled_on is null`) and whose `ends_on` is in the period and not after today. A term counts as renewed when the same member has another plan term that starts after this one started (`starts_on` is later). The rate is renewed ÷ ended, shown with both counts.
- Plan filter: the plan of the term that ended. Trainer filter: the member's trainer. Source filter: the member's lead source.

**Money due.** For each plan term that is not cancelled: `price - discount - (sum of all payments.amount with that membership_id)`, and zero if that is negative. Money due is the sum over terms. Also shown: how many members have any. Always as of today; the date range does not apply.
- Plan filter: the term's plan. Trainer filter: the member's trainer. Source filter: the member's lead source.
- With no filter this equals `sum(members.due_amount)`, which `refreshMembers` in `web/src/server/derived.ts` keeps in step.

**Plans ending in 7 days / in 30 days.** Members whose latest plan term (the one with the greatest `ends_on`; stored as `members.plan_ends_on`) ends on a day from today to today + 7 (or today + 30), both included. The 30-day number includes the 7-day one. Always as of today.
- Plan filter: the member's current plan (`members.plan_id`). Trainer filter: the member's trainer. Source filter: the member's lead source.

## Charts

**Steps on time charts.** A period of up to 31 days is drawn by day, up to 182 days by week (Monday to Sunday), longer by month. Each step is named by the first of its days that lies inside the period, so a first week cut short on a Wednesday is named by that Wednesday. The first and last steps only hold days inside the period. Steps with nothing in them are still returned, with zeros.

**Revenue over time.** Revenue collected (above), per step, split by `payments.kind`: `new`, `renewal`, `other`. A refund carries the kind of the payment it gives back.

**Revenue by plan.** Revenue collected, grouped by the plan of the payment's plan term. Payments with no plan term form one group, "Other sales". Groups that come to zero are left out.

**Revenue by payment method.** Revenue collected, grouped by `payments.method`.

**Revenue by lead source.** Revenue collected, grouped by the paying member's lead source. Members with no lead on record form one group, "Not recorded". Each payment is in exactly one group, so the groups add up to revenue collected. Groups that come to zero are left out. Beside each amount: how many different members paid (members with at least one payment above zero in that group; a refund is not a payment here). For the owner and the manager only.

**Lead funnel.** Of the leads that enquired in the period (source filter applies):
- Enquired: all of them.
- Contacted: `contacted_on` is filled in.
- Trial booked: `trial_on` is filled in.
- Joined: `stage = 'joined'`.
- Lost: `stage = 'lost'`, shown beside the funnel, not as a step.

The steps are not strictly nested: a walk-in can join without a trial.

**Leads and conversion by source.** For each source, the leads that enquired in the period and how many of them have `stage = 'joined'`.

**Members joined against lapsed.** Per step:
- Joined: plan terms with `kind = 'new'` and `starts_on` in the step.
- Lapsed: plan terms with `ends_on` in the step and before today, whose member has no plan term that starts later. Cancelled terms count here, on the day they were cut short.
- Plan filter: the term's plan. Trainer filter: the member's trainer. Source filter: the member's lead source.

**Busy hours by weekday.** Check-ins whose `day` is in the period, counted by weekday of `day` (0 is Sunday) and by the hour of `checked_in_at` in India.
- Plan filter: the member's current plan. Trainer filter: the member's trainer. Source filter: the member's lead source.

## Insights

An insight says something the tiles and charts above do not show at a glance. Each is one sentence built from the filtered numbers, and states the numbers it rests on. Rules for all of them:
- No sentence says why something happened, and none gives advice the data cannot support.
- An insight that does not pass its own sample rule below is left out. When none passes, the panel says there is not enough data in this period. It never shows filler.
- Nothing with money is shown to the front desk or to trainers.
- They are listed in the order below, and each links to the list behind it where a list can show the same records.

The numbers behind them, each a function in `web/src/server/reports.ts`:

**1. Paying but not coming** (`notVisiting`). The last 14 days are today and the 13 days before it. Counted: plan terms that cover today (`starts_on <= today <= ends_on`, the rule of active members) and were not cancelled (a plan ended by a refund today has been paid back), of members who
- also have a plan term covering the first of those 14 days, so they did not join or come back within them,
- have no pause that touches those days (`pauses.from <= today` and `pauses.until >=` the first day), and
- have no check-in on any of those days (`attendance.day`).

The term that covers the first of the 14 days may be one that was later cancelled: the member was a member on that day, which is all that line asks.

Given: how many different members, and what their plans are worth: the sum of `price - discount` of those terms. Always as of today. Plan filter: the term's plan. Trainer filter: the member's trainer. Source filter: the member's lead source. Shown when there is at least 1 such member. The link opens exactly these members, by name, with every filter; above 100 members there is no link. The front desk and trainers see the count without the money. This is not the follow-up list: that list works from each member's own training days and what has already been said to them.

**2. Money at stake in plans ending soon** (`endingWorth`). The members counted in "Plans ending in 30 days", with what their ending plans are worth: for each, `price - discount` of their latest plan term (greatest `ends_on`, then greatest `starts_on`), the term `members.plan_ends_on` is taken from. If that term was cancelled (a plan ended by a refund ends on the day of the refund, so its member is among "ending" for that one day), it is worth nothing here: the money has already gone back. Same filters as "Plans ending in 30 days". Shown when there is at least 1 member. Owner and manager only.

**3. Old money due** (`oldMoneyDue`). Money due (as defined above, per plan term) on terms sold more than 30 days ago (`sold_on < today - 30`), and how many different members owe it. Given beside all money due. Same filters as money due. Shown when the old amount is above zero. Owner and manager only.

**4. Revenue for each paying member, by lead source.** From "Revenue by lead source": amount ÷ members for each source, in the period. It is not what a member is worth over their whole time at the gym. "Not recorded" is not a source and is left out. The source with the highest value is named with its amount and member count, beside the lowest. Shown when at least two sources have 10 or more paying members each in the period; only those sources are compared. Left out when the highest and the lowest come to the same whole rupee. Not shown when a source filter is chosen. Owner and manager only.

**5. Renewal by trainer** (`renewalByTrainer`). The renewal rate (as defined above), worked out for each trainer's members separately (`members.trainer_id` as recorded now; only staff of this gym). Every filter of the renewal rate applies: date range, plan, source, and trainer, which leaves that one trainer. Shown when at least two trainers each have 20 or more ended plans in the period; only those trainers are listed, highest rate first, each with both counts. Not shown when a trainer filter is chosen.

**6. Quietest hours.** From busy hours, with all weekdays added together by hour of the day. The gym keeps no opening hours on record, so the hours in use are read from the check-ins: from the first to the last hour that holds at least 1% of the period's check-ins. Within them, the three hours in a row with the fewest check-ins are named, with their count and share of all check-ins. Shown when the period has at least 200 check-ins and the hours in use are at least 6. If two stretches tie, the earlier one is named.

## Who sees what

Revenue, revenue charts (by lead source too), money due, the money insights and the payments export are for the owner and the manager. The front desk and trainers get the same page without them.

import { TrialForm } from "@/components/trial-form";
import { gym, rupees } from "@/config/gym";

export default function Home() {
  return (
    <main className="flex-1 bg-sheet">
      <section className="relative overflow-hidden bg-floor text-white">
        <BigPlate />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-5 py-14 sm:px-8 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-center lg:py-24">
          <div>
            <p className="font-semibold text-white/80">{gym.name}</p>
            <h1 className="display mt-4 text-[2.75rem] leading-none sm:text-6xl lg:text-7xl">
              {gym.website.headline}
            </h1>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-white/80">
              {gym.website.intro}
            </p>
          </div>
          <TrialForm />
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-24">
        <h2 className="display text-3xl sm:text-4xl">Your first 30 days</h2>
        <dl className="mt-8 border-t border-line">
          {gym.website.firstMonth.map((s) => (
            <div key={s.when} className="grid gap-1 border-b border-line py-5 sm:grid-cols-[14rem_1fr] sm:gap-8">
              <dt className="text-lg font-bold">{s.when}</dt>
              <dd className="max-w-xl text-lg text-steel">{s.what}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="bg-chalk">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 lg:py-24">
          <h2 className="display text-3xl sm:text-4xl">Plans</h2>
          <ul className="mt-8 grid gap-4 md:grid-cols-3">
            {gym.plans.map((p) => (
              <li key={p.id} className="rounded-2xl border border-line bg-sheet p-6">
                <p className="text-lg font-bold">{p.name}</p>
                <p className="display mt-3 text-4xl">{rupees(p.price)}</p>
                <p className="mt-2 text-steel">
                  {p.months > 1 ? `${rupees(Math.round(p.price / p.months))} a month` : "Pay month by month"}
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-5 text-steel">{gym.website.planNote}</p>
        </div>
      </section>

      <footer className="mx-auto grid max-w-6xl gap-8 px-5 py-14 sm:px-8 md:grid-cols-[1fr_auto_auto] md:gap-16">
        <div>
          <p className="display text-2xl">{gym.name}</p>
          <p className="mt-2 text-steel">{gym.address}</p>
        </div>
        <dl>
          {gym.hours.map((h) => (
            <div key={h.days} className="mb-2">
              <dt className="font-semibold">{h.days}</dt>
              <dd className="text-steel">{h.time}</dd>
            </div>
          ))}
        </dl>
        <div>
          <p className="font-semibold">Call or WhatsApp</p>
          <p className="text-steel">{gym.phone}</p>
        </div>
      </footer>
    </main>
  );
}

function BigPlate() {
  return (
    <svg
      viewBox="0 0 400 400"
      className="absolute -bottom-40 -left-44 w-[34rem] opacity-90 lg:-bottom-64 lg:-left-60 lg:w-[46rem]"
      aria-hidden
    >
      <circle cx="200" cy="200" r="200" fill="#22262a" />
      <circle cx="200" cy="200" r="186" fill="none" stroke="#2f3439" strokeWidth="3" />
      <circle cx="200" cy="200" r="120" fill="none" stroke="#2f3439" strokeWidth="26" />
      <circle cx="200" cy="200" r="46" fill="#2f3439" />
      <circle cx="200" cy="200" r="20" fill="#17191c" />
    </svg>
  );
}

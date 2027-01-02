"use client";

import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { linkTo, type Choice } from "./topics.ts";

interface Option {
  id: string;
  label: string;
}

interface Props {
  choice: Choice;
  /** Whose rows are this person's own. */
  own: string | null;
  people: Option[];
  topics: Option[];
}

/** Whose follow-ups are shown, and what they are about. Both live in the address. */
export function Narrow({ choice: loaded, own, people, topics }: Props) {
  const router = useRouter();
  const [, startTransition] = useTransition();
  const [choice, showChoice] = useOptimistic(loaded);

  function pick(next: Choice) {
    startTransition(() => {
      showChoice(next);
      router.push(linkTo(next, own), { scroll: false });
    });
  }

  return (
    <div className="fu-filters" role="group" aria-label="Filters">
      <select className="gym-select" aria-label="Who should act" value={choice.who} onChange={(event) => pick({ ...choice, who: event.target.value })}>
        <Options list={people} />
      </select>
      <select
        className="gym-select"
        aria-label="What it is about"
        value={choice.about}
        onChange={(event) => pick({ ...choice, about: event.target.value as Choice["about"] })}
      >
        <Options list={topics} />
      </select>
    </div>
  );
}

function Options({ list }: { list: Option[] }) {
  return list.map(({ id, label }) => (
    <option key={id} value={id}>
      {label}
    </option>
  ));
}

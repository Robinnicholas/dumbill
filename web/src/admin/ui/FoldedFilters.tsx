"use client";

import { useListQuery } from "@payloadcms/ui";
import { useEffect, useRef, useState } from "react";

/** The list whose filter panel was last unfolded by hand. It stays open while its filters are being worked on. */
let unfolded: string | null = null;

/**
 * Payload unfolds its filter panel whenever a list arrives with filters in its address, so a quick
 * filter or a link from the dashboard would push the list down. This keeps it folded until asked for.
 */
export function FoldedFilters() {
  const mark = useRef<HTMLSpanElement>(null);
  const { collectionSlug = "" } = useListQuery();
  const [folded, setFolded] = useState(unfolded !== collectionSlug);

  useEffect(() => {
    const button = mark.current?.closest(".collection-list")?.querySelector<HTMLButtonElement>("#toggle-list-filters");
    if (!button) return;
    const isOpen = () => button.getAttribute("aria-expanded") === "true";
    // Payload believes it is open. Pressing its button, which starts out disabled, brings the two in line.
    const fold = () => {
      if (unfolded !== collectionSlug && isOpen() && !button.disabled) button.click();
    };
    const enabled = new MutationObserver(fold);
    enabled.observe(button, { attributeFilter: ["disabled"] });
    fold();
    const onPress = (event: MouseEvent) => {
      if (!event.isTrusted) return;
      unfolded = isOpen() ? null : collectionSlug;
      setFolded(false);
    };
    button.addEventListener("click", onPress);
    return () => {
      enabled.disconnect();
      button.removeEventListener("click", onPress);
    };
  }, [collectionSlug]);

  return <span ref={mark} hidden className={folded ? "gym-folded" : undefined} />;
}

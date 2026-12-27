"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Takes focus when its step arrives, so a screen reader starts at the top of it. */
export function StepHeading({
  eyebrow,
  children,
  focus = true,
}: {
  eyebrow?: string;
  children: ReactNode;
  focus?: boolean;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus({ preventScroll: true });
  }, [focus]);
  return (
    <>
      {eyebrow && <p className="mb-2 text-base text-muted-foreground sm:text-lg">{eyebrow}</p>}
      <h1 ref={ref} tabIndex={-1} className="welcome-heading text-balance outline-none">
        {children}
      </h1>
    </>
  );
}

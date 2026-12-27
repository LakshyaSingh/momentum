"use client";

import { useEffect } from "react";

/** Someone who already has data: note it, so Home does not look again. */
export function RememberWelcome({ cookie }: { cookie: string }) {
  useEffect(() => {
    document.cookie = cookie;
  }, [cookie]);
  return null;
}

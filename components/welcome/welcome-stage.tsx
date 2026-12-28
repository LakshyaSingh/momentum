"use client";

import { useEffect, useRef } from "react";
import { stageBus } from "@/components/landing/stage/bus";
import type { SceneName } from "@/components/landing/stage/layouts";
import type { SceneDef } from "@/components/landing/stage/engine";

export const WELCOME_SCENES = ["goal", "page", "year"] as const satisfies readonly SceneName[];

/** Words sit on the left (or below, on a phone), so every subject sits opposite. */
const SHOTS: Partial<Record<SceneName, SceneDef>> = {
  page: {
    wide: { az: -24, el: 7, w: 28, h: 23, at: [0, 0, 0], rect: [0.54, 0.14, 0.97, 0.9] },
    tall: { az: -16, el: 6, w: 29, h: 23, at: [0, 0, 0], rect: [0.1, 0.09, 0.9, 0.34] },
    drift: (shot, l) => { shot.az += l * 14; },
  },
  year: {
    wide: { az: 26, el: 30, w: 24, h: 12, at: [20, 1.4, 0], rect: [0, 0.52, 1, 0.96] },
    tall: { az: 40, el: 34, w: 13, h: 12, at: [22, 1.4, 0], rect: [0, 0.56, 1, 0.96] },
  },
};

/** A short phone: the subject shrinks so the step's button stays on screen. */
const COMPACT: typeof SHOTS = {
  goal: {
    wide: { az: 20, el: -7, w: 24, h: 24, at: [0, 0, 0], rect: [0.52, 0.14, 0.96, 0.9] },
    tall: { az: 12, el: -6, w: 24, h: 24, at: [0, 0, 0], rect: [0.1, 0.1, 0.9, 0.29] },
  },
  page: {
    ...SHOTS.page!,
    tall: { az: -16, el: 6, w: 29, h: 23, at: [0, 0, 0], rect: [0.1, 0.11, 0.9, 0.28] },
  },
  year: SHOTS.year,
};

/**
 * The landing page's 371 blocks, played one step at a time. three.js loads
 * after the words are on screen, and every step is complete without it.
 */
export function WelcomeStage({ step }: { step: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const current = useRef(step);
  useEffect(() => {
    current.current = step;
  }, [step]);

  useEffect(() => {
    const root = document.documentElement;
    let dispose: (() => void) | undefined;
    let cancelled = false;

    import("@/components/landing/stage/engine")
      .then(({ createStage }) => {
        if (cancelled || !canvas.current) return;
        const el = canvas.current;
        const compact = window.matchMedia("(max-height: 740px)");
        dispose = createStage({
          canvas: el,
          sections: WELCOME_SCENES.map((scene) => ({ el, scene })),
          labels: [],
          // Matches the `compact:` variant in tailwind.config.ts.
          shots: () => (compact.matches ? COMPACT : SHOTS),
          cue: () => ({ index: current.current, local: current.current === 1 ? stageBus.read : 0 }),
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          onReady: () => {
            root.dataset.stage = "ready";
          },
        });
      })
      .catch(() => {
        root.dataset.stage = "none";
      });

    return () => {
      cancelled = true;
      dispose?.();
      delete root.dataset.stage;
      stageBus.today = false;
      stageBus.read = 0;
    };
  }, []);

  // Scrolls with the words, so a short screen never slides text over it.
  // The wrapper clips it: the canvas is taller than a phone's first screen.
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <canvas ref={canvas} className="stage-canvas" style={{ position: "absolute" }} />
    </div>
  );
}

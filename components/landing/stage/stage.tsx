"use client";

import { useEffect, useRef } from "react";
import { FUNNEL } from "./bus";
import type { SceneName } from "./layouts";

/**
 * The fixed 3D layer behind the page. Sections opt in with `data-scene`; the
 * engine reads where they are and moves the blocks between scenes as you
 * scroll. three.js loads after the text is on screen, and the page is complete
 * without it: with no WebGL, `data-stage="none"` reveals plain screenshots.
 */
export function Stage() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    let dispose: (() => void) | undefined;
    let cancelled = false;

    import("./engine")
      .then(({ createStage }) => {
        if (cancelled || !canvas.current || !labels.current) return;
        const sections = [...document.querySelectorAll<HTMLElement>("[data-scene]")].map((el) => ({
          el,
          scene: el.dataset.scene as SceneName,
        }));
        dispose = createStage({
          canvas: canvas.current,
          sections,
          labels: [...labels.current.children] as HTMLElement[],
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
    };
  }, []);

  return (
    <>
      <canvas ref={canvas} aria-hidden className="stage-canvas" />
      <div aria-hidden className="stage-edge" />
      <div ref={labels} aria-hidden className="pointer-events-none fixed inset-0 z-[1]">
        {FUNNEL.map((stage) => (
          <div
            key={stage.label}
            className="absolute left-0 top-0 whitespace-nowrap text-center opacity-0"
          >
            <p className="text-lg font-semibold tabular-nums tracking-tight sm:text-2xl">{stage.count}</p>
            <p className="text-xs text-muted-foreground max-[359px]:text-[10px] max-[359px]:tracking-tighter sm:text-sm">{stage.label}</p>
          </div>
        ))}
      </div>
    </>
  );
}

"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import { Play } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The product film behind its poster. The 7 MB file is not requested until
 * someone presses play, and it pauses when scrolled away so the sound never
 * outlives the picture.
 */
export function Film({ playing, onPlay }: { playing: boolean; onPlay: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const video = ref.current;
    if (!playing || !video) return;
    video.focus({ preventScroll: true });
    // Refused only where the browser blocks sound; the controls are there.
    video.play().catch(() => {});
    // It can be started from the hero, before it has scrolled into view.
    let seen = false;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) seen = true;
      else if (seen) video.pause();
    });
    observer.observe(video);
    return () => observer.disconnect();
  }, [playing]);

  const frame = "relative aspect-video w-full overflow-hidden rounded-2xl border border-border bg-black sm:rounded-3xl";

  return (
    <figure className="mx-auto w-full max-w-[min(72rem,calc((100svh-9rem)*16/9))]">
      {playing ? (
        <div className={frame}>
          <video
            ref={ref}
            src="/landing/film.mp4"
            poster="/landing/film-poster-violet.webp"
            controls
            playsInline
            preload="metadata"
            aria-label="Momentum film. Music and on-screen words, no speech."
            className="absolute inset-0 size-full object-contain"
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={onPlay}
          aria-label="Play the Momentum film, 32 seconds"
          className={cn(
            frame,
            "group block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background",
          )}
        >
          <Image
            src="/landing/film-poster-violet.webp"
            alt=""
            fill
            sizes="(min-width: 1200px) 1152px, 100vw"
            className="object-cover"
          />
          <span className="absolute bottom-3 right-3 inline-flex size-11 items-center justify-center gap-2 rounded-full bg-black text-[15px] font-medium text-white transition-transform duration-200 ease-out group-hover:scale-[1.03] group-active:scale-[0.98] sm:bottom-6 sm:left-6 sm:right-auto sm:h-12 sm:w-auto sm:px-6 short:!bottom-3 short:!left-auto short:!right-3 short:!size-11 short:!px-0">
            <Play aria-hidden className="size-4 fill-current" />
            <span className="hidden sm:inline short:!hidden">Play the film</span>
            <span className="hidden tabular-nums text-white/70 sm:inline short:!hidden">0:32</span>
          </span>
        </button>
      )}
      <figcaption className="mx-auto mt-3 w-fit text-balance rounded-2xl bg-background/85 px-3 py-1 text-center text-xs text-muted-foreground">
        Music:{" "}
        <a href="https://incompetech.com" className="underline underline-offset-2 hover:text-foreground">
          &ldquo;Tech Live&rdquo; by Kevin MacLeod
        </a>
        ,{" "}
        <a
          href="https://creativecommons.org/licenses/by/4.0/"
          className="underline underline-offset-2 hover:text-foreground"
        >
          CC BY 4.0
        </a>
        , edited
      </figcaption>
    </figure>
  );
}

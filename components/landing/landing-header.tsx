"use client";

import { useState } from "react";
import Link from "next/link";
import { motion, useMotionValueEvent, useScroll, useTransform, type MotionValue } from "framer-motion";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

function Day({ index, progress }: { index: number; progress: MotionValue<number> }) {
  const opacity = useTransform(progress, [index / 7, (index + 1) / 7], [0.18, 1]);
  return <motion.span style={{ opacity }} className="size-2 rounded-[2px] bg-foreground" />;
}

/** The mark is a week. It fills in as you move down the page. */
export function LandingHeader() {
  const { scrollYProgress } = useScroll();
  // The hero and the last section have their own button.
  const [between, setBetween] = useState(false);
  useMotionValueEvent(scrollYProgress, "change", (v) => setBetween(v > 0.04 && v < 0.96));
  return (
    <header className="landing-header fixed inset-x-0 top-0 z-30">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between px-6 sm:px-10">
        <Link href="/" className="flex items-center gap-3 rounded-full text-[15px] font-semibold tracking-tight">
          Momentum
          <span aria-hidden className="flex gap-[3px]">
            {Array.from({ length: 7 }, (_, i) => (
              <Day key={i} index={i} progress={scrollYProgress} />
            ))}
          </span>
        </Link>
        <nav aria-label="Account" className="flex items-center gap-1 sm:gap-2">
          <div
            inert={!between}
            className="hidden transition-opacity duration-300 sm:block"
            style={{ opacity: between ? 1 : 0 }}
          >
            <Button asChild size="sm" className="text-sm">
              <Link href="/sign-up">Start your streak</Link>
            </Button>
          </div>
          <ThemeToggle />
          <Button asChild variant="ghost" size="sm" className="text-sm">
            <Link href="/sign-in">Sign in</Link>
          </Button>
        </nav>
      </div>
    </header>
  );
}

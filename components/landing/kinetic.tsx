"use client";

import { useRef } from "react";
import { motion, useReducedMotion, useScroll, useTransform, type MotionValue } from "framer-motion";
import { EASE_OUT } from "@/lib/motion";
import { cn } from "@/lib/utils";

/** Section heading whose words rise out of the line as it arrives. */
export function Heading({
  children,
  className,
  low = false,
}: {
  children: string;
  className?: string;
  /** The heading rests in the lower part of the screen, so it must not wait to reach the top. */
  low?: boolean;
}) {
  const reduce = useReducedMotion();
  const words = children.split(" ");
  return (
    <motion.h2
      aria-label={children}
      initial={reduce ? false : "hidden"}
      whileInView="shown"
      viewport={{ once: true, amount: 0.6, margin: low ? "0px" : "0px 0px -35% 0px" }}
      transition={{ staggerChildren: 0.06 }}
      className={cn("landing-heading text-balance", className)}
    >
      {words.map((word, i) => (
        <span key={i} aria-hidden className="inline-block overflow-hidden pb-[0.14em] align-bottom -mb-[0.14em]">
          <motion.span
            className="inline-block"
            variants={{ hidden: { y: "110%" }, shown: { y: 0 } }}
            transition={{ duration: 0.8, ease: EASE_OUT }}
          >
            {word}
            {i < words.length - 1 ? "\u00a0" : ""}
          </motion.span>
        </span>
      ))}
    </motion.h2>
  );
}

function Word({ word, at, step, progress }: { word: string; at: number; step: number; progress: MotionValue<number> }) {
  const opacity = useTransform(progress, [at, at + step * 3], [0, 1]);
  return <motion.span style={{ opacity }}>{word} </motion.span>;
}

/**
 * A paragraph that appears word by word at reading pace. Words still to come
 * are hidden: they are down where the blocks are, and dim text over them is noise.
 */
export function ReadAlong({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 0.62", "end 0.5"] });
  const words = text.split(" ");
  const step = 1 / (words.length + 3);
  return (
    <p ref={ref} className={className}>
      {words.map((word, i) => (
        <Word key={i} word={word} at={i * step} step={step} progress={scrollYProgress} />
      ))}
    </p>
  );
}

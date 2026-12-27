import type { Metadata } from "next";
import { LandingHeader } from "@/components/landing/landing-header";
import { LandingSections } from "@/components/landing/sections";
import { Stage } from "@/components/landing/stage/stage";
import { displayFont } from "@/lib/display-font";

export const metadata: Metadata = {
  title: "Momentum: a job application tracker built on one habit",
  description:
    "Paste a link to log an application, hit a daily goal, keep a streak, and see which stage goes quiet. Free, and it works with Claude.",
};

export default function MarketingPage() {
  return (
    <div className={`${displayFont.variable} landing relative`}>
      <Stage />
      <LandingHeader />
      <LandingSections />
    </div>
  );
}

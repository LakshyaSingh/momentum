import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { welcomeCookie } from "@/lib/welcome";
import { displayFont } from "@/lib/display-font";
import { TimezoneSync } from "@/components/settings/timezone-sync";
import { WelcomeFlow } from "@/components/welcome/welcome-flow";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Welcome" };

/** The goal a new account starts with in the database, before anyone chose it. */
const UNCHOSEN_GOAL = 5;

export default async function WelcomePage() {
  const user = await requireUser();
  return (
    <div className={`${displayFont.variable} landing relative min-h-svh`}>
      {/* Today has to mean the person's own today before anything is logged. */}
      <TimezoneSync timezone={user.timezone} />
      <WelcomeFlow
        cookie={welcomeCookie(user.id)}
        firstName={user.name?.trim().split(/\s+/)[0] ?? null}
        initialGoal={user.dailyGoal === UNCHOSEN_GOAL ? 3 : user.dailyGoal}
      />
    </div>
  );
}

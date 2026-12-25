import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ChevronRight, ExternalLink } from "lucide-react";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { GlassCard } from "@/components/glass/glass-card";
import { StatusPill } from "@/components/applications/status-pill";
import { StatusTimeline } from "@/components/applications/status-timeline";
import { safeTimezone } from "@/lib/application-stats";
import { responseReceivedForStatus } from "@/lib/response-received";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ScrollReveal } from "@/components/motion/scroll-reveal";

export const dynamic = "force-dynamic";

export default async function ApplicationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await requireUser();
  const app = await prisma.application.findFirst({
    where: { id, userId: user.id },
    include: {
      events: { orderBy: { occurredAt: "asc" } },
    },
    omit: { jobDescription: false },
  });
  if (!app) notFound();
  const timeZone = safeTimezone(user.timezone);

  return (
    <div className="space-y-8">
      <Button asChild variant="ghost" size="sm" className="-ml-3">
        <Link href="/applications">
          <ArrowLeft className="size-4" /> All applications
        </Link>
      </Button>

      <ScrollReveal as="header" className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <StatusPill status={app.status} />
          {responseReceivedForStatus(app.status) && (
            <span className="text-xs text-muted-foreground">Response received</span>
          )}
        </div>
        <h1 className="text-display-md font-semibold tracking-tight">{app.role}</h1>
        <div className="flex flex-wrap items-center gap-3 text-muted-foreground">
          <span className="text-lg text-foreground/80">{app.company}</span>
          {app.location && <span>· {app.location}</span>}
          {app.jobLink && (
            <a
              href={app.jobLink}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sm hover:text-foreground"
            >
              View posting <ExternalLink className="size-3.5" />
            </a>
          )}
        </div>
      </ScrollReveal>

      <ScrollReveal delay={0.05}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <DetailItem label="Applied">{formatDate(app.applicationDate, { timeZone })}</DetailItem>
          <DetailItem label="Salary">{app.salary ?? "-"}</DetailItem>
          <DetailItem label="Recruiter">{app.recruiter ?? "-"}</DetailItem>
          <DetailItem label="Referral">{app.referral ?? "-"}</DetailItem>
          <DetailItem label="Follow-up">
            {app.followUpDate ? formatDate(app.followUpDate, { timeZone }) : "-"}
          </DetailItem>
          <DetailItem label="Interview stage">{app.interviewStage ?? "-"}</DetailItem>
        </div>
      </ScrollReveal>

      {app.notes && (
        <ScrollReveal>
          <GlassCard className="p-6">
            <h2 className="mb-2 text-sm font-medium text-muted-foreground">Notes</h2>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{app.notes}</p>
          </GlassCard>
        </ScrollReveal>
      )}

      <ScrollReveal>
        <GlassCard className="p-6">
          <StatusTimeline
            applicationId={app.id}
            timeZone={timeZone}
            events={app.events.map((event) => ({
              id: event.id,
              status: event.status,
              occurredAt: event.occurredAt.toISOString(),
              note: event.note,
            }))}
          />
        </GlassCard>
      </ScrollReveal>

      {app.jobDescription && (
        <ScrollReveal>
          <GlassCard className="p-6">
            <details className="group">
              <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground [&::-webkit-details-marker]:hidden">
                <ChevronRight className="size-4 transition-transform duration-200 group-open:rotate-90" />
                Job description
              </summary>
              <p className="mt-3 max-w-prose whitespace-pre-wrap text-sm leading-relaxed">
                {app.jobDescription}
              </p>
            </details>
          </GlassCard>
        </ScrollReveal>
      )}
    </div>
  );
}

function DetailItem({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <GlassCard className="p-4">
      <div className="text-xs uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1 text-sm font-medium">{children}</div>
    </GlassCard>
  );
}

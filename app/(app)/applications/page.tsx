import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { QuickAdd } from "@/components/applications/quick-add";
import { ApplicationsTabsView } from "@/components/applications/applications-tabs-view";
import { DeclarativeGlassSceneRegistration } from "@/components/glass/declarative-glass-scene";
import { ApplicationsGlassScene } from "@/components/glass/primary-route-glass-scenes";
import { parseApplicationsQuery, toApplicationRow } from "@/lib/applications-list";
import { loadApplicationsPage } from "@/lib/applications-page-data";
import { toQueuedJobRow } from "@/lib/queued-jobs";

export const dynamic = "force-dynamic";

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const query = parseApplicationsQuery(params);
  const { totalAll, filteredTotal, page, apps, queuedJobs } = await loadApplicationsPage(
    user.id,
    query,
  );

  const rows = apps.map(toApplicationRow);
  const queuedRows = queuedJobs.map(toQueuedJobRow);
  const queuedCount = queuedRows.length;

  return (
    <div className="space-y-8">
      <DeclarativeGlassSceneRegistration id="applications">
        <ApplicationsGlassScene
          rows={rows}
          queuedRows={queuedRows}
          total={totalAll}
          filteredTotal={filteredTotal}
          queuedCount={queuedCount}
          query={{ ...query, page }}
        />
      </DeclarativeGlassSceneRegistration>
      <Suspense fallback={null}>
        <ApplicationsTabsView
          rows={rows}
          queuedRows={queuedRows}
          filteredTotal={filteredTotal}
          totalAll={totalAll}
          query={{ ...query, page }}
          quickAdd={<QuickAdd />}
        />
      </Suspense>
    </div>
  );
}

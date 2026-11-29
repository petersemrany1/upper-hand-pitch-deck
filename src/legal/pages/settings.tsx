// Ported from the Legal app (family-law-floater/src/routes/_authenticated/settings.tsx). Re-run the port script to refresh.
import { useQuery } from "@tanstack/react-query";

import { StaffNameCard } from "@/legal/components/settings/staff-name-card";
import { ExportTranscriptsCard } from "@/legal/components/settings/export-transcripts-card";
import { StaffCard } from "@/legal/components/settings/staff-card";
import { settingsFolder } from "@/components/settings/settings-folders";
import { fetchCurrentStaff } from "@/legal/lib/client-leads";

// Rendered inside the Upper Hand portal when Legal is selected.
import { legalRoute } from "@/legal/bridge/route";
export { SettingsPage as LegalPage };
export const Route = legalRoute({
  head: () => ({
    meta: [
      { title: "Settings — Bold Portal" },
      {
        name: "description",
        content: "Manage the Legal Group portal: outbound number pool and account settings.",
      },
      { property: "og:title", content: "Settings — Bold Portal" },
      {
        property: "og:description",
        content: "Manage the Legal Group portal: outbound number pool and account settings.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const staff = useQuery({ queryKey: ["current-staff"], queryFn: fetchCurrentStaff });
  const isAdmin = staff.data?.role === "admin";
  const folder = settingsFolder(Route.useSearch().folder);

  return (
    <div className="w-full min-w-0 space-y-4">

      {staff.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : isAdmin ? (
        <>
          {folder === "general" && <StaffNameCard />}
          {folder === "team" && <StaffCard />}
          {folder === "tools" && <ExportTranscriptsCard />}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">
          There are no settings available for your account.
        </p>
      )}
    </div>
  );
}

import { createFileRoute, notFound } from "@tanstack/react-router";
import { Workspace } from "@/components/meta-ads/Workspace";
import { createPreviewApi, sampleReport } from "@/lib/meta-ads/preview";
const demo = { api: createPreviewApi, sample: sampleReport };
export const Route = createFileRoute("/meta-ads-preview")({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  component: () => <Workspace owner="preview" demo={demo} />,
});

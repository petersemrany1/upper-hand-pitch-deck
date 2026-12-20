import { createFileRoute, redirect } from "@tanstack/react-router";
import { readView } from "@/lib/ad-doctor/workspace";

export const Route = createFileRoute("/_dashboard/ad-doctor")({
  validateSearch: readView,
  beforeLoad: ({ search }) => {
    const { account, ...view } = search;
    const params = new URLSearchParams({
      biz: account === "legal" ? "legal" : "hair",
      view: view.view ?? "ads",
    });
    if (account === "partners") params.set("numbers", "partners");
    for (const [key, value] of Object.entries(view))
      if (value !== undefined) params.set(key, String(value));
    throw redirect({ href: "/numbers?" + params, replace: true });
  },
});

import { createFileRoute } from "@tanstack/react-router";
import { Numbers } from "@/components/numbers/Numbers";
export const Route = createFileRoute("/_dashboard/numbers")({
  head: () => ({
    meta: [{ title: "Numbers | BOLD" }, { name: "robots", content: "noindex" }],
  }),
  component: () => <Numbers business="hair" />,
});

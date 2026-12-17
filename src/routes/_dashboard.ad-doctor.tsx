import { createFileRoute } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { AdDoctor } from "@/components/ad-doctor/AdDoctor";
export const Route = createFileRoute("/_dashboard/ad-doctor")({
  head: () => ({ meta: [{ title: "Ad Doctor | BOLD" }] }),
  component: DoctorPage,
});
function DoctorPage() {
  const { user, role, ready } = useAuth();
  if (!ready) return <p>Checking access…</p>;
  if (!user || role !== "admin")
    return <p>Ad Doctor is for administrators only.</p>;
  return <AdDoctor key={user.id} owner={user.id} />;
}

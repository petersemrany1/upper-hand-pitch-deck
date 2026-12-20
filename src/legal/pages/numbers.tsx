import { useRouteContext } from "@/legal/runtime/router";
import { Numbers } from "@/components/numbers/Numbers";
import { legalRoute } from "@/legal/bridge/route";
export const Route = legalRoute({
  head: () => ({meta:[{title:"Numbers | BOLD"},{name:"robots",content:"noindex"}]}),
  component: LegalPage,
});
export function LegalPage(){
 const {role}=useRouteContext({from:"/_authenticated"});
 return role.isAdmin ? <Numbers business="legal"/> : <p className="p-8">Numbers is available to administrators.</p>;
}

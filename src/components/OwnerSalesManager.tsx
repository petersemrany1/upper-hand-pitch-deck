import { Component, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { canReview, type Rep } from "@/lib/sales-director/evidence";
import {
  managerBoard,
  managerDates,
  refreshManagerBoard,
  managerAsk,
  directorAudio,
} from "@/lib/sales-director/director.functions";
import { SalesManager } from "./SalesManager";

import type { Span } from "@/lib/sales-manager/period";
import { sessionReader } from "@/lib/sales-manager/reader";
const forOwner = sessionReader(
  () => managerBoard(),
  () => refreshManagerBoard(),
);
// A failed private report must never prevent the existing dashboard loading.
class ReportBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <p role="alert">
        Sales Manager unavailable.{" "}
        <button onClick={() => this.setState({ failed: false })}>Retry</button>
      </p>
    ) : (
      this.props.children
    );
  }
}

export function OwnerSalesManager({
  pageTitle = false,
  reviews,
}: {
  pageTitle?: boolean;
  reviews?: (dates: Span, rep: string) => ReactNode;
} = {}) {
  const { ready, user, role, session } = useAuth();
  if (!ready || !user || !canReview(user.id, role)) return null;
  const reader = forOwner(session ?? user);
  return (
    <ReportBoundary>
      <SalesManager
        embedded
        pageTitle={pageTitle}
        recent={reader.peek()}
        reviews={reviews}
        dates={(span) => managerDates({ data: span })}
        load={reader.load}
        update={reader.update}
        ask={(card, question, asOf, rep, thread) =>
          managerAsk({
            data: {
              biz: card.biz,
              days: card.days,
              span: { from: card.from, through: card.through },
              question,
              thread,
              rep,
              asOf,
            },
          })
        }
        audio={async (biz, sound) => {
          const response = await directorAudio({
            data: { biz, rep: sound.rep as Rep, callId: sound.callId },
          });
          if (!response.ok) throw Error("Recording unavailable");
          return response.blob();
        }}
      />
    </ReportBoundary>
  );
}

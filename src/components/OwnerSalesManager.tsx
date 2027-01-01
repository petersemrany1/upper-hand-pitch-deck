import { Component, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { canReview, type Rep } from "@/lib/sales-director/evidence";
import {
  managerBoard,
  managerAsk,
  directorAudio,
} from "@/lib/sales-director/director.functions";
import { SalesManager } from "./SalesManager";

const loadManager = () => managerBoard();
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

export function OwnerSalesManager() {
  const { ready, user, role } = useAuth();
  if (!ready || !canReview(user?.id, role)) return null;
  return (
    <ReportBoundary>
      <SalesManager
        embedded
        load={loadManager}
        ask={(card, question, asOf) =>
          managerAsk({
            data: { biz: card.biz, days: card.days, question, asOf },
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

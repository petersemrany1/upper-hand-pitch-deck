import { createContext, type ComponentType } from "react";
import type { FirmApplication } from "@/legal/lib/firm-applications";

export type FirmPipelineProps = {
  applications: FirmApplication[];
  loading: boolean;
  error: string | null;
  onOpen: (id: string) => void;
  onMove?: (id: string, stage: string) => void;
};

export const CrmPipelineContext =
  createContext<ComponentType<FirmPipelineProps> | null>(null);

/** Which business the CRM page shows around the firm pipeline ("both" keeps the board first). */
export const CrmBusinessViewContext = createContext<"legal" | "both">("legal");

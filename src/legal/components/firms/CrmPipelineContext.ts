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

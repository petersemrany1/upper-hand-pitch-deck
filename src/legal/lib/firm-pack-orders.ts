// Pending legacy notifications still need the RPC type. The partner screens
// never issue an order or write credits through this module.
export type PackOrderRpc = {
  rpc: (
    name: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{
    data: unknown;
    error: { message: string } | null;
  }>;
};

export const packRequestSizes = [10, 20, 40, 50] as const;
export type PackRequestSize = (typeof packRequestSizes)[number];

import type { TokenResult } from "./square";

type PaymentMethod = { tokenize: () => Promise<TokenResult> };

export type SquareCheckoutFailure = {
  stage: "tokenize" | "charge";
  name: string;
  message: string;
  squareErrors: { type?: string; message?: string; field?: string }[];
  attempts: number;
};

const CARD_CHECK_FAILED =
  "Square couldn't check this card. Please check the card number, expiry date and security code, then press Pay again.";
const CONFIRM_RETRY =
  "We couldn't confirm your payment yet. Please try again here to check the same payment safely.";

// Square's own wording that says nothing useful to a patient or rep.
const GENERIC_SQUARE_MESSAGES = [/^tokenization has failed\.?$/i, /^an unexpected error occurred/i];

function squareErrorsOf(error: unknown): SquareCheckoutFailure["squareErrors"] {
  const errors = (error as { errors?: unknown } | null)?.errors;
  if (!Array.isArray(errors)) return [];
  return errors
    .filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === "object")
    .map((e) => ({
      ...(typeof e.type === "string" ? { type: e.type } : {}),
      ...(typeof e.message === "string" ? { message: e.message } : {}),
      ...(typeof e.field === "string" ? { field: e.field } : {}),
    }));
}

export function describeSquareFailure(error: unknown, stage: SquareCheckoutFailure["stage"], attempts: number): SquareCheckoutFailure {
  return {
    stage,
    name: error instanceof Error ? error.name : typeof error,
    message: error instanceof Error ? error.message : String(error),
    squareErrors: squareErrorsOf(error),
    attempts,
  };
}

/** Plain-English message for a card that Square refused to tokenise. */
export function cardCheckFailedMessage(failure: Pick<SquareCheckoutFailure, "squareErrors" | "message">): string {
  const reason = [...failure.squareErrors.map((e) => e.message), failure.message]
    .map((m) => m?.trim())
    .find((m) => m && !GENERIC_SQUARE_MESSAGES.some((re) => re.test(m)));
  if (!reason) return CARD_CHECK_FAILED;
  return `Square couldn't check this card (${reason.replace(/\.$/, "")}). Please check the card details, then press Pay again.`;
}

/** All payment buttons share one lock, including while the wallet sheet is open. */
export function createSquarePaymentSubmitter(options: {
  charge: (token: string, verificationToken?: string) => Promise<boolean | null>;
  onBusy: (busy: boolean) => void;
  onError: (message: string | null) => void;
  /** Called with Square's real error so it can be logged; never includes card data. */
  onFailure?: (failure: SquareCheckoutFailure) => void;
}) {
  let busy = false;
  let paid = false;
  let disposed = false;
  let pendingToken: TokenResult | null = null;

  return {
    /**
     * `retryOnThrow` retries a thrown tokenisation once. Use it only for the
     * card form: wallets must tokenise inside the click and a retry would
     * reopen the wallet sheet. Tokenising never charges, so a retry is safe.
     */
    async submit(method: PaymentMethod, submitOptions: { retryOnThrow?: boolean } = {}) {
      if (busy || paid || disposed) return;
      busy = true;
      options.onBusy(true);
      options.onError(null);
      let stage: SquareCheckoutFailure["stage"] = "tokenize";
      let attempts = 0;
      try {
        let result: TokenResult;
        if (pendingToken) {
          result = pendingToken;
        } else {
          try {
            attempts += 1;
            // Must run in the click's user activation, before any async work.
            result = await method.tokenize();
          } catch (error) {
            if (!submitOptions.retryOnThrow || disposed) throw error;
            options.onFailure?.(describeSquareFailure(error, "tokenize", attempts));
            await new Promise((resolve) => setTimeout(resolve, 400));
            if (disposed) return;
            attempts += 1;
            result = await method.tokenize();
          }
        }
        if (disposed || result.status === "Cancel") return;
        if (result.status !== "OK" || !result.token) {
          const message = result.errors?.[0]?.message;
          if (!message) {
            options.onFailure?.({
              stage,
              name: `TokenResult:${result.status}`,
              message: "Square returned no token",
              squareErrors: squareErrorsOf(result),
              attempts,
            });
          }
          options.onError(message ?? CARD_CHECK_FAILED);
          return;
        }
        pendingToken = result;
        stage = "charge";
        const outcome = await options.charge(result.token, result.verificationToken);
        paid = outcome === true;
        if (outcome !== null) pendingToken = null;
      } catch (error) {
        if (disposed) return;
        const failure = describeSquareFailure(error, stage, attempts);
        options.onFailure?.(failure);
        options.onError(pendingToken ? CONFIRM_RETRY : cardCheckFailedMessage(failure));
      } finally {
        busy = false;
        if (!disposed) options.onBusy(false);
      }
    },
    dispose() {
      disposed = true;
    },
  };
}

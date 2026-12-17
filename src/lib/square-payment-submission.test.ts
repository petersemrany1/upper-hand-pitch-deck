import { describe, expect, mock, test } from "bun:test";
import { cardCheckFailedMessage, createSquarePaymentSubmitter } from "./square-payment-submission";
import type { TokenResult } from "./square";

function setup() {
  const charge = mock(async (_token: string, _verification?: string): Promise<boolean | null> => true);
  const onBusy = mock((_busy: boolean) => {});
  const onError = mock((_message: string | null) => {});
  const onFailure = mock((_failure: unknown) => {});
  return { charge, onBusy, onError, onFailure, ...createSquarePaymentSubmitter({ charge, onBusy, onError, onFailure }) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

describe("Square card and wallet submission", () => {
  test("opens the wallet synchronously within the click and forwards its token", async () => {
    const checkout = setup();
    let insideClick = false;
    const button = new EventTarget();
    let submission!: Promise<void>;
    const tokenize = mock(() => {
      expect(insideClick).toBe(true);
      return Promise.resolve({ status: "OK", token: "wallet-token", verificationToken: "verified" });
    });
    button.addEventListener("click", () => {
      insideClick = true;
      submission = checkout.submit({ tokenize });
      expect(tokenize).toHaveBeenCalledTimes(1);
      insideClick = false;
    });
    button.dispatchEvent(new Event("click"));
    await submission;
    expect(checkout.charge).toHaveBeenCalledWith("wallet-token", "verified");
    expect(checkout.onBusy.mock.calls).toEqual([[true], [false]]);
  });

  test("blocks other buttons during tokenization and the server charge", async () => {
    const checkout = setup();
    const token = deferred<TokenResult>();
    const payment = deferred<boolean>();
    checkout.charge.mockImplementation(() => payment.promise);
    const other = { tokenize: mock(async () => ({ status: "OK", token: "other" })) };
    const first = checkout.submit({ tokenize: () => token.promise });
    await checkout.submit(other);
    token.resolve({ status: "OK", token: "first" });
    await Promise.resolve();
    await checkout.submit(other);
    expect(other.tokenize).not.toHaveBeenCalled();
    expect(checkout.charge).toHaveBeenCalledTimes(1);
    payment.resolve(true);
    await first;
    await checkout.submit(other);
    expect(other.tokenize).not.toHaveBeenCalled();
  });

  test.each([
    { status: "Cancel" },
    { status: "Error", errors: [{ message: "Wallet unavailable" }] },
    { status: "OK" },
  ])("does not charge $status without a valid token and permits a retry", async (result) => {
    const checkout = setup();
    await checkout.submit({ tokenize: async () => result });
    expect(checkout.charge).not.toHaveBeenCalled();
    if (result.status === "Cancel") expect(checkout.onError.mock.calls).toEqual([[null]]);
    await checkout.submit({ tokenize: async () => ({ status: "OK", token: "retry" }) });
    expect(checkout.charge).toHaveBeenCalledTimes(1);
  });

  test("handles SDK exceptions and releases the button for retry", async () => {
    const checkout = setup();
    await checkout.submit({ tokenize: () => { throw new Error("SDK failed"); } });
    expect(checkout.charge).not.toHaveBeenCalled();
    expect(checkout.onError.mock.calls.at(-1)?.[0]).toContain("press Pay again");
    expect(checkout.onError.mock.calls.at(-1)?.[0]).not.toContain("pay with your card");
    expect(checkout.onFailure).toHaveBeenCalledTimes(1);
    expect(checkout.onBusy.mock.calls.at(-1)).toEqual([false]);
    await checkout.submit({ tokenize: async () => ({ status: "OK", token: "retry" }) });
    expect(checkout.charge).toHaveBeenCalledTimes(1);
  });

  test("allows another attempt after the server declines a payment", async () => {
    const checkout = setup();
    checkout.charge.mockResolvedValueOnce(false);
    const method = { tokenize: async () => ({ status: "OK", token: "token" }) };
    await checkout.submit(method);
    await checkout.submit(method);
    expect(checkout.charge).toHaveBeenCalledTimes(2);
  });

  test("does not charge a late wallet result after leaving the checkout", async () => {
    const checkout = setup();
    const token = deferred<TokenResult>();
    const submission = checkout.submit({ tokenize: () => token.promise });
    checkout.dispose();
    token.resolve({ status: "OK", token: "late-token" });
    await submission;
    expect(checkout.charge).not.toHaveBeenCalled();
  });

  test.each(["lost-response", "pending"])("reuses the payment token when the result is %s", async (state) => {
    const checkout = setup();
    if (state === "pending") checkout.charge.mockResolvedValueOnce(null);
    else checkout.charge.mockRejectedValueOnce(new Error("Response lost after charge"));
    const method = { tokenize: mock(async () => ({ status: "OK", token: "same-attempt" })) };
    await checkout.submit(method);
    await checkout.submit(method);
    expect(method.tokenize).toHaveBeenCalledTimes(1);
    expect(checkout.charge.mock.calls).toEqual([["same-attempt", undefined], ["same-attempt", undefined]]);
  });

  test("retries a thrown card tokenisation once without charging twice", async () => {
    const checkout = setup();
    let calls = 0;
    const card = {
      tokenize: mock(async (): Promise<TokenResult> => {
        calls += 1;
        if (calls === 1) throw Object.assign(new Error("Tokenization has failed"), { name: "TokenizationError", errors: [] });
        return { status: "OK", token: "second-try" };
      }),
    };
    await checkout.submit(card, { retryOnThrow: true });
    expect(card.tokenize).toHaveBeenCalledTimes(2);
    expect(checkout.charge.mock.calls).toEqual([["second-try", undefined]]);
    expect(checkout.onFailure).toHaveBeenCalledTimes(1);
  });

  test("shows and reports Square's own reason when tokenisation keeps failing", async () => {
    const checkout = setup();
    const error = Object.assign(new Error("Tokenization has failed"), {
      name: "TokenizationError",
      errors: [{ type: "CARD_DECLINED", message: "Card was declined by the issuer" }],
    });
    const card = { tokenize: mock(async (): Promise<TokenResult> => { throw error; }) };
    await checkout.submit(card, { retryOnThrow: true });
    expect(card.tokenize).toHaveBeenCalledTimes(2);
    expect(checkout.charge).not.toHaveBeenCalled();
    expect(checkout.onError.mock.calls.at(-1)?.[0]).toBe(
      "Square couldn't check this card (Card was declined by the issuer). Please check the card details, then press Pay again.",
    );
    const reported = checkout.onFailure.mock.calls.at(-1)?.[0] as { name: string; squareErrors: unknown[]; attempts: number };
    expect(reported.name).toBe("TokenizationError");
    expect(reported.squareErrors).toEqual([{ type: "CARD_DECLINED", message: "Card was declined by the issuer" }]);
    expect(reported.attempts).toBe(2);
  });

  test("never retries a wallet tokenisation", async () => {
    const checkout = setup();
    const wallet = { tokenize: mock(async (): Promise<TokenResult> => { throw new Error("sheet failed"); }) };
    await checkout.submit(wallet);
    expect(wallet.tokenize).toHaveBeenCalledTimes(1);
  });

  test("hides Square's generic wording", () => {
    expect(cardCheckFailedMessage({ message: "Tokenization has failed", squareErrors: [] })).toBe(
      "Square couldn't check this card. Please check the card number, expiry date and security code, then press Pay again.",
    );
  });
});

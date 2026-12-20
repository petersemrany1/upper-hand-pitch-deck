// Call only for idempotent reads. Never wrap a booking, payment, SMS or other write.
export function transient(error: unknown) {
  const status = Number((error as { status?: number })?.status);
  if (status >= 400 && status < 500 && status !== 408) return false;
  const message =
    error instanceof Error
      ? error.message
      : String((error as { message?: string })?.message ?? error);
  if (
    /forbidden|unauthori[sz]ed|permission|admin(istrator)? (access|only)|aborterror/i.test(
      message,
    )
  )
    return false;
  return (
    status === 408 ||
    status >= 500 ||
    /network|timed? ?out|failed to fetch|fetch failed|load failed|load error|connection reset|gateway|\b50[0234]\b/i.test(
      message,
    )
  );
}

export async function reliableRead<T>(
  read: () => PromiseLike<T>,
  timeout = 15000,
  active = () => true,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("The request timed out. Please try again.")),
            timeout,
          );
        }),
      ]);
    } catch (error) {
      if (attempt || !active() || !transient(error)) throw error;
      await new Promise((resolve) => setTimeout(resolve, 350));
      if (!active()) throw error;
    } finally {
      clearTimeout(timer);
    }
  }
}

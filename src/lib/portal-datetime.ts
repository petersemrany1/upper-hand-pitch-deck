import { z } from "zod";

// Earlier bookings can have minute precision and compact UTC offsets.
// Check the expanded ISO form while preserving the original value for comparisons.
function timestamp(offset: boolean) {
  const iso = z.iso.datetime({ offset });
  return z.string().refine((value) => {
    const expanded = value
      .replace(/([+-]\d{2})(\d{2})$/, "$1:$2")
      .replace(/(T\d{2}:\d{2})(?=Z$|[+-]\d{2}:\d{2}$)/, "$1:00");
    return iso.safeParse(expanded).success;
  }, "Invalid date and time");
}

export const portalTimestamp = timestamp(true);
export const utcTimestamp = timestamp(false);

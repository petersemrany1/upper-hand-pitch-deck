import { packRequestSizes, type PackRequestSize } from "./firm-pack-orders";

// The original desktop portal is only used outside the member rollout.
// Open a draft on the user's device. No automated mail, order or balance change.
export function packRequestDraft(quantity: PackRequestSize): string {
  if (!packRequestSizes.includes(quantity)) throw Error("Choose a pack size.");
  const subject = `Request for ${quantity} consultation credits`;
  const body = `Hi BOLD,\n\nPlease confirm pricing and payment details for ${quantity} consultation credits.\n\nFirm name: `;
  return `mailto:peter@gobold.com.au?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

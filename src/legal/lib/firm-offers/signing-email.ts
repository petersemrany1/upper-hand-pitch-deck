export type SigningRecipient = {
  id: string;
  name: string;
  email: string;
  type: string;
  status: string;
  order: number;
  muted: boolean;
  sent?: string | null;
  mobile?: string | null;
  sms_auth?: string | null;
  message?: string | null;
  password?: boolean | string | null;
  redirects?: Record<string, string> | null;
};

export function verifyEmailSigner(recipient: SigningRecipient, id: string, email: string) {
  if (recipient.id !== id || recipient.email?.toLowerCase() !== email.toLowerCase() ||
      !recipient.name?.trim() || recipient.type !== "signer" || recipient.order !== 1 ||
      typeof recipient.muted !== "boolean")
    throw new Error("Annature could not verify the firm signer. Check the recipient before sending.");
}

// Annature replaces the whole recipient on PUT. Keep all editable fields,
// including redirects and SMS authentication, exactly as returned by GET.
export function enableSignerEmail(r: SigningRecipient) {
  if (r.password)
    throw new Error("This signer has a private password. Enable email in Annature to preserve it.");
  return {
    name: r.name, email: r.email, type: r.type, order: r.order, muted: false,
    ...(r.mobile != null && { mobile: r.mobile }),
    ...(r.sms_auth != null && { sms_auth: r.sms_auth }),
    ...(r.message != null && { message: r.message }),
    ...(r.redirects != null && { redirects: r.redirects }),
  };
}

// Booking handover emails go through an external mailer, not Resend.
export async function sendViaHandoverMailer(to: string, cc: string[], subject: string, text: string, html: string) {
  const url = process.env.HANDOVER_MAILER_URL;
  const secret = process.env.HANDOVER_MAILER_SECRET;
  if (!url || !secret) {
    return { success: false as const, error: "Handover mailer not configured" };
  }
  try {
    const response = await fetch(url, {
      method: "POST",
      redirect: "follow",
      signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        secret,
        to,
        ...(cc.length > 0 ? { cc: cc.join(", ") } : {}),
        ...(to.trim().toLowerCase() === "peter@gobold.com.au" ? {} : { bcc: "peter@gobold.com.au" }),
        subject,
        html,
        text,
        fromName: "Hair Transplant Group",
        replyTo: "peter@gobold.com.au",
      }),
    });
    const receipt = await response.json().catch(() => null);
    if (response.ok && receipt?.ok === true) {
      return { success: true as const, id: null };
    }
    console.error("Handover mailer did not confirm sending:", response.status);
    return { success: false as const, error: `Handover mailer did not confirm sending [${response.status}]. Check the sent mail before sending again.` };
  } catch {
    console.error("Handover mailer request failed");
    return { success: false as const, error: "Handover mailer request failed. Check the sent mail before sending again." };
  }
}

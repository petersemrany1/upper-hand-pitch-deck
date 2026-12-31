import { EmailAPIError, sendLovableEmail } from '@lovable.dev/email-js'
import { createClient } from '@supabase/supabase-js'
import { createFileRoute } from '@tanstack/react-router'
import { paymentBookingAlertState } from '@/utils/payment-booking-alert.server'

// Only the isolated partner pilot has this marker. Other queues retain
// their own sending domains. A failed Legal send must never fall back.
async function sendPartnerNotice(queue: string, payload: Record<string, unknown>) {
  const sender = 'Bold Marketing <bookings@bold-marketing.com.au>'
  if (queue !== 'transactional_emails' || payload.purpose !== 'transactional' ||
      payload.portal_sender !== 'flp-pilot-bold-v1' ||
      payload.from !== sender || payload.sender_domain !== 'bold-marketing.com.au' ||
      payload.to !== 'peter@gobold.com.au' ||
      typeof payload.label !== 'string' || !['flp-day1', 'flp-day3', 'flp-day6', 'flp-check', 'flp-review'].includes(payload.label) ||
      typeof payload.message_id !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(payload.message_id) ||
      payload.idempotency_key !== 'flp-' + payload.message_id ||
      typeof payload.subject !== 'string' || !payload.subject.trim() || /[\r\n]/.test(payload.subject) ||
      typeof payload.text !== 'string' || typeof payload.html !== 'string') {
    throw new Error('Invalid partner notification')
  }
  const { sendFirmHandover } = await import('@/legal/lib/email.server')
  const sent = await sendFirmHandover({
    to: [payload.to], from: sender, subject: payload.subject, text: payload.text,
    html: payload.html, idempotencyKey: 'flp-' + payload.message_id,
  })
  if (!sent.ok || !sent.receipt) throw new Error('Partner notification was not confirmed')
  return { success: true }
}

const MAX_RETRIES = 5
const DEFAULT_BATCH_SIZE = 10
const DEFAULT_SEND_DELAY_MS = 200
const DEFAULT_AUTH_TTL_MINUTES = 15
const DEFAULT_TRANSACTIONAL_TTL_MINUTES = 60

// Check if an error is a rate-limit (429) response.
// Uses EmailAPIError.status when available (email-js >=0.x with structured errors),
// falls back to parsing the error message for older versions.
function isRateLimited(error: unknown): boolean {
  if (error && typeof error === 'object' && 'status' in error) {
    return (error as { status: number }).status === 429
  }
  return error instanceof Error && error.message.includes('429')
}

// Check if an error is a forbidden (403) response. Retrying won't help.
// Move straight to DLQ.
function isForbidden(error: unknown): boolean {
  if (error && typeof error === 'object' && 'status' in error) {
    return (error as { status: number }).status === 403
  }
  return error instanceof Error && error.message.includes('403')
}

// Extract Retry-After seconds from a structured EmailAPIError, or default to 60s.
function getRetryAfterSeconds(error: unknown): number {
  if (error && typeof error === 'object' && 'retryAfterSeconds' in error) {
    return (error as { retryAfterSeconds: number | null }).retryAfterSeconds ?? 60
  }
  return 60
}

// Move a message to the dead letter queue and log the reason.
async function moveToDlq(
  supabase: any,
  queue: string,
  msg: { msg_id: number; message: Record<string, unknown> },
  reason: string
): Promise<void> {
  const payload = msg.message
  await supabase.from('email_send_log').insert({
    message_id: payload.message_id,
    template_name: (payload.label || queue) as string,
    recipient_email: payload.to,
    status: 'dlq',
    error_message: reason,
  })
  const { error } = await supabase.rpc('move_to_dlq', {
    source_queue: queue,
    dlq_name: `${queue}_dlq`,
    message_id: msg.msg_id,
    payload,
  })
  if (error) {
    console.error('Failed to move message to DLQ', { queue, msg_id: msg.msg_id, reason, error })
  }
}

export const Route = createFileRoute("/lovable/email/queue/process")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const apiKey = process.env.LOVABLE_API_KEY
        const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
        const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY

        if (!apiKey || !supabaseUrl || !supabaseServiceKey) {
          console.error('Missing required environment variables')
          return Response.json(
            { error: 'Server configuration error' },
            { status: 500 }
          )
        }

        // Verify the caller is authorized with the service role key.
        // In the TanStack stack, the pg_cron job sends the service role key as a Bearer token.
        const authHeader = request.headers.get('Authorization')
        if (!authHeader?.startsWith('Bearer ')) {
          return Response.json({ error: 'Unauthorized' }, { status: 401 })
        }

        const token = authHeader.slice('Bearer '.length).trim()
        if (token !== supabaseServiceKey) {
          return Response.json({ error: 'Forbidden' }, { status: 403 })
        }

        const supabase = createClient(supabaseUrl, supabaseServiceKey) as any
        // This mode is used only by the authenticated refund-alert scheduler.
        // Other callers retain their original auth + transactional queue behaviour.
        let refundAlertsOnly = false
        let handoverAlertsOnly = false
        let memberAlertsOnly = false
        let reclassificationAlertsOnly = false
        try {
          const body = await request.json()
          refundAlertsOnly = body?.refundAlertsOnly === true
          handoverAlertsOnly = body?.handoverAlertsOnly === true
          memberAlertsOnly = body?.memberAlertsOnly === true
          reclassificationAlertsOnly = body?.reclassificationAlertsOnly === true
        } catch { /* Existing callers use empty bodies. */ }
        if ([refundAlertsOnly, handoverAlertsOnly, reclassificationAlertsOnly, memberAlertsOnly].filter(Boolean).length > 1) return Response.json({ error: 'Select one alert queue' }, { status: 400 })

        // A dedicated authenticated tick. Never empty the ordinary queues here.
        if (memberAlertsOnly) {
          if (process.env.FLP_MEMBER_ALERTS !== 'enabled') return Response.json({ disabled: true })
          try {
            const { runMemberNotices } = await import('@/legal/lib/member-notices.server')
            const { sendFirmHandover } = await import('@/legal/lib/email.server')
            const result = await runMemberNotices(supabase, {
              email: process.env.FLP_MEMBER_EMAIL === 'enabled' ? sendFirmHandover : undefined,
              push: process.env.FLP_MEMBER_PUSH === 'enabled' ? {
                keyId: process.env.FLP_MEMBER_KEY_ID, key: process.env.FLP_MEMBER_KEY,
              } : undefined,
            })
            return Response.json(result, { status: result.failures ? 503 : 200 })
          } catch { return Response.json({ error: 'Member alerts unavailable' }, { status: 503 }) }
        }

        // 1. Check rate-limit cooldown and read queue config
        const { data: state } = await supabase
          .from('email_send_state')
          .select('retry_after_until, batch_size, send_delay_ms, auth_email_ttl_minutes, transactional_email_ttl_minutes')
          .single()

        if (state?.retry_after_until && new Date(state.retry_after_until) > new Date()) {
          return Response.json({ skipped: true, reason: 'rate_limited' })
        }

        const batchSize = state?.batch_size ?? DEFAULT_BATCH_SIZE
        const sendDelayMs = state?.send_delay_ms ?? DEFAULT_SEND_DELAY_MS
        const ttlMinutes: Record<string, number> = {
          auth_emails: state?.auth_email_ttl_minutes ?? DEFAULT_AUTH_TTL_MINUTES,
          transactional_emails: state?.transactional_email_ttl_minutes ?? DEFAULT_TRANSACTIONAL_TTL_MINUTES,
          refund_alert_emails: 1440,
          handover_alert_emails: 1440,
          reclassification_alert_emails: 1440,
        }

        let totalProcessed = 0

        // 2. Process auth_emails first (priority), then transactional_emails
        for (const queue of (reclassificationAlertsOnly ? ['reclassification_alert_emails'] : handoverAlertsOnly ? ['handover_alert_emails'] : refundAlertsOnly ? ['refund_alert_emails'] : ['auth_emails', 'transactional_emails'])) {
          const isOwnerAlert = ['refund_alert_emails', 'handover_alert_emails', 'reclassification_alert_emails'].includes(queue)
          const { data: messages, error: readError } = await supabase.rpc('read_email_batch', {
            queue_name: queue,
            batch_size: batchSize,
            vt: 30,
          })

          if (readError) {
            console.error('Failed to read email batch', { queue, error: readError })
            continue
          }

          if (!messages?.length) continue

          // Retry budget is based on real send failures, not pgmq read_ct.
          const messageIds = Array.from(
            new Set(
              messages
                .map((msg: any) =>
                  msg?.message?.message_id && typeof msg.message.message_id === 'string'
                    ? msg.message.message_id
                    : null
                )
                .filter((id: string | null): id is string => Boolean(id))
            )
          )
          const failedAttemptsByMessageId = new Map<string, number>()
          if (messageIds.length > 0) {
            const { data: failedRows, error: failedRowsError } = await supabase
              .from('email_send_log')
              .select('message_id')
              .in('message_id', messageIds)
              .eq('status', 'failed')

            if (failedRowsError) {
              console.error('Failed to load failed-attempt counters', {
                queue,
                error: failedRowsError,
              })
            } else {
              for (const row of failedRows ?? []) {
                const messageId = row?.message_id
                if (typeof messageId !== 'string' || !messageId) continue
                failedAttemptsByMessageId.set(
                  messageId,
                  (failedAttemptsByMessageId.get(messageId) ?? 0) + 1
                )
              }
            }
          }

          for (let i = 0; i < messages.length; i++) {
            const msg = messages[i]
            const payload = msg.message
            const failedAttempts =
              payload?.message_id && typeof payload.message_id === 'string'
                ? (failedAttemptsByMessageId.get(payload.message_id) ?? 0)
                : msg.read_ct ?? 0

            let alertDueAt: string | undefined
            if (queue === 'reclassification_alert_emails') {
              if (payload.label !== 'reclassification-request' || payload.to !== 'peter@gobold.com.au' || !payload.reclassification_request_id) {
                await moveToDlq(supabase, queue, msg, 'Invalid reclassification alert')
                continue
              }
              const { data: record, error: recordError } = await supabase.from('clinic_reclassification_requests')
                .select('id,email_message_id').eq('id', payload.reclassification_request_id).maybeSingle()
              const { data: suppressed, error: suppressionError } = await supabase.from('suppressed_emails')
                .select('email').eq('email', payload.to).maybeSingle()
              const { data: token, error: tokenError } = await supabase.from('email_unsubscribe_tokens')
                .select('used_at').eq('email', payload.to).eq('token', payload.unsubscribe_token).maybeSingle()
              if (recordError || suppressionError || tokenError) continue
              if (!record || record.email_message_id !== payload.message_id || suppressed || !token || token.used_at) {
                await moveToDlq(supabase, queue, msg, !record || record.email_message_id !== payload.message_id ? 'Request no longer matches this notification' : 'Owner email is suppressed')
                continue
              }
            }
            if (queue === 'handover_alert_emails') {
              if (payload.label !== 'handover-overdue' || payload.to !== 'peter@gobold.com.au' || !payload.handover_appointment_id) {
                await moveToDlq(supabase, queue, msg, 'Invalid handover alert')
                continue
              }
              // A handover may have been completed after the alert was queued.
              // Failed reads keep it queued; they must not create a false alarm.
              const { data: pending, error: pendingError } = await supabase.from('pending_clinic_handovers')
                .select('appointment_id').eq('appointment_id', payload.handover_appointment_id).maybeSingle()
              const { data: suppressed, error: suppressionError } = await supabase.from('suppressed_emails')
                .select('email').eq('email', payload.to).maybeSingle()
              const { data: token, error: tokenError } = await supabase.from('email_unsubscribe_tokens')
                .select('used_at').eq('email', payload.to).eq('token', payload.unsubscribe_token).maybeSingle()
              if (pendingError || suppressionError || tokenError) {
                console.error('Could not verify handover alert eligibility', { message_id: payload.message_id })
                continue
              }
              if (!pending || suppressed || !token || token.used_at) {
                const { error } = await supabase.rpc('delete_email', { queue_name: queue, message_id: msg.msg_id })
                if (error) throw error
                await supabase.from('email_send_log').insert({
                  message_id: payload.message_id, template_name: payload.label, recipient_email: payload.to,
                  status: 'suppressed', error_message: !pending ? 'Handover completed or booking no longer active' : 'Owner email is suppressed',
                })
                continue
              }
            }
            if (payload.label === 'payment-received') {
              const alert = payload.payment_booking_alert
              // Legacy queued alerts lack a lead reference; never send an unchecked alert.
              if (!alert?.lead_id) {
                await moveToDlq(supabase, queue, msg, 'Payment alert missing lead reference')
                continue
              }
              try {
                const state = await paymentBookingAlertState(supabase, alert.lead_id)
                if (state.action === 'cancel') {
                  const { error } = await supabase.rpc('delete_email', { queue_name: queue, message_id: msg.msg_id })
                  if (error) throw error
                  await supabase.from('email_send_log').insert({
                    message_id: payload.message_id, template_name: payload.label,
                    recipient_email: payload.to, status: 'suppressed',
                    error_message: 'Booking completed or deposit no longer paid',
                  })
                  continue
                }
                if (state.action === 'wait') continue
                alertDueAt = state.notBefore
              } catch (error) {
                // Leave queued for retry; a failed lookup must never trigger an alert.
                console.error('Payment alert status check failed', { msg_id: msg.msg_id, error })
                continue
              }
            }

            // Drop expired messages (TTL exceeded).
            // Prefer payload.queued_at when present; fall back to PGMQ's enqueued_at
            // which is always set by the queue.
            // The grace period must not consume the email's delivery/retry TTL.
            const queuedAt = alertDueAt
              ? new Date(Math.max(Date.parse(alertDueAt), Date.parse(payload.queued_at || alertDueAt))).toISOString()
              : payload.queued_at ?? msg.enqueued_at
            if (queuedAt) {
              const ageMs = Date.now() - new Date(queuedAt).getTime()
              const maxAgeMs = ttlMinutes[queue] * 60 * 1000
              if (ageMs > maxAgeMs) {
                console.warn('Email expired (TTL exceeded)', {
                  queue,
                  msg_id: msg.msg_id,
                  queued_at: queuedAt,
                  ttl_minutes: ttlMinutes[queue],
                })
                await moveToDlq(supabase, queue, msg, `TTL exceeded (${ttlMinutes[queue]} minutes)`)
                continue
              }
            }

            // Move to DLQ if max failed send attempts reached.
            if (failedAttempts >= MAX_RETRIES) {
              await moveToDlq(supabase, queue, msg, `Max retries (${MAX_RETRIES}) exceeded (attempted ${failedAttempts} times)`)
              continue
            }

            // Guard: skip if another worker already sent this message (VT expired race)
            if (payload.message_id) {
              const { data: alreadySent } = await supabase
                .from('email_send_log')
                .select('id')
                .eq('message_id', payload.message_id)
                .eq('status', 'sent')
                .maybeSingle()

              if (alreadySent) {
                console.warn('Skipping duplicate send (already sent)', {
                  queue,
                  msg_id: msg.msg_id,
                  message_id: payload.message_id,
                })
                const { error: dupDelError } = await supabase.rpc('delete_email', {
                  queue_name: queue,
                  message_id: msg.msg_id,
                })
                if (dupDelError) {
                  console.error('Failed to delete duplicate message from queue', { queue, msg_id: msg.msg_id, error: dupDelError })
                }
                continue
              }
            }

            try {
              const receipt = payload.portal_sender === 'flp-pilot-bold-v1'
                ? await sendPartnerNotice(queue, payload)
                : await sendLovableEmail(
                {
                  run_id: payload.run_id,
                  to: payload.to,
                  from: payload.from,
                  sender_domain: payload.sender_domain,
                  subject: payload.subject,
                  html: payload.html,
                  text: payload.text,
                  purpose: payload.purpose,
                  label: payload.label,
                  idempotency_key: payload.idempotency_key,
                  unsubscribe_token: payload.unsubscribe_token,
                  message_id: payload.message_id,
                },
                { apiKey, sendUrl: process.env.LOVABLE_SEND_URL }
              )
              if (isOwnerAlert && receipt.success !== true) throw new Error('Owner alert email was not accepted by the email provider')

              // Log success
              await supabase.from('email_send_log').insert({
                message_id: payload.message_id,
                template_name: payload.label || queue,
                recipient_email: payload.to,
                status: 'sent',
              })

              // Delete from queue
              const { error: delError } = await supabase.rpc('delete_email', {
                queue_name: queue,
                message_id: msg.msg_id,
              })
              if (delError) {
                console.error('Failed to delete sent message from queue', { queue, msg_id: msg.msg_id, error: delError })
              }
              totalProcessed++
            } catch (error) {
              const errorMsg = error instanceof Error ? error.message : String(error)
              console.error('Email send failed', {
                queue,
                msg_id: msg.msg_id,
                read_ct: msg.read_ct,
                failed_attempts: failedAttempts,
                error: errorMsg,
              })

              // A confirmed failed run cannot be reused. Persist a new key only for
              // that explicit rejection; timeouts/5xx keep the original key to avoid duplicates.
              if (isOwnerAlert && error instanceof EmailAPIError
                && error.status === 409 && /"type"\s*:\s*"run_failed"/.test(error.message)
                && typeof payload.idempotency_key === 'string') {
                const renewFunction = queue === 'reclassification_alert_emails' ? 'renew_failed_reclassification_email' : queue === 'handover_alert_emails' ? 'renew_failed_handover_email' : 'renew_failed_refund_email'
                const { error: renewError } = await supabase.rpc(renewFunction, {
                  p_message_id: msg.msg_id,
                  p_previous_key: payload.idempotency_key,
                  p_next_key: `${queue === 'reclassification_alert_emails' ? 'reclassification-request' : queue === 'handover_alert_emails' ? 'handover-overdue' : 'refund-alert'}-${payload.message_id}-${crypto.randomUUID()}`,
                })
                if (renewError) console.error('Could not renew rejected refund email run', { msg_id: msg.msg_id, error: renewError })
              }

              if (isRateLimited(error)) {
                await supabase.from('email_send_log').insert({
                  message_id: payload.message_id,
                  template_name: payload.label || queue,
                  recipient_email: payload.to,
                  status: 'failed',
                  error_message: errorMsg.slice(0, 1000),
                })

                const retryAfterSecs = getRetryAfterSeconds(error)
                await supabase
                  .from('email_send_state')
                  .update({
                    retry_after_until: new Date(
                      Date.now() + retryAfterSecs * 1000
                    ).toISOString(),
                    updated_at: new Date().toISOString(),
                  })
                  .eq('id', 1)

                // Stop processing — remaining messages stay in queue (VT expires, retried next cycle)
                return Response.json({ processed: totalProcessed, stopped: 'rate_limited' })
              }

              // 403s are permanent configuration or authorization failures for this
              // message, so move straight to DLQ and stop processing the rest of the batch.
              if (isForbidden(error)) {
                await moveToDlq(supabase, queue, msg, errorMsg.slice(0, 1000))
                return Response.json({ processed: totalProcessed, stopped: 'forbidden' })
              }

              // Log non-429 failures to track real retry attempts.
              await supabase.from('email_send_log').insert({
                message_id: payload.message_id,
                template_name: payload.label || queue,
                recipient_email: payload.to,
                status: 'failed',
                error_message: errorMsg.slice(0, 1000),
              })
              if (payload?.message_id && typeof payload.message_id === 'string') {
                failedAttemptsByMessageId.set(payload.message_id, failedAttempts + 1)
              }

              // Non-429 errors: message stays invisible until VT expires, then retried
            }

            // Small delay between sends to smooth bursts
            if (i < messages.length - 1) {
              await new Promise((r) => setTimeout(r, sendDelayMs))
            }
          }
        }

        return Response.json({ processed: totalProcessed })
      },
    },
  },
})

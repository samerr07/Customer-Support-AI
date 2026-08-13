const N8N_WEBHOOK_URL = process.env.N8N_ESCALATION_WEBHOOK_URL;

/**
 * Fire-and-report call to the n8n escalation webhook.
 * Never throws — a notification failure should not break the API response
 * to the customer, but it is logged and returned to the caller so the
 * escalation row can record whether the notification actually went out.
 */
export async function notifyEscalation({ conversationId, customerMessage, classification, reason }) {
  // Everything in here is wrapped defensively — a notification failure
  // (network issue, misconfiguration, or a bug in this function itself)
  // must never take down the escalation flow that called it. The customer
  // is already routed to a human either way; this only affects whether
  // the notification actually got sent.
  try {
    if (!N8N_WEBHOOK_URL) {
      console.warn('[n8n] N8N_ESCALATION_WEBHOOK_URL not set — skipping notification call');
      return { ok: false, error: 'webhook_not_configured' };
    }

    const res = await fetch(N8N_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        conversation_id: conversationId,
        customer_message: customerMessage,
        classification,
        reason,
        escalated_at: new Date().toISOString(),
      }),
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      console.error(`[n8n] webhook responded ${res.status}: ${text}`);
      return { ok: false, error: `webhook_status_${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    console.error('[n8n] webhook call failed:', err.message);
    return { ok: false, error: 'network_error' };
  }
}

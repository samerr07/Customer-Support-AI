# n8n Escalation Workflow

`escalation-workflow.json` is an exported n8n workflow. Import it via
**n8n → Workflows → Import from File**.

## What it does

1. **Webhook** node receives a POST from the backend when a conversation is
   escalated, with body:
   ```json
   {
     "conversation_id": "uuid",
     "customer_message": "the message that triggered escalation",
     "classification": { "category": "urgent", "confidence": 0.42, "reasoning": "..." },
     "reason": "human-readable reason",
     "escalated_at": "ISO timestamp"
   }
   ```
2. **Has Conversation ID?** guards against malformed calls.
3. **Format Notification** builds a readable message from the payload.
4. **Notify Slack** posts it to a channel (`#support-escalations` by default).
   Swap this node for Email/Teams/anything else — everything downstream of
   "Format Notification" just needs `notification_text`.
5. Responds `200 { received: true }` so the backend can log success/failure.

## Setup

1. Import the workflow.
2. Add Slack credentials (or replace the Slack node with your preferred
   channel) and pick a real channel.
3. Activate the workflow, then copy its **Production URL** from the Webhook
   node into `server/.env` as `N8N_ESCALATION_WEBHOOK_URL`.

## Notes on reliability

- The backend already de-duplicates escalations per conversation at the
  database level (unique constraint on `escalations.conversation_id`), so
  this workflow does not need its own dedupe logic — it will only ever
  receive one call per conversation from the current backend.
- If the webhook is unreachable, the backend logs the failure but does not
  fail the customer-facing request — the conversation is still marked
  escalated in Supabase either way, so nothing is silently lost; it would
  just need a manual check of "escalated but not notified" conversations,
  which is a good candidate for a scheduled n8n job (see README "What I'd
  improve").

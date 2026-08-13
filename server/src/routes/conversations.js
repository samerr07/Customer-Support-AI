import { Router } from 'express';
import { supabase } from '../lib/supabase.js';
import { classifyMessage, generateResponse, InvalidAIOutputError, CONFIDENCE_THRESHOLD } from '../lib/ai.js';
import { notifyEscalation } from '../lib/n8n.js';

export const conversationsRouter = Router();

// Categories that always need a human, regardless of confidence.
// Assumption (documented in README): billing is escalated by default because
// answering it well usually requires account-specific data (invoices, payment
// method) the demo has no access to — see "Assumptions" in the README.
const ALWAYS_ESCALATE_CATEGORIES = new Set(['billing', 'urgent']);

// Supabase/PostgREST shapes a nested relation as an array for to-many
// relationships, but as a single object (or null) for to-one relationships —
// which it infers from unique constraints. `escalations.conversation_id` is
// unique, so `conversation.escalations` comes back as one object or null,
// not an array, even though the rest of this file was written assuming
// arrays everywhere. This normalizes any of those shapes into an array.
function asArray(value) {
  if (Array.isArray(value)) return value;
  return value ? [value] : [];
}

// ---------- POST /api/conversations ----------
conversationsRouter.post('/', async (req, res) => {
  const { customer } = req.body || {};
  if (!customer?.email) {
    return res.status(400).json({ error: 'customer.email is required' });
  }

  try {
    // Upsert-ish: reuse an existing customer by email, otherwise create one.
    let { data: existing } = await supabase
      .from('customers')
      .select('*')
      .eq('email', customer.email)
      .maybeSingle();

    let customerRow = existing;
    if (!customerRow) {
      const { data: created, error } = await supabase
        .from('customers')
        .insert({ email: customer.email, name: customer.name || null })
        .select()
        .single();
      if (error) throw error;
      customerRow = created;
    }

    const { data: conversation, error: convError } = await supabase
      .from('conversations')
      .insert({ customer_id: customerRow.id, status: 'open' })
      .select()
      .single();
    if (convError) throw convError;

    res.status(201).json({ conversation });
  } catch (err) {
    console.error('[POST /conversations] failed:', err);
    res.status(500).json({ error: 'Failed to create conversation' });
  }
});

// ---------- GET /api/conversations ----------
conversationsRouter.get('/', async (_req, res) => {
  try {
    const { data: conversations, error } = await supabase
      .from('conversations')
      .select(
        `id, status, created_at,
         customers ( name, email ),
         messages ( content, sender, created_at, classifications ( category, created_at ) )`
      )
      .order('created_at', { ascending: false });
    if (error) throw error;

    const shaped = (conversations || []).map((c) => {
      const messages = [...(c.messages || [])].sort(
        (a, b) => new Date(a.created_at) - new Date(b.created_at)
      );
      // Flatten classifications from every message, most recent first.
      const classifications = messages
        .flatMap((m) => m.classifications || [])
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
      return {
        id: c.id,
        status: c.status,
        customer_name: c.customers?.name,
        customer_email: c.customers?.email,
        last_message: messages.at(-1)?.content,
        latest_category: classifications[0]?.category,
      };
    });

    res.json({ conversations: shaped });
  } catch (err) {
    console.error('[GET /conversations] failed:', err);
    res.status(500).json({ error: 'Failed to load conversations' });
  }
});

// ---------- GET /api/conversations/:id ----------
conversationsRouter.get('/:id', async (req, res) => {
  try {
    const { data: conversation, error } = await supabase
      .from('conversations')
      .select(
        `id, status, created_at,
         customers ( name, email ),
         messages ( id, sender, content, created_at, classifications ( category, confidence, created_at ) ),
         escalations ( reason, created_at )`
      )
      .eq('id', req.params.id)
      .single();
    if (error) throw error;

    const messages = [...(conversation.messages || [])].sort(
      (a, b) => new Date(a.created_at) - new Date(b.created_at)
    );
    const classifications = messages
      .flatMap((m) => m.classifications || [])
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const escalations = asArray(conversation.escalations).sort(
      (a, b) => new Date(b.created_at) - new Date(a.created_at)
    );

    res.json({
      conversation: {
        id: conversation.id,
        status: conversation.status,
        customer_name: conversation.customers?.name,
        customer_email: conversation.customers?.email,
        // Strip the nested classifications off each message before sending —
        // the UI only needs sender/content/created_at per message; the
        // conversation-level latest_category above covers the rest.
        messages: messages.map(({ classifications: _c, ...m }) => m),
        latest_category: classifications[0]?.category,
        escalation_reason: escalations[0]?.reason,
      },
    });
  } catch (err) {
    console.error('[GET /conversations/:id] failed:', err);
    res.status(404).json({ error: 'Conversation not found' });
  }
});

// ---------- POST /api/conversations/:id/messages ----------
conversationsRouter.post('/:id/messages', async (req, res) => {
  const conversationId = req.params.id;
  const { content } = req.body || {};

  if (!content?.trim()) {
    return res.status(400).json({ error: 'content is required' });
  }

  try {
    const { data: conversation, error: convErr } = await supabase
      .from('conversations')
      .select('*')
      .eq('id', conversationId)
      .single();
    if (convErr || !conversation) {
      return res.status(404).json({ error: 'Conversation not found' });
    }
    if (conversation.status === 'escalated') {
      return res
        .status(409)
        .json({ error: 'Conversation is escalated and waiting on a human agent' });
    }

    // 1. Persist the customer message.
    const { data: customerMessage, error: msgErr } = await supabase
      .from('messages')
      .insert({ conversation_id: conversationId, sender: 'customer', content: content.trim() })
      .select()
      .single();
    if (msgErr) throw msgErr;

    // 2. Classify. Any failure here (network/API error or malformed output)
    //    is a reliability case: fail safe by escalating rather than guessing.
    let classification = null;
    let classificationError = null;
    try {
      classification = await classifyMessage(content.trim());
    } catch (err) {
      classificationError =
        err instanceof InvalidAIOutputError ? 'invalid_ai_output' : 'classifier_unavailable';
      console.error('[classify] failed:', err.message);
    }

    if (classification) {
      await supabase.from('classifications').insert({
        message_id: customerMessage.id,
        category: classification.category,
        confidence: classification.confidence,
        reasoning: classification.reasoning,
      });
    }

    const shouldEscalate =
      !classification ||
      ALWAYS_ESCALATE_CATEGORIES.has(classification.category) ||
      classification.confidence < CONFIDENCE_THRESHOLD;

    if (shouldEscalate) {
      const reason = !classification
        ? `AI classification failed (${classificationError})`
        : classification.category === 'urgent'
        ? 'Flagged urgent by classifier'
        : classification.category === 'billing'
        ? 'Billing issues are routed to a human by policy'
        : `Low classifier confidence (${classification.confidence})`;

      const result = await escalateConversation({
        conversationId,
        customerMessage: content.trim(),
        classification,
        reason,
      });
      return res.json({ escalated: true, ...result });
    }

    // 3. Safe to auto-answer: generate a grounded response.
    try {
      const responseText = await generateResponse(content.trim(), classification.category);
      const { data: aiMessage, error: aiMsgErr } = await supabase
        .from('messages')
        .insert({ conversation_id: conversationId, sender: 'ai', content: responseText })
        .select()
        .single();
      if (aiMsgErr) throw aiMsgErr;

      const conversationOut = await loadConversation(conversationId);
      return res.json({ escalated: false, conversation: conversationOut });
    } catch (err) {
      console.error('[generateResponse] failed:', err.message);
      const result = await escalateConversation({
        conversationId,
        customerMessage: content.trim(),
        classification,
        reason: 'AI response generation failed after classification',
      });
      return res.json({ escalated: true, ...result });
    }
  } catch (err) {
    console.error('[POST /conversations/:id/messages] failed:', err);
    res.status(500).json({ error: 'Failed to process message' });
  }
});

async function loadConversation(conversationId) {
  const { data, error } = await supabase
    .from('conversations')
    .select(
      `id, status,
       messages ( id, sender, content, created_at, classifications ( category, created_at ) ),
       escalations ( reason, created_at )`
    )
    .eq('id', conversationId)
    .single();
  if (error || !data) {
    throw new Error(`loadConversation failed: ${error?.message || 'no data returned'}`);
  }
  const messages = [...(data.messages || [])].sort(
    (a, b) => new Date(a.created_at) - new Date(b.created_at)
  );
  const classifications = messages
    .flatMap((m) => m.classifications || [])
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const escalations = asArray(data.escalations).sort(
    (a, b) => new Date(b.created_at) - new Date(a.created_at)
  );
  return {
    id: data.id,
    status: data.status,
    messages: messages.map(({ classifications: _c, ...m }) => m),
    latest_category: classifications[0]?.category,
    escalation_reason: escalations[0]?.reason,
  };
}

/**
 * Marks a conversation escalated, records the escalation, notifies n8n, and
 * drops a system message in the thread — all idempotently. If the
 * conversation is already escalated (e.g. a retried request, or two
 * near-simultaneous messages), we skip re-notifying instead of double-firing
 * the webhook.
 */
async function escalateConversation({ conversationId, customerMessage, classification, reason }) {
  const { data: existingEscalation } = await supabase
    .from('escalations')
    .select('id')
    .eq('conversation_id', conversationId)
    .maybeSingle();

  if (existingEscalation) {
    const conversationOut = await loadConversation(conversationId);
    return { conversation: conversationOut, duplicate: true };
  }

  await supabase.from('conversations').update({ status: 'escalated' }).eq('id', conversationId);

  const { error: escError } = await supabase.from('escalations').insert({
    conversation_id: conversationId,
    reason,
    category: classification?.category || null,
  });
  // A unique constraint on conversation_id backstops the pre-check above
  // against race conditions (two messages arriving at once). If we lose the
  // race, treat it the same as "already escalated".
  if (escError && escError.code !== '23505') {
    console.error('[escalateConversation] failed to insert escalation:', escError);
  }

  await supabase.from('messages').insert({
    conversation_id: conversationId,
    sender: 'system',
    content: "This conversation has been escalated to a human teammate. We'll follow up shortly.",
  });

  const notifyResult = await notifyEscalation({
    conversationId,
    customerMessage,
    classification,
    reason,
  });

  const conversationOut = await loadConversation(conversationId);
  return { conversation: conversationOut, notified: notifyResult.ok };
}

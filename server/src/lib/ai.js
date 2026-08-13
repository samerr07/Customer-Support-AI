import OpenAI from 'openai';
import { retrieveRelevantEntries } from './knowledgeBase.js';

// baseURL lets this point at any OpenAI-compatible endpoint — e.g. Google's
// Gemini compatibility layer (https://generativelanguage.googleapis.com/v1beta/openai/)
// which has a genuinely free tier, unlike OpenAI's API which requires billing
// even for small usage. Leave OPENAI_BASE_URL unset to use OpenAI directly.
const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  baseURL: process.env.OPENAI_BASE_URL || undefined,
});
const MODEL = process.env.OPENAI_MODEL || 'gpt-4o-mini';

export const CATEGORIES = ['general_question', 'technical_issue', 'billing', 'urgent'];

// Below this confidence, we don't trust the AI to answer on its own —
// we escalate even if the category itself would normally be auto-answerable.
export const CONFIDENCE_THRESHOLD = 0.55;

async function withRetry(fn, attempts = 2) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      // Small backoff before the single retry.
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw lastErr;
}

/**
 * Classify a customer message into one of CATEGORIES.
 * Returns { category, confidence, reasoning } on success.
 * Throws on unrecoverable failure (caller decides the fail-safe behavior).
 */
export async function classifyMessage(message) {
  const completion = await withRetry(() =>
    openai.chat.completions.create({
      model: MODEL,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content:
            'You are a support-ticket classifier for a SaaS product. ' +
            'Classify the customer message into exactly one category: ' +
            `${CATEGORIES.join(', ')}. ` +
            '"urgent" means the customer is fully blocked, describes data loss, security concerns, ' +
            'or is highly distressed. Respond only with the JSON object described by the schema.',
        },
        { role: 'user', content: message },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: 'classification',
          strict: true,
          schema: {
            type: 'object',
            properties: {
              category: { type: 'string', enum: CATEGORIES },
              confidence: { type: 'number', description: '0 to 1' },
              reasoning: { type: 'string', description: 'One short sentence.' },
            },
            required: ['category', 'confidence', 'reasoning'],
            additionalProperties: false,
          },
        },
      },
    })
  );

  const raw = completion.choices[0]?.message?.content;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new InvalidAIOutputError('Classifier did not return valid JSON');
  }

  if (!CATEGORIES.includes(parsed.category) || typeof parsed.confidence !== 'number') {
    throw new InvalidAIOutputError('Classifier returned an unexpected shape');
  }

  return parsed;
}

/**
 * Generate a customer-facing response grounded in the knowledge base.
 * Only called for categories we've decided are safe to auto-answer.
 */
export async function generateResponse(message, category) {
  const relevant = retrieveRelevantEntries(message);
  const context = relevant.length
    ? relevant.map((e) => `- ${e.title}: ${e.content}`).join('\n')
    : 'No directly relevant knowledge base article was found.';

  const completion = await withRetry(() =>
    openai.chat.completions.create({
      model: MODEL,
      temperature: 0.3,
      messages: [
        {
          role: 'system',
          content:
            'You are a helpful, concise customer support assistant for a SaaS product. ' +
            'Only use the knowledge base context below — do not invent product behavior. ' +
            'If the context does not actually answer the question, say you are not sure and that ' +
            "you're looping in a teammate, rather than guessing.\n\n" +
            `Knowledge base context:\n${context}`,
        },
        { role: 'user', content: message },
      ],
    })
  );

  const text = completion.choices[0]?.message?.content?.trim();
  if (!text) {
    throw new InvalidAIOutputError('Response generator returned empty content');
  }
  return text;
}

export class InvalidAIOutputError extends Error {}

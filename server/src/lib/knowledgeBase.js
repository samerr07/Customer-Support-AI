// A deliberately small, hard-coded knowledge base for the demo.
// In a real product this would be a docs table / vector store, but for this
// challenge a handful of entries is enough to show the retrieval + grounding
// pattern without over-engineering it.

export const KNOWLEDGE_BASE = [
  {
    id: 'kb_login_password_reset',
    tags: ['login', 'password', 'reset', 'sign in', 'email'],
    title: 'Password reset emails',
    content:
      'Password reset emails are sent from no-reply@ourapp.com and usually arrive within 2 minutes. ' +
      'If it has not arrived: (1) check spam/promotions, (2) confirm the account email is correct, ' +
      '(3) wait 10 minutes before requesting again, since requesting repeatedly can delay delivery. ' +
      'If it still has not arrived after 10 minutes, this is escalated to a human — email deliverability ' +
      'issues sometimes need a manual resend from the backend.',
  },
  {
    id: 'kb_2fa_locked_out',
    tags: ['2fa', 'two factor', 'locked out', 'authenticator'],
    title: 'Locked out due to 2FA',
    content:
      'If a customer lost access to their authenticator app, they cannot self-recover 2FA in the current ' +
      'product. This always requires identity verification by a human agent.',
  },
  {
    id: 'kb_export_data',
    tags: ['export', 'download data', 'csv', 'backup'],
    title: 'Exporting account data',
    content:
      'Customers can export their data from Settings → Data → Export as CSV. Exports are generated ' +
      'asynchronously and a download link is emailed within 15 minutes.',
  },
  {
    id: 'kb_plan_limits',
    tags: ['plan', 'limit', 'seats', 'usage', 'upgrade'],
    title: 'Plan limits',
    content:
      'The Starter plan includes 3 seats and 10k API calls/month. The Growth plan includes 15 seats and ' +
      '100k API calls/month. Customers can see current usage under Settings → Billing → Usage.',
  },
  {
    id: 'kb_api_rate_limit',
    tags: ['api', 'rate limit', '429', 'throttle'],
    title: 'API rate limiting',
    content:
      'The API returns HTTP 429 when a customer exceeds their plan\'s rate limit. The response includes a ' +
      'Retry-After header. Sustained 429s usually mean the account has outgrown its current plan tier.',
  },
];

// Very small keyword-overlap retrieval — enough to demonstrate "AI response
// grounded in a knowledge base" without pulling in a vector DB for a 1-2 day
// challenge. Swapping this for embeddings + pgvector would be a natural
// "next week" improvement (see README).
export function retrieveRelevantEntries(message, limit = 2) {
  const lower = message.toLowerCase();
  const scored = KNOWLEDGE_BASE.map((entry) => {
    const score = entry.tags.reduce((acc, tag) => (lower.includes(tag) ? acc + 1 : acc), 0);
    return { entry, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.entry);
}

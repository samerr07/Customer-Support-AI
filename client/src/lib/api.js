// Thin wrapper around the backend REST API.
// The backend (not the browser) talks to Supabase + the LLM, so that
// service-role keys and API keys never reach the client bundle.

const BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8787';

async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });

  let body = null;
  try {
    body = await res.json();
  } catch {
    // no body / not JSON — leave as null
  }

  if (!res.ok) {
    const message = body?.error || `Request failed with status ${res.status}`;
    throw new Error(message);
  }
  return body;
}

export const api = {
  createConversation: (customer) =>
    request('/api/conversations', {
      method: 'POST',
      body: JSON.stringify({ customer }),
    }),

  listConversations: () => request('/api/conversations'),

  getConversation: (id) => request(`/api/conversations/${id}`),

  sendMessage: (conversationId, content) =>
    request(`/api/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    }),
};

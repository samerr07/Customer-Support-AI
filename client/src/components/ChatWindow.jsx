import { useEffect, useRef, useState } from 'react';
import { MessageBubble } from './MessageBubble';
import { CategoryBadge, StatusPill } from './StatusBadge';

export function ChatWindow({ conversation, onSend, sending }) {
  const [draft, setDraft] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation?.messages?.length]);

  if (!conversation) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-center">
        <p className="font-display text-xl font-semibold text-ink">No conversation selected</p>
        <p className="max-w-sm text-sm text-ink-soft">
          Pick a conversation on the left, or start a new one to see the AI classify and respond
          to a customer message.
        </p>
      </div>
    );
  }

  const latestCategory = conversation.latest_category;
  const isEscalated = conversation.status === 'escalated';

  async function handleSubmit(e) {
    e.preventDefault();
    if (!draft.trim() || isEscalated) return;
    const text = draft.trim();
    setDraft('');
    await onSend(text);
  }

  return (
    <div className="flex h-full flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-line bg-surface px-6 py-4">
        <div>
          <h2 className="font-display text-base font-semibold text-ink">
            {conversation.customer_name || conversation.customer_email}
          </h2>
          <p className="text-xs text-ink-soft">{conversation.customer_email}</p>
        </div>
        <div className="flex items-center gap-2">
          {latestCategory && <CategoryBadge category={latestCategory} />}
          <StatusPill status={conversation.status} />
        </div>
      </div>

      {isEscalated && (
        <div className="border-b border-line bg-urgent-soft px-6 py-2.5 text-sm text-urgent">
          This conversation was escalated to a human agent
          {conversation.escalation_reason ? `: ${conversation.escalation_reason}` : '.'} The AI
          has stopped auto-responding.
        </div>
      )}

      <div className="scrollbar-thin flex-1 space-y-4 overflow-y-auto px-6 py-6">
        {conversation.messages.map((m) => (
          <MessageBubble key={m.id} message={m} />
        ))}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={handleSubmit} className="border-t border-line bg-surface px-6 py-4">
        <div className="flex items-end gap-3">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit(e);
              }
            }}
            disabled={isEscalated || sending}
            rows={1}
            placeholder={
              isEscalated ? 'Waiting for a human agent…' : 'Type a message as the customer…'
            }
            className="max-h-32 flex-1 resize-none rounded-xl border border-line px-4 py-2.5 text-sm outline-none focus:border-brand disabled:bg-surface-sunken disabled:text-ink-faint"
          />
          <button
            type="submit"
            disabled={isEscalated || sending || !draft.trim()}
            className="rounded-xl bg-brand px-4 py-2.5 text-sm font-medium text-white transition hover:opacity-90 disabled:opacity-40"
          >
            {sending ? 'Sending…' : 'Send'}
          </button>
        </div>
      </form>
    </div>
  );
}

import { StatusPill } from './StatusBadge';

export function ConversationSidebar({ conversations, activeId, onSelect, onNew, loading }) {
  return (
    <aside className="flex h-full w-80 shrink-0 flex-col border-r border-line bg-surface">
      <div className="flex items-center justify-between border-b border-line px-4 py-4">
        <h1 className="font-display text-lg font-semibold tracking-tight text-ink">
          Support Console
        </h1>
        <button
          onClick={onNew}
          className="rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white transition hover:opacity-90"
        >
          + New
        </button>
      </div>

      <div className="scrollbar-thin flex-1 overflow-y-auto">
        {loading && (
          <p className="px-4 py-6 text-sm text-ink-faint">Loading conversations…</p>
        )}
        {!loading && conversations.length === 0 && (
          <div className="px-4 py-8 text-sm text-ink-faint">
            No conversations yet. Start one with “+ New”.
          </div>
        )}
        <ul>
          {conversations.map((c) => (
            <li key={c.id}>
              <button
                onClick={() => onSelect(c.id)}
                className={`block w-full border-b border-line px-4 py-3 text-left transition hover:bg-canvas ${
                  activeId === c.id ? 'bg-brand-soft' : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-medium text-sm text-ink">
                    {c.customer_name || c.customer_email || 'Customer'}
                  </span>
                </div>
                <p className="mt-1 truncate text-xs text-ink-soft">
                  {c.last_message || 'No messages yet'}
                </p>
                <div className="mt-2">
                  <StatusPill status={c.status} />
                </div>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </aside>
  );
}

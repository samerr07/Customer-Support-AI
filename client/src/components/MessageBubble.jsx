function formatTime(ts) {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function MessageBubble({ message }) {
  const isCustomer = message.sender === 'customer';
  const isSystem = message.sender === 'system';

  if (isSystem) {
    return (
      <div className="flex justify-center py-1">
        <span className="rounded-full bg-surface-sunken px-3 py-1 text-xs text-ink-soft">
          {message.content}
        </span>
      </div>
    );
  }

  return (
    <div className={`flex ${isCustomer ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[75%] ${isCustomer ? 'items-end' : 'items-start'} flex flex-col gap-1`}>
        <div
          className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
            isCustomer
              ? 'bg-brand text-white rounded-br-sm'
              : 'bg-surface border border-line text-ink rounded-bl-sm'
          }`}
        >
          {message.content}
        </div>
        <span className="px-1 text-[11px] text-ink-faint">
          {isCustomer ? 'Customer' : 'AI Assistant'} · {formatTime(message.created_at)}
        </span>
      </div>
    </div>
  );
}

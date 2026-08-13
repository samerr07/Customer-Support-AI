const CATEGORY_STYLES = {
  general_question: { label: 'General question', bg: 'bg-general-soft', fg: 'text-general' },
  technical_issue: { label: 'Technical issue', bg: 'bg-technical-soft', fg: 'text-technical' },
  billing: { label: 'Billing', bg: 'bg-billing-soft', fg: 'text-billing' },
  urgent: { label: 'Urgent', bg: 'bg-urgent-soft', fg: 'text-urgent' },
};

export function CategoryBadge({ category }) {
  const style = CATEGORY_STYLES[category];
  if (!style) return null;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${style.bg} ${style.fg}`}
    >
      {style.label}
    </span>
  );
}

export function StatusPill({ status }) {
  if (status === 'escalated') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-urgent-soft px-2.5 py-0.5 text-xs font-medium text-urgent">
        <span className="h-1.5 w-1.5 rounded-full bg-urgent" />
        Escalated — awaiting agent
      </span>
    );
  }
  if (status === 'resolved') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-general-soft px-2.5 py-0.5 text-xs font-medium text-general">
        <span className="h-1.5 w-1.5 rounded-full bg-general" />
        Resolved
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-sunken px-2.5 py-0.5 text-xs font-medium text-ink-soft">
      <span className="h-1.5 w-1.5 rounded-full bg-ink-faint" />
      Open
    </span>
  );
}

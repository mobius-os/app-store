// Shared status treatment for Store rows, promotions and app details.
export function StatusBadge({ children, tone = 'neutral' }) {
  return <span className={`st-status-badge is-${tone}`}>{children}</span>
}

export function StatusBadge({ status }) {
  const normalized = ["archived", "pending", "processing", "failed"].includes(status)
    ? status
    : "pending";

  return (
    <span className={`status-badge status-${normalized}`}>
      {normalized}
    </span>
  );
}

export function EmptyState({ title, description, action = null }) {
  return (
    <div className="empty-state card">
      <h3 style={{ margin: "0 0 6px", color: "var(--text-primary)" }}>{title}</h3>
      <p style={{ margin: "0 0 16px", fontSize: "14px" }}>{description}</p>
      {action}
    </div>
  );
}

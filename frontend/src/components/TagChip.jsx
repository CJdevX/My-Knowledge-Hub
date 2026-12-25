export function TagChip({ label, count = null, onClick = null }) {
  return (
    <button
      type="button"
      className="tag-chip"
      onClick={onClick}
    >
      <span>#{label}</span>
      {count !== null && <span>({count})</span>}
    </button>
  );
}

import { normalizeTagInput } from "../utils/formatters";

export function TagEditor({ tags, draft, onDraftChange, onTagsChange }) {
  const commitTag = (rawValue) => {
    const cleaned = normalizeTagInput(rawValue);
    if (!cleaned) {
      return;
    }

    if (!tags.includes(cleaned)) {
      onTagsChange([...tags, cleaned]);
    }
    onDraftChange("");
  };

  const handleKeyDown = (event) => {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      commitTag(draft);
    } else if (event.key === "Backspace" && !draft && tags.length > 0) {
      onTagsChange(tags.slice(0, -1));
    }
  };

  const handleChange = (event) => {
    const value = event.target.value;
    if (value.includes(",")) {
      const parts = value.split(",");
      const last = parts.pop() || "";
      const nextTags = [...tags];

      for (const part of parts) {
        const cleaned = normalizeTagInput(part);
        if (cleaned && !nextTags.includes(cleaned)) {
          nextTags.push(cleaned);
        }
      }

      onTagsChange(nextTags);
      onDraftChange(last);
      return;
    }

    onDraftChange(value);
  };

  const removeTag = (tagToRemove) => {
    onTagsChange(tags.filter((tag) => tag !== tagToRemove));
  };

  return (
    <div className="tag-editor-box">
      {tags.map((tag) => (
        <span key={tag} className="tag-chip-removable">
          <span>#{tag}</span>
          <button
            type="button"
            className="tag-remove-btn"
            onClick={() => removeTag(tag)}
            aria-label={`Remove tag ${tag}`}
          >
            ×
          </button>
        </span>
      ))}

      <input
        id="capture-tags"
        type="text"
        className="tag-editor-input"
        placeholder={tags.length === 0 ? "Type a tag and press Enter (e.g. react, ai)" : "Add another tag..."}
        value={draft}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={() => commitTag(draft)}
      />
    </div>
  );
}

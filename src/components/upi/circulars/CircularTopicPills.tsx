import { CIRCULAR_TOPICS, type CircularTopicId } from "@/lib/upi/circularTopics";

/** "All topics" + the fixed topic list, styled like CircularYearPills. */
export function CircularTopicPills({
  selected,
  onSelect,
}: {
  selected: CircularTopicId | null;
  onSelect: (topic: CircularTopicId | null) => void;
}) {
  const pill = (active: boolean) =>
    `flex-shrink-0 px-3 py-1.5 text-xs font-medium rounded-full transition-all whitespace-nowrap ${
      active ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
    }`;
  return (
    <div
      role="group"
      aria-label="Filter by topic"
      className="flex items-center gap-0.5 bg-foreground/[0.04] p-1 rounded-full ring-1 ring-black/5 overflow-x-auto sm:flex-wrap sm:overflow-visible [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      <button
        type="button"
        aria-pressed={selected === null}
        onClick={() => onSelect(null)}
        className={pill(selected === null)}
      >
        All topics
      </button>
      {CIRCULAR_TOPICS.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={selected === t.id}
          onClick={() => onSelect(t.id)}
          className={pill(selected === t.id)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

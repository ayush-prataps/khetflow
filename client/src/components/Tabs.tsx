/** One tab for each part of a page, such as each kind of machine. */
export const Tabs = <Id extends string | number>(props: {
  label: string;
  tabs: { id: Id; name: string }[];
  value?: Id;
  onChange: (id: Id) => void;
}) => (
  <div
    role="tablist"
    aria-label={props.label}
    className="border-line mb-2 flex gap-1 overflow-x-auto border-b"
  >
    {props.tabs.map((tab) => (
      <button
        key={tab.id}
        type="button"
        role="tab"
        aria-selected={tab.id === props.value}
        onClick={() => props.onChange(tab.id)}
        className="aria-selected:border-leaf aria-selected:text-leaf-dark text-soft min-h-11 border-b-2 border-transparent px-3 whitespace-nowrap aria-selected:font-medium"
      >
        {tab.name}
      </button>
    ))}
  </div>
);

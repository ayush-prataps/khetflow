/** One tab for each kind of machine or tool. */
export const RentalTabs = (props: {
  types: { id: number; name: string }[];
  value?: number;
  onChange: (id: number) => void;
}) => (
  <div
    role="tablist"
    aria-label="Machine or tool"
    className="border-line mb-2 flex gap-1 overflow-x-auto border-b"
  >
    {props.types.map((type) => (
      <button
        key={type.id}
        type="button"
        role="tab"
        aria-selected={type.id === props.value}
        onClick={() => props.onChange(type.id)}
        className="aria-selected:border-leaf aria-selected:text-leaf-dark text-soft min-h-11 border-b-2 border-transparent px-3 whitespace-nowrap aria-selected:font-medium"
      >
        {type.name}
      </button>
    ))}
  </div>
);

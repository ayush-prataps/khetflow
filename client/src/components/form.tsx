import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { X } from 'lucide-react';

const BOX =
  'min-h-11 w-full rounded-lg border bg-white px-3 placeholder:text-soft/60 focus:outline-2 focus:outline-offset-0 focus:outline-leaf';
const edge = (error?: string) => (error ? 'border-brick' : 'border-line');

function Labelled(props: {
  id: string;
  label: string;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  const { id, label, error, hint, children } = props;
  return (
    <div>
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-note`} className="text-brick mt-1 text-sm">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-note`} className="text-soft mt-1 text-sm">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

interface Shared {
  label: string;
  error?: string;
  hint?: ReactNode;
}

export function TextBox({ label, error, hint, ...rest }: ComponentProps<'input'> & Shared) {
  const id = useId();
  return (
    <Labelled {...{ id, label, error, hint }}>
      <input
        id={id}
        className={`${BOX} ${edge(error)}`}
        aria-invalid={!!error}
        aria-describedby={`${id}-note`}
        {...rest}
      />
    </Labelled>
  );
}

export const PhoneBox = (props: ComponentProps<'input'> & Partial<Shared>) => (
  <TextBox
    label="Phone number"
    type="tel"
    inputMode="numeric"
    autoComplete="off"
    placeholder="10 digits"
    maxLength={16}
    {...props}
  />
);

/** A password with a tick box to see what was typed. */
export function PasswordBox(props: ComponentProps<'input'> & Shared) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <TextBox
        type={visible ? 'text' : 'password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        {...props}
      />
      <label className="mt-1 flex min-h-11 cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          className="accent-leaf size-5"
          checked={visible}
          onChange={(event) => setVisible(event.target.checked)}
        />
        Show what I type
      </label>
    </div>
  );
}

export function SelectBox({
  label,
  error,
  hint,
  children,
  ...rest
}: ComponentProps<'select'> & Shared) {
  const id = useId();
  return (
    <Labelled {...{ id, label, error, hint }}>
      <select
        id={id}
        className={`${BOX} ${edge(error)}`}
        aria-invalid={!!error}
        aria-describedby={`${id}-note`}
        {...rest}
      >
        {children}
      </select>
    </Labelled>
  );
}

/** A short list of choices shown side by side, so one tap is enough. */
export function Choices<Value extends string>(props: {
  label: string;
  value: Value | null;
  options: Record<Value, string>;
  onChange: (value: Value) => void;
  error?: string;
  hint?: string;
}) {
  const name = useId();
  return (
    <fieldset>
      <legend className="mb-1 font-medium">{props.label}</legend>
      {props.hint && <p className="text-soft mb-2 text-sm">{props.hint}</p>}
      <div className="flex flex-wrap gap-2">
        {(Object.entries(props.options) as [Value, string][]).map(([value, text]) => (
          <label
            key={value}
            className="border-line has-checked:border-leaf has-checked:bg-leaf-light has-checked:text-leaf-dark has-focus-visible:outline-leaf flex min-h-11 cursor-pointer items-center rounded-lg border bg-white px-4 has-checked:font-medium has-focus-visible:outline-2"
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={props.value === value}
              onChange={() => props.onChange(value)}
            />
            {text}
          </label>
        ))}
      </div>
      {props.error && <p className="text-brick mt-1 text-sm">{props.error}</p>}
    </fieldset>
  );
}

/** Uses the browser's own dialog, which handles focus and the Escape key. */
export function Dialog(props: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    // Start in the first box to fill, not on the close button.
    ref.current?.querySelector<HTMLElement>('input:not([type=radio]), select')?.focus();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={props.onClose}
      aria-label={props.title}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl p-5 shadow-xl sm:p-6"
    >
      <div className="mb-4 flex items-start justify-between gap-4">
        <h2>{props.title}</h2>
        <button
          type="button"
          aria-label="Close"
          onClick={() => ref.current?.close()}
          className="text-soft hover:text-ink -m-2 p-2"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>
      {props.children}
    </dialog>
  );
}

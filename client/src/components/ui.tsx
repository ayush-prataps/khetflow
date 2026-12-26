import { useEffect, type ComponentProps, type ReactNode } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, CircleAlert, LoaderCircle } from 'lucide-react';
import { Link } from 'react-router';
import type { ApiError } from '../lib/api.ts';

const BUTTON =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 font-medium whitespace-nowrap transition-colors disabled:opacity-60 sm:min-h-10';
const LOOKS = {
  primary: 'bg-leaf text-white hover:bg-leaf-dark',
  plain: 'border border-line bg-white hover:bg-shade',
  quiet: 'text-leaf hover:bg-leaf-light',
  danger: 'bg-brick text-white hover:opacity-90',
};
type Look = keyof typeof LOOKS;

export function Button({
  look = 'primary',
  busy = false,
  className = '',
  children,
  ...rest
}: ComponentProps<'button'> & { look?: Look; busy?: boolean }) {
  return (
    <button
      type="button"
      className={`${BUTTON} ${LOOKS[look]} ${className}`}
      {...rest}
      disabled={busy || rest.disabled}
    >
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export const ButtonLink = ({
  look = 'primary',
  className = '',
  ...rest
}: ComponentProps<typeof Link> & { look?: Look }) => (
  <Link className={`${BUTTON} ${LOOKS[look]} ${className}`} {...rest} />
);

/** Big enough for a thumb in a field. */
export const BIG = 'min-h-14 w-full text-lg sm:min-h-14';

export const BackLink = ({ to, children }: { to: string; children: string }) => (
  <Link
    to={to}
    className="text-leaf mb-2 -ml-1 inline-flex min-h-11 items-center gap-1 font-medium"
  >
    <ArrowLeft className="size-5" aria-hidden /> {children}
  </Link>
);

export function PageHeader({
  title,
  note,
  children,
}: {
  title: string;
  note?: ReactNode;
  children?: ReactNode;
}) {
  // A new page, or the page shown after saving, always starts at the top.
  useEffect(() => {
    // Braces matter: newer browsers return a value here, and React must not receive it.
    window.scrollTo(0, 0);
  }, []);
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div>
        <h1>{title}</h1>
        {note && <p className="text-soft mt-1">{note}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

const TONES = {
  calm: 'bg-shade text-soft',
  good: 'bg-leaf-light text-leaf-dark',
  wait: 'bg-mustard-light text-mustard',
  bad: 'bg-brick-light text-brick',
};
export const Tag = ({
  tone = 'calm',
  children,
}: {
  tone?: keyof typeof TONES;
  children: ReactNode;
}) => (
  <span
    className={`inline-block rounded px-2 text-sm font-medium whitespace-nowrap ${TONES[tone]}`}
  >
    {children}
  </span>
);

export function ErrorNote({
  error,
  retry,
}: {
  error: Pick<ApiError, 'message'> | null;
  retry?: () => void;
}) {
  if (!error) return null;
  return (
    <div
      role="alert"
      className="bg-brick-light text-brick flex items-start gap-3 rounded-lg px-4 py-3"
    >
      <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
      <div>
        <p>{error.message}</p>
        {retry && (
          <button type="button" onClick={retry} className="mt-1 font-medium underline">
            Try again
          </button>
        )}
      </div>
    </div>
  );
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="border-line rounded-lg border border-dashed px-6 py-10 text-center">
    <p className="font-medium">{title}</p>
    {children && <div className="text-soft mt-1">{children}</div>}
  </div>
);

/** Names on the left, facts on the right. Rows without a fact are left out. */
export const Facts = ({ rows }: { rows: [name: string, fact: ReactNode][] }) => (
  <dl className="grid grid-cols-[8rem_1fr] gap-y-2">
    {rows
      .filter(([, fact]) => fact)
      .map(([name, fact]) => (
        <div key={name} className="contents">
          <dt className="text-soft">{name}</dt>
          <dd>{fact}</dd>
        </div>
      ))}
  </dl>
);

export const Loading = ({ rows = 5 }: { rows?: number }) => (
  <div role="status" aria-label="Loading" className="animate-pulse space-y-3">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="bg-shade h-12 rounded-lg" />
    ))}
  </div>
);

/** Shows loading and error states, then the content once it is here. */
export function Loaded<Data>({
  query,
  rows,
  children,
}: {
  query: { data?: Data; error: Error | null; refetch: () => unknown };
  rows?: number;
  children: (data: Data) => ReactNode;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) return <ErrorNote error={query.error} retry={() => void query.refetch()} />;
  return <Loading rows={rows} />;
}

export function Pager(props: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { page, pageSize, total, onPage } = props;
  if (total <= pageSize) return null;
  const last = Math.ceil(total / pageSize);
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-end gap-2">
      <span className="text-soft mr-2 tabular-nums">
        {(page - 1) * pageSize + 1} to {Math.min(page * pageSize, total)} of{' '}
        {total.toLocaleString('en-IN')}
      </span>
      <Button
        look="plain"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => onPage(page - 1)}
      >
        <ChevronLeft className="size-4" aria-hidden />
      </Button>
      <Button
        look="plain"
        aria-label="Next page"
        disabled={page >= last}
        onClick={() => onPage(page + 1)}
      >
        <ChevronRight className="size-4" aria-hidden />
      </Button>
    </nav>
  );
}

/** A Hindi message as the farmer sees it. */
export const PhoneMessage = ({ body }: { body: string }) => (
  <p
    lang="hi"
    className="bg-leaf-light max-w-md rounded-xl rounded-tl-sm px-4 py-3 leading-relaxed whitespace-pre-line"
  >
    {body}
  </p>
);

export const INDIA = 'Asia/Kolkata';

export const rupees = (paise: number) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: paise % 100 === 0 ? 0 : 2,
  }).format(paise / 100);

export const acres = (value: number) => `${value} ${value === 1 ? 'acre' : 'acres'}`;

export const hours = (value: number) => `${value} ${value === 1 ? 'hour' : 'hours'}`;

export const litres = (value: number) => `${value} ${value === 1 ? 'litre' : 'litres'}`;

export const phoneNumber = (phone: string) => `${phone.slice(0, 5)} ${phone.slice(5)}`;

/** Accepts 'YYYY-MM-DD' or a full timestamp. */
export const day = (value: string | Date) =>
  new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: INDIA });

export const weekday = (value: string | Date) =>
  new Date(value).toLocaleDateString('en-IN', { weekday: 'short', timeZone: INDIA });

export const dayRange = (from: string, to: string) =>
  from === to ? day(from) : `${day(from)} to ${day(to)}`;

export const dayAndTime = (value: string | Date) =>
  new Date(value).toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: INDIA,
  });

export const time = (value: string | Date) =>
  new Date(value).toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: INDIA,
  });

export const minutesSince = (value: string | Date, now = new Date()) =>
  Math.max(0, Math.round((now.getTime() - new Date(value).getTime()) / 60_000));

export function timeAgo(value: string | Date, now = new Date()) {
  const minutes = minutesSince(value, now);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? '1 hour ago' : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  return days === 1 ? '1 day ago' : `${days} days ago`;
}

export const count = (n: number, one: string, many = `${one}s`) =>
  `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** "मंगलवार, 29 दिसंबर" */
export const dayHi = (value: string | Date) =>
  new Date(value).toLocaleDateString('hi-IN', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: INDIA,
  });
/** "सुबह 8:30 बजे", the way people say it. */
export function timeHi(value: string | Date) {
  const [hour, minute] = new Date(value)
    .toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: INDIA })
    .split(':')
    .map(Number) as [number, number];
  const part = hour < 12 ? 'सुबह' : hour < 16 ? 'दोपहर' : 'शाम';
  const clock = `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''}`;
  return `${part} ${clock} बजे`;
}

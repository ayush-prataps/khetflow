import { useSyncExternalStore } from 'react';
import type { z } from 'zod';
import type { workInput } from '@shared/schemas.ts';
import type { Answer, PayMethod, Problem } from '@shared/labels.ts';
import { ApiError, api } from './api.ts';

// Every step of a job is written on the phone first and leaves it only after the office computer has
// confirmed it, so a weak network in the field loses nothing. Works over plain http on an iPhone.

interface Written {
  /** Also sent with a diesel entry, so an entry that arrives twice is saved once. */
  key: string;
  userId: number;
  jobId: number;
  savedAt: number;
  /** Why the office computer refused it. It stays here until the operator enters it again. */
  problem?: string;
  /** Confirmed. Only waits for the job list to be read again, so the screen does not jump back. */
  sent?: boolean;
}
export interface Finish {
  kind: 'FINISH';
  work: z.output<typeof workInput>;
  answer: Answer;
  signerName: string | null;
  note: string | null;
  shownAmountPaise: number;
  /** Raw bytes, because Safari does not reliably keep photo files. */
  photo: ArrayBuffer;
  signature: ArrayBuffer | null;
  photoFileId?: number;
  signatureFileId?: number;
}
interface Broken {
  kind: 'BREAKDOWN';
  machineId: number;
  wrong: Problem;
  /** The whole field goes to another machine. */
  nothingDone: boolean;
}
interface Paid {
  kind: 'PAYMENT';
  entryId: string;
  rupees: number;
  method: PayMethod;
  upiRef: string | null;
}
type What =
  | { kind: 'START'; meterStart: number }
  | { kind: 'DIESEL'; litres: number }
  | Broken
  | Finish
  | Paid;
export type Step = Written & What;

export function newKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

// The phone's own storage
const openStore = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('khetflow', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('steps', { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
async function onPhone<T>(mode: IDBTransactionMode, ask: (steps: IDBObjectStore) => IDBRequest<T>) {
  const store = await openStore();
  try {
    return await new Promise<T>((resolve, reject) => {
      const change = store.transaction('steps', mode);
      const request = ask(change.objectStore('steps'));
      change.oncomplete = () => resolve(request.result);
      change.onabort = change.onerror = () => reject(change.error);
    });
  } finally {
    store.close();
  }
}
const keep = (step: Step) => onPhone('readwrite', (steps) => steps.put(step));
const TOO_LONG = 5000;
const inTime = <T>(work: Promise<T>) =>
  Promise.race([
    work,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Too slow')), TOO_LONG)),
  ]);

// What the screen shows
let steps: Step[] = [];
const watchers = new Set<() => void>();
function show(next: Step[]) {
  steps = next;
  watchers.forEach((tell) => tell());
}
const watch = (tell: () => void) => {
  watchers.add(tell);
  return () => void watchers.delete(tell);
};
/** The steps of the person who is logged in that are not confirmed yet, oldest first. */
export const useSteps = () => useSyncExternalStore(watch, () => steps);

async function send(step: Step) {
  const at = `/my/jobs/${step.jobId}`;
  const secondsAgo = () => Math.max(0, (Date.now() - step.savedAt) / 1000);
  if (step.kind === 'START')
    return api.post(`${at}/start`, { meterStart: step.meterStart, secondsAgo: secondsAgo() });
  if (step.kind === 'DIESEL')
    return api.post(`${at}/diesel`, {
      entryId: step.key,
      litres: step.litres,
      secondsAgo: secondsAgo(),
    });
  if (step.kind === 'PAYMENT') {
    const { entryId, rupees, method, upiRef } = step;
    return api.post(`${at}/payment`, {
      ...{ entryId, rupees, method, upiRef },
      secondsAgo: secondsAgo(),
    });
  }
  if (step.kind === 'BREAKDOWN') {
    const { machineId, wrong, nothingDone } = step;
    return api.post(`${at}/breakdown`, { machineId, problem: wrong, nothingDone });
  }
  const upload = (path: string, bytes: ArrayBuffer) =>
    api.post<{ id: number }>(path, new Blob([bytes])).then((file) => file.id);
  step.photoFileId ??= await upload('/my/photos', step.photo);
  if (step.signature) step.signatureFileId ??= await upload('/my/signatures', step.signature);
  const { work, answer, signerName, note, shownAmountPaise, photoFileId, signatureFileId } = step;
  return api.post(`${at}/finish`, {
    ...work,
    ...{ answer, signerName, note, shownAmountPaise, photoFileId, signatureFileId },
    secondsAgo: secondsAgo(),
  });
}

/** Trying again helps when the network or the server failed, not when the server said no. */
const refused = (error: unknown): error is ApiError =>
  error instanceof ApiError && error.status >= 400 && error.status < 500 && error.status !== 401;

let sending = false;
/** Sends what is waiting, in order. Stops at the first network problem and is called again later. */
export async function sendSteps(readJobsAgain: () => Promise<unknown>) {
  if (sending) return;
  sending = true;
  try {
    for (;;) {
      const blocked = new Set(steps.filter((step) => step.problem).map((step) => step.jobId));
      const step = steps.find((one) => !one.sent && !blocked.has(one.jobId));
      if (!step) break;
      try {
        await send(step);
        show(steps.map((one) => (one === step ? { ...one, sent: true } : one)));
        await onPhone('readwrite', (all) => all.delete(step.key)).catch(() => undefined);
      } catch (error) {
        if (!refused(error)) break;
        const problem = { ...step, problem: Object.values(error.fields)[0] ?? error.message };
        show(steps.map((one) => (one === step ? problem : one)));
        await keep(problem).catch(() => undefined);
      }
    }
    if (steps.some((step) => step.sent)) {
      await readJobsAgain();
      show(steps.filter((step) => !step.sent));
    }
  } catch {
    // The list could not be read again. The next round does it.
  } finally {
    sending = false;
  }
}

/** Reads what this person left on the phone, for example before the page was closed. */
export async function loadSteps(userId: number) {
  const kept = await inTime(onPhone<Step[]>('readonly', (all) => all.getAll())).catch(() => []);
  const known = new Set(steps.map((step) => step.key));
  show(
    [...steps, ...kept.filter((step) => step.userId === userId && !known.has(step.key))].sort(
      (a, b) => a.savedAt - b.savedAt,
    ),
  );
}

/**
 * Writes a step on the phone. If the phone cannot keep it (a private tab, no space), it is only
 * accepted once the office computer has it, so nothing is ever shown as saved when it is not.
 */
export async function saveStep(userId: number, jobId: number, what: What) {
  const step: Step = { ...what, key: newKey(), userId, jobId, savedAt: Date.now() };
  const kept = await inTime(keep(step)).then(
    () => true,
    () => false,
  );
  if (!kept) {
    await send(step).catch((error: unknown) => {
      throw refused(error)
        ? error
        : new ApiError(
            0,
            'Not saved. This phone cannot keep it and there is no connection. Stay on this page and try again.',
          );
    });
  }
  show([...steps, { ...step, sent: !kept }]);
}

/** Forgets the refused steps of a job, so the operator can enter them again. */
export async function dropSteps(jobId: number) {
  const dropped = steps.filter((step) => step.jobId === jobId);
  for (const { key } of dropped)
    await onPhone('readwrite', (all) => all.delete(key)).catch(() => undefined);
  show(steps.filter((step) => step.jobId !== jobId));
}

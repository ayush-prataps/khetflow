import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { z } from 'zod';
import { ApiError, api } from './api.ts';
import type { Lookups, TodayView, User } from './types.ts';

export const useUser = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: () => api.get<User | null>('/me'),
    staleTime: Infinity,
  });

export const useLookups = () =>
  useQuery({
    queryKey: ['lookups'],
    queryFn: () => api.get<Lookups>('/lookups'),
    // Someone else may add a group or change a rate, so this is asked for again after a minute.
    staleTime: 60_000,
  });

/** What needs doing now, used by the Today page and the numbers in the menu. */
export const useToday = () =>
  useQuery({
    queryKey: ['today'],
    queryFn: () => api.get<TodayView>('/today'),
    refetchInterval: 15_000,
  });

/** The page that gives every booking a time, in the order people asked. */
export const GIVE_TIMES = '/plan/change?kind=QUEUE';

/** Saves something, then refreshes every list on screen. */
export function useSave<Input, Output>(
  save: (input: Input) => Promise<Output>,
  done?: (output: Output) => void,
) {
  const queries = useQueryClient();
  return useMutation<Output, ApiError, Input>({
    mutationFn: save,
    onSuccess: async (output) => {
      done?.(output);
      await queries.invalidateQueries({ predicate: (query) => query.queryKey[0] !== 'me' });
    },
  });
}

/** Holds a form's values and checks them with the same rules the server uses. */
export function useForm<Values extends object>(initial: Values) {
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Changes some values and clears the notes about them. */
  const change = (changes: Partial<Values>) => {
    setValues((current) => ({ ...current, ...changes }));
    setErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => !(key in changes))),
    );
  };
  const set = <Key extends keyof Values>(key: Key, value: Values[Key]) =>
    change({ [key]: value } as unknown as Partial<Values>);
  /** Returns the cleaned values, or null after marking what is wrong. */
  function check<Schema extends z.ZodType>(
    schema: Schema,
    input: unknown = values,
  ): z.output<Schema> | null {
    const result = schema.safeParse(input);
    setErrors(
      result.success
        ? {}
        : Object.fromEntries(
            result.error.issues.map((issue) => [issue.path.join('.'), issue.message]),
          ),
    );
    return result.success ? result.data : null;
  }
  return { values, set, change, errors, setErrors, check, reset: () => setValues(initial) };
}

/** Today in India as 'YYYY-MM-DD', moved by a number of days. */
export const dayFromToday = (days = 0) =>
  new Date(Date.now() + days * 86_400_000).toLocaleDateString('en-CA', {
    timeZone: 'Asia/Kolkata',
  });

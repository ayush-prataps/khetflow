import type { Request, RequestHandler, Response } from 'express';
import type { Role } from '@shared/labels.ts';
import { config } from './config.ts';
import { AppError } from './errors.ts';
import { SESSION_DAYS, userForToken, type CurrentUser } from './rules/login.ts';

declare module 'express-serve-static-core' {
  interface Request {
    user?: CurrentUser;
  }
}

const COOKIE = 'khetflow_session';
const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: config.cookieSecure,
  path: '/',
} as const;

export const sessionToken = (req: Request) =>
  req.headers.cookie
    ?.split('; ')
    .find((part) => part.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);

export const setSession = (res: Response, token: string) =>
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_DAYS * 86_400_000 });
export const clearSession = (res: Response) => res.clearCookie(COOKIE, cookieOptions);

export async function currentUser(req: Request) {
  const token = sessionToken(req);
  return token ? userForToken(token) : undefined;
}

/** Lets the request through only for a logged-in person with one of these roles. */
export const allow =
  (...roles: Role[]): RequestHandler =>
  async (req, _res, next) => {
    req.user = await currentUser(req);
    if (!req.user) throw new AppError(401, 'Please log in.');
    if (!roles.includes(req.user.role)) throw new AppError(403, 'You do not have access to this.');
    next();
  };

/** Other websites cannot send changes using a logged-in person's cookie. */
export const sameSiteOnly: RequestHandler = (req, _res, next) => {
  const origin = req.headers.origin;
  const from = origin && URL.canParse(origin) ? new URL(origin).host : origin;
  if (req.method !== 'GET' && origin && from !== req.headers.host) {
    throw new AppError(403, 'This change came from another website, so it was refused.');
  }
  next();
};

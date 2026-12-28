'use client';

import { auth, getAppCheckHeaders } from '@/lib/firebase';

export async function postAuthedJson<T = any>(
  url: string,
  body: unknown,
  options?: { requireAuth?: boolean }
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const user = auth?.currentUser;
  if (options?.requireAuth !== false && !user) {
    return { ok: false, status: 401, data: null };
  }

  const [idToken, appCheckHeaders] = await Promise.all([
    user ? user.getIdToken().catch(() => '') : Promise.resolve(''),
    getAppCheckHeaders().catch(() => ({})),
  ]);

  if (options?.requireAuth !== false && !idToken) {
    return { ok: false, status: 401, data: null };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
      ...appCheckHeaders,
    },
    body: JSON.stringify(body),
  });

  const data = (await res.json().catch(() => null)) as T | null;
  return { ok: res.ok, status: res.status, data };
}

export async function fetchAuthedJson<T = any>(
  url: string
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const user = auth?.currentUser;
  if (!user) {
    return { ok: false, status: 401, data: null };
  }

  const [idToken, appCheckHeaders] = await Promise.all([
    user.getIdToken().catch(() => ''),
    getAppCheckHeaders().catch(() => ({})),
  ]);

  if (!idToken) {
    return { ok: false, status: 401, data: null };
  }

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
      ...appCheckHeaders,
    },
    cache: 'no-store',
  });

  const data = (await res.json().catch(() => null)) as T | null;
  return { ok: res.ok, status: res.status, data };
}

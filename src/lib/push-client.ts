'use client';

import { postAuthedJson } from '@/lib/authed-fetch';

export async function sendClientPushNotification(
  recipientUid: string,
  title: string,
  body: string,
  data?: Record<string, string>
): Promise<{ success: boolean; error?: string }> {
  if (!recipientUid || !title || !body) {
    return { success: false, error: 'Missing required notification fields.' };
  }
  try {
    const res = await postAuthedJson<{ success?: boolean; error?: string }>(
      '/api/notifications/push',
      { recipientUid, title, body, data }
    );
    return {
      success: Boolean(res.ok && res.data?.success),
      error: res.data?.error,
    };
  } catch {
    return { success: false, error: 'Push dispatch failed.' };
  }
}

'use server';

import { revalidatePath } from 'next/cache';
import { apiRequest } from '../api';
import type { FormState } from './form-state';

/** Posts a test message to the Slack channel so a person can see alerts arrive. */
export async function sendSlackTestAction(_prev: FormState): Promise<FormState> {
  const res = await apiRequest<{ delivered: boolean }>('/notifications/slack/test', { method: 'POST' });
  revalidatePath('/data-sources');
  if (!res.ok) return { error: res.error };
  if (!res.data.delivered) return { error: 'Slack did not accept the test alert. Check SLACK_WEBHOOK_URL in .env.' };
  return { success: 'Test alert sent. Check the Slack channel.' };
}

import { Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ApiEnv } from '../config/env';

/** What a Slack alert says: the same title, body and link as the in-app notice. */
export interface SlackNotice {
  type: string;
  title: string;
  body: string;
  link?: string | null;
}

export type SlackScope = 'all' | 'autonomous' | 'off';

const SLACK_TIMEOUT_MS = 5_000;

/** Which notice types reach Slack: monitor-opened runs only, or every run outcome. */
export function shouldPost(type: string, scope: SlackScope): boolean {
  if (scope === 'off') return false;
  if (!type.startsWith('investigation.')) return false;
  if (scope === 'autonomous') return type.startsWith('investigation.autonomous_');
  return true;
}

/** Slack's mrkdwn treats &, < and > as control characters. */
export function escapeSlack(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** The incoming-webhook payload: plain `text` (notification fallback) plus two blocks. */
export function slackPayload(notice: SlackNotice, webAppUrl: string): Record<string, unknown> {
  const failed = notice.type.endsWith('failed');
  const icon = failed ? ':warning:' : notice.type.endsWith('opened') ? ':mag:' : ':white_check_mark:';
  const url = notice.link ? `${webAppUrl.replace(/\/$/, '')}${notice.link}` : null;
  const title = escapeSlack(notice.title);
  const body = escapeSlack(notice.body);
  const blocks: Record<string, unknown>[] = [
    { type: 'section', text: { type: 'mrkdwn', text: `${icon} *${title}*\n${body}` } },
  ];
  if (url) {
    blocks.push({
      type: 'context',
      elements: [{ type: 'mrkdwn', text: `<${url}|Open in HELIX>` }],
    });
  }
  return { text: `HELIX: ${notice.title}`, blocks };
}

/**
 * Mirrors investigation notices to a Slack channel through an incoming webhook
 * (SLACK_WEBHOOK_URL). Off when the variable is unset. Never throws and never
 * delays the caller: a slow or broken webhook only logs a warning.
 */
@Injectable()
export class SlackService {
  private readonly logger = new Logger(SlackService.name);
  private readonly webhookUrl: string | null;
  private readonly scope: SlackScope;
  private readonly webAppUrl: string;

  constructor(@Optional() config?: ConfigService<ApiEnv, true>) {
    this.webhookUrl = config?.get('SLACK_WEBHOOK_URL', { infer: true }) || null;
    this.scope = config?.get('SLACK_NOTIFY', { infer: true }) ?? 'all';
    this.webAppUrl = config?.get('WEB_APP_URL', { infer: true }) ?? 'http://localhost:3000';
  }

  get enabled(): boolean {
    return this.webhookUrl !== null && this.scope !== 'off';
  }

  /** Fire and forget. Returns the send promise so tests can await it. */
  post(notice: SlackNotice): Promise<boolean> {
    if (!this.webhookUrl || !shouldPost(notice.type, this.scope)) {
      return Promise.resolve(false);
    }
    return this.send(this.webhookUrl, slackPayload(notice, this.webAppUrl));
  }

  private async send(url: string, payload: Record<string, unknown>): Promise<boolean> {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(SLACK_TIMEOUT_MS),
      });
      if (!res.ok) {
        // The webhook URL is a secret: log the status only.
        this.logger.warn(`Slack webhook answered ${res.status}; alert not delivered.`);
        return false;
      }
      return true;
    } catch (err) {
      const e = err as Error;
      const reason = e.name === 'TimeoutError' ? `timed out after ${SLACK_TIMEOUT_MS}ms` : e.name;
      this.logger.warn(`Slack webhook unreachable (${reason}); alert not delivered.`);
      return false;
    }
  }
}

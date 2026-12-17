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

/** What the app may show about the Slack connection. Never includes the webhook URL. */
export interface SlackStatus {
  /** A webhook URL is set. */
  configured: boolean;
  /** Configured and SLACK_NOTIFY is not off. */
  enabled: boolean;
  scope: SlackScope;
  /** The most recent delivery attempt since the API started, if any. */
  lastDelivery: { ok: boolean; at: string; status: number | null } | null;
}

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
  private lastDelivery: SlackStatus['lastDelivery'] = null;

  constructor(@Optional() config?: ConfigService<ApiEnv, true>) {
    this.webhookUrl = config?.get('SLACK_WEBHOOK_URL', { infer: true }) || null;
    this.scope = config?.get('SLACK_NOTIFY', { infer: true }) ?? 'all';
    this.webAppUrl = config?.get('WEB_APP_URL', { infer: true }) ?? 'http://localhost:3000';
  }

  get enabled(): boolean {
    return this.webhookUrl !== null && this.scope !== 'off';
  }

  status(): SlackStatus {
    return {
      configured: this.webhookUrl !== null,
      enabled: this.enabled,
      scope: this.scope,
      lastDelivery: this.lastDelivery,
    };
  }

  /**
   * Posts a one-off test message, whatever the notice scope, so a person can
   * see the channel receive it. False when no webhook is configured.
   */
  sendTest(): Promise<boolean> {
    if (!this.webhookUrl) return Promise.resolve(false);
    return this.send(
      this.webhookUrl,
      slackPayload(
        {
          type: 'slack.test',
          title: 'Test alert',
          body: 'Slack alerts from HELIX are connected. Sent from the Data sources page.',
          link: '/data-sources',
        },
        this.webAppUrl,
      ),
    );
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
      this.lastDelivery = { ok: res.ok, at: new Date().toISOString(), status: res.status };
      if (!res.ok) {
        // The webhook URL is a secret: log the status only.
        this.logger.warn(`Slack webhook answered ${res.status}; alert not delivered.`);
        return false;
      }
      return true;
    } catch (err) {
      const e = err as Error;
      this.lastDelivery = { ok: false, at: new Date().toISOString(), status: null };
      const reason = e.name === 'TimeoutError' ? `timed out after ${SLACK_TIMEOUT_MS}ms` : e.name;
      this.logger.warn(`Slack webhook unreachable (${reason}); alert not delivered.`);
      return false;
    }
  }
}

import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { ConfigService } from '@nestjs/config';
import type { ApiEnv } from '../config/env';
import { escapeSlack, shouldPost, SlackService, slackPayload } from './slack.service';

function config(values: Partial<Record<keyof ApiEnv, unknown>>): ConfigService<ApiEnv, true> {
  return { get: (key: keyof ApiEnv) => values[key] } as unknown as ConfigService<ApiEnv, true>;
}

describe('shouldPost', () => {
  it('sends every investigation notice when scope is all', () => {
    expect(shouldPost('investigation.completed', 'all')).toBe(true);
    expect(shouldPost('investigation.autonomous_failed', 'all')).toBe(true);
  });

  it('sends only monitor-opened notices when scope is autonomous', () => {
    expect(shouldPost('investigation.completed', 'autonomous')).toBe(false);
    expect(shouldPost('investigation.autonomous_completed', 'autonomous')).toBe(true);
    expect(shouldPost('investigation.autonomous_opened', 'autonomous')).toBe(true);
  });

  it('never sends other notice types or when off', () => {
    expect(shouldPost('org.invited', 'all')).toBe(false);
    expect(shouldPost('investigation.completed', 'off')).toBe(false);
  });
});

describe('slackPayload', () => {
  it('builds a fallback text, the message and a link to the investigation', () => {
    const payload = slackPayload(
      {
        type: 'investigation.completed',
        title: 'Investigation completed',
        body: 'Revenue fell 38.8% on Thu, Oct 8 <web>',
        link: '/investigations/abc',
      },
      'http://localhost:3000/',
    );
    expect(payload.text).toBe('HELIX: Investigation completed');
    const blocks = payload.blocks as { text?: { text: string }; elements?: { text: string }[] }[];
    expect(blocks[0]?.text?.text).toContain(':white_check_mark: *Investigation completed*');
    expect(blocks[0]?.text?.text).toContain('&lt;web&gt;');
    expect(blocks[1]?.elements?.[0]?.text).toBe(
      '<http://localhost:3000/investigations/abc|Open in HELIX>',
    );
  });

  it('marks failures with a warning and leaves the link out when there is none', () => {
    const payload = slackPayload(
      { type: 'investigation.failed', title: 'Investigation failed', body: 'x' },
      'http://localhost:3000',
    );
    const blocks = payload.blocks as { text?: { text: string } }[];
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.text?.text.startsWith(':warning:')).toBe(true);
  });

  it('escapes Slack control characters', () => {
    expect(escapeSlack('a & <b>')).toBe('a &amp; &lt;b&gt;');
  });
});

describe('SlackService', () => {
  let server: Server;
  let url: string;
  let received: { body: string; type?: string }[];
  let status: number;

  beforeAll(async () => {
    server = createServer((req: IncomingMessage, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        received.push({ body, type: req.headers['content-type'] });
        res.statusCode = status;
        res.end('ok');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/hook`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    received = [];
    status = 200;
  });

  it('is off without a webhook URL', async () => {
    const slack = new SlackService(config({ SLACK_NOTIFY: 'all' }));
    expect(slack.enabled).toBe(false);
    await expect(
      slack.post({ type: 'investigation.completed', title: 't', body: 'b' }),
    ).resolves.toBe(false);
  });

  it('posts the payload as JSON to the webhook', async () => {
    const slack = new SlackService(
      config({ SLACK_WEBHOOK_URL: url, SLACK_NOTIFY: 'all', WEB_APP_URL: 'http://localhost:3000' }),
    );
    const ok = await slack.post({
      type: 'investigation.autonomous_completed',
      title: 'Autonomous investigation completed',
      body: 'Revenue fell',
      link: '/investigations/1',
    });
    expect(ok).toBe(true);
    expect(received).toHaveLength(1);
    expect(received[0]?.type).toBe('application/json');
    expect(JSON.parse(received[0]?.body ?? "{}").text).toBe('HELIX: Autonomous investigation completed');
  });

  it('skips notices outside the scope', async () => {
    const slack = new SlackService(config({ SLACK_WEBHOOK_URL: url, SLACK_NOTIFY: 'autonomous' }));
    await expect(
      slack.post({ type: 'investigation.completed', title: 't', body: 'b' }),
    ).resolves.toBe(false);
    expect(received).toHaveLength(0);
  });

  it('never throws when the webhook rejects or is unreachable', async () => {
    status = 404;
    const slack = new SlackService(config({ SLACK_WEBHOOK_URL: url, SLACK_NOTIFY: 'all' }));
    await expect(
      slack.post({ type: 'investigation.completed', title: 't', body: 'b' }),
    ).resolves.toBe(false);
    const dead = new SlackService(
      config({ SLACK_WEBHOOK_URL: 'http://127.0.0.1:1/hook', SLACK_NOTIFY: 'all' }),
    );
    await expect(
      dead.post({ type: 'investigation.completed', title: 't', body: 'b' }),
    ).resolves.toBe(false);
  });
});

describe('SlackService status and test alert', () => {
  const makeConfig = (values: Record<string, string | undefined>) =>
    ({ get: (key: string) => values[key] }) as unknown as ConstructorParameters<typeof SlackService>[0];
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('reports off and never exposes the webhook URL', () => {
    const status = new SlackService(makeConfig({ SLACK_NOTIFY: 'all' })).status();
    expect(status).toEqual({ configured: false, enabled: false, scope: 'all', lastDelivery: null });
  });

  it('records the last delivery of a test alert without leaking the URL', async () => {
    const url = 'https://hooks.slack.example/services/SECRET';
    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 }) as unknown as typeof fetch;
    const slack = new SlackService(makeConfig({ SLACK_WEBHOOK_URL: url, SLACK_NOTIFY: 'autonomous' }));
    await expect(slack.sendTest()).resolves.toBe(true);
    const status = slack.status();
    expect(status).toMatchObject({ configured: true, enabled: true, scope: 'autonomous' });
    expect(status.lastDelivery).toMatchObject({ ok: true, status: 200 });
    expect(JSON.stringify(status)).not.toContain('SECRET');
  });

  it('does not send a test alert when no webhook is set', async () => {
    global.fetch = jest.fn() as unknown as typeof fetch;
    await expect(new SlackService(makeConfig({})).sendTest()).resolves.toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});

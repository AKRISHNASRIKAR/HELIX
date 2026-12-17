import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Notification } from '@helix/database';
import { z } from 'zod';
import { Audit } from '../audit/audit.decorator';
import { ApiQueries, CurrentUser, ZodQuery } from '../common/decorators';
import type { AuthUser } from '../common/types';
import { UuidPipe } from '../common/uuid-param.pipe';
import { NotificationsService } from './notifications.service';
import { SlackService, type SlackStatus } from './slack.service';

const ListQuerySchema = z.object({
  unread: z
    .enum(['true', 'false', '1', '0'])
    .optional()
    .transform((v) => v === 'true' || v === '1'),
});

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly slack: SlackService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Current user's notifications, newest first (max 100)" })
  @ApiQueries({ name: 'unread', description: 'true to return only unread' })
  list(
    @CurrentUser() user: AuthUser,
    @ZodQuery(ListQuerySchema) q: z.infer<typeof ListQuerySchema>,
  ): Promise<Notification[]> {
    return this.notifications.list(user.id, q.unread);
  }

  @Get('unread-count')
  @ApiOperation({ summary: "Number of the current user's unread notifications (all orgs)" })
  async unreadCount(@CurrentUser() user: AuthUser): Promise<{ count: number }> {
    return { count: await this.notifications.unreadCount(user.id) };
  }

  @Get('slack')
  @ApiOperation({ summary: 'Whether Slack alerts are on, which runs they cover and how the last delivery went' })
  slackStatus(): SlackStatus {
    return this.slack.status();
  }

  @Post('slack/test')
  @HttpCode(200)
  @ApiOperation({ summary: 'Post a test message to the Slack channel' })
  @Audit({ action: 'notification.slack_test', resourceType: 'notification', resourceId: () => null })
  async slackTest(): Promise<{ delivered: boolean; status: SlackStatus }> {
    const delivered = await this.slack.sendTest();
    return { delivered, status: this.slack.status() };
  }

  @Post('read-all')
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark every notification as read' })
  @Audit({ action: 'notification.read_all', resourceType: 'notification', resourceId: () => null })
  async readAll(@CurrentUser() user: AuthUser): Promise<void> {
    await this.notifications.markAllRead(user.id);
  }

  @Post(':id/read')
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark one notification as read' })
  @Audit({ action: 'notification.read', resourceType: 'notification' })
  async read(@CurrentUser() user: AuthUser, @Param('id', UuidPipe) id: string): Promise<void> {
    await this.notifications.markRead(user.id, id);
  }
}

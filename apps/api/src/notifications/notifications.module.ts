import { Global, Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { SlackService } from './slack.service';

@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, SlackService],
  exports: [NotificationsService, SlackService],
})
export class NotificationsModule {}

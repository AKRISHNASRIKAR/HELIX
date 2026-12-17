'use client';

import { useActionState } from 'react';
import { sendSlackTestAction } from '../../../lib/actions/integrations';
import { INITIAL_FORM_STATE } from '../../../lib/actions/form-state';
import { FormMessage, SubmitButton } from '../../../components/form-controls';

/** Posts a test message to the Slack channel and shows whether Slack took it. */
export function SlackTestButton() {
  const [state, send] = useActionState(sendSlackTestAction, INITIAL_FORM_STATE);
  return (
    <form action={send} className="space-y-2">
      <SubmitButton variant="secondary" size="sm" pendingLabel="Sending..." className="w-full justify-center">
        Send test alert
      </SubmitButton>
      <div className="empty:hidden">
        <FormMessage state={state} />
      </div>
    </form>
  );
}

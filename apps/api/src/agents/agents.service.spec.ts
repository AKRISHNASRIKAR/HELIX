import { AgentTaskStatus } from '@helix/database';
import { DECLINED_PREFIX, taskSucceeded } from './agents.service';

describe('taskSucceeded', () => {
  it('counts succeeded tasks', () => {
    expect(taskSucceeded({ status: AgentTaskStatus.SUCCEEDED })).toBe(true);
  });

  it('counts a correct decline of an out-of-scope question as a success', () => {
    const error = `${DECLINED_PREFIX}: the question is about headcount or staff, which these sources do not measure.`;
    expect(taskSucceeded({ status: AgentTaskStatus.FAILED, error })).toBe(true);
  });

  it('counts real failures and timeouts as failures', () => {
    expect(taskSucceeded({ status: AgentTaskStatus.FAILED, error: 'analytics engine unreachable' })).toBe(false);
    expect(taskSucceeded({ status: AgentTaskStatus.FAILED, error: null })).toBe(false);
    expect(taskSucceeded({ status: AgentTaskStatus.TIMED_OUT })).toBe(false);
  });
});

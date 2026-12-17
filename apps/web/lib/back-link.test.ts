import { describe, expect, it } from 'vitest';
import { resolveBack } from '../components/back-link';

const fallback = { href: '/investigations', label: 'Investigations' };

describe('resolveBack', () => {
  it('names the page you came from when it is a known page', () => {
    expect(resolveBack('/notifications', '/investigations/abc', fallback)).toEqual({
      href: '/notifications',
      label: 'Notifications',
      fromHistory: true,
    });
    expect(resolveBack('/', '/investigations/abc', fallback).label).toBe('Overview');
  });

  it('keeps the query string so filters come back', () => {
    expect(resolveBack('/investigations?status=FAILED', '/investigations/abc', fallback).href).toBe(
      '/investigations?status=FAILED',
    );
  });

  it('falls back for unknown or missing previous pages', () => {
    expect(resolveBack(null, '/investigations/abc', fallback)).toEqual({ ...fallback, fromHistory: false });
    expect(resolveBack('/investigations/other', '/investigations/abc', fallback).label).toBe('Investigations');
    expect(resolveBack('/notifications', '/notifications', fallback).fromHistory).toBe(false);
  });
});

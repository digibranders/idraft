import { describe, expect, it } from 'vitest';

import { liveIntegration, productSyncView, syncRefusal } from './sync-model';
import { ApiProblem } from '@/lib/api/problem';
import { integrationFactory } from '@/mocks/factories/integrations';

const NOW = new Date('2026-12-01T12:00:00Z');
const refresh = integrationFactory().refresh;
if (refresh === null) throw new Error('The factory makes a synced kind');

describe('liveIntegration', () => {
  it('is the property of the kind that is not switched off', () => {
    const off = integrationFactory({ integration_id: 'a', status: 'disabled' });
    const live = integrationFactory({ integration_id: 'b' });
    expect(liveIntegration([off, live], 'gsc')).toBe(live);
    expect(liveIntegration([off, live], 'ga4')).toBeNull();
  });
});

describe('productSyncView', () => {
  it('carries the newest fresh day', () => {
    const view = productSyncView(
      integrationFactory({ refresh: { ...refresh, data_through: '2026-11-28', fresh_through: '2026-11-30' } }),
      NOW,
    );
    expect(view).toMatchObject({ dataThrough: '2026-11-28', freshThrough: '2026-11-30' });
  });

  it('is null without a property', () => {
    expect(productSyncView(null, NOW)).toBeNull();
  });

  it('can sync when idle, with the last success as its time', () => {
    const view = productSyncView(integrationFactory({ last_success_at: '2026-12-01T10:00:00Z' }), NOW);
    expect(view).toMatchObject({ state: 'idle', blocked: null, lastSuccessAt: '2026-12-01T10:00:00Z' });
  });

  it('waits while a request is pending', () => {
    const view = productSyncView(integrationFactory({ refresh: { ...refresh, state: 'pending' } }), NOW);
    expect(view?.blocked).toBe('pending');
  });

  it('waits until the cool-down ends, and not after', () => {
    const cooling = integrationFactory({ refresh: { ...refresh, cooldown_until: '2026-12-01T12:03:00Z' } });
    const over = integrationFactory({ refresh: { ...refresh, cooldown_until: '2026-12-01T11:59:00Z' } });
    expect(productSyncView(cooling, NOW)?.blocked).toBe('cooldown');
    expect(productSyncView(over, NOW)?.blocked).toBeNull();
  });

  it('waits while the first import is still running', () => {
    const view = productSyncView(integrationFactory({ refresh: { ...refresh, state: 'importing' } }), NOW);
    expect(view?.blocked).toBe('importing');
  });

  it('needs attention when Google wants a new sign-in', () => {
    const view = productSyncView(integrationFactory({ connection_status: 'reauth_required' }), NOW);
    expect(view?.blocked).toBe('needs_attention');
  });

  it('needs attention when the property itself is not active, whatever the connection says', () => {
    const view = productSyncView(integrationFactory({ status: 'error', connection_status: 'active' }), NOW);
    expect(view?.blocked).toBe('needs_attention');
  });

  it('keeps a stalled property that is still inside its cool-down blocked', () => {
    const stalled = integrationFactory({
      refresh: { ...refresh, state: 'stalled', cooldown_until: '2026-12-01T12:03:00Z' },
    });
    expect(productSyncView(stalled, NOW)).toMatchObject({ state: 'stalled', blocked: 'cooldown' });
  });

  it('lets a stalled or failed property be asked again', () => {
    for (const state of ['stalled', 'failed'] as const) {
      expect(productSyncView(integrationFactory({ refresh: { ...refresh, state } }), NOW)?.blocked).toBeNull();
    }
  });
});

const refused = (status: number, code: string, body: Record<string, unknown> = {}): ApiProblem =>
  new ApiProblem({
    status,
    code,
    title: code,
    detail: null,
    requestId: null,
    errors: [],
    retryAfterSeconds: null,
    body,
  });

describe('syncRefusal', () => {
  it('reads the reason of a refusal, and falls back to unknown', () => {
    expect(syncRefusal(refused(409, 'sync_pending'))).toBe('pending');
    expect(syncRefusal(refused(429, 'sync_cooldown'))).toBe('cooldown');
    expect(syncRefusal(refused(409, 'sync_unavailable', { reason: 'reauth_required' }))).toBe('reauth_required');
    expect(syncRefusal(refused(409, 'sync_unavailable', { reason: 'something_new' }))).toBe('unknown');
    expect(syncRefusal(refused(403, 'forbidden'))).toBe('unknown');
    expect(syncRefusal(new Error('offline'))).toBe('unknown');
  });
});

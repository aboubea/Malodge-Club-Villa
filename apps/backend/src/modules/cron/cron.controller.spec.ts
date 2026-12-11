import { afterEach, describe, expect, it, vi } from 'vitest';
import { CronController } from './cron.controller';

/** Scheduled jobs: they only run with CRON_SECRET, sent by Vercel as a bearer token, and record when they ran. */
const setup = () => {
  const saved: Record<string, unknown> = {};
  const prisma = {
    appSetting: {
      findUnique: vi.fn(async () => (saved.value ? { value: saved.value } : null)),
      upsert: vi.fn(async ({ update }: { update: { value: unknown } }) => (saved.value = update.value)),
    },
  };
  const stays = { daily: vi.fn(async () => ({ sent: 2 })) };
  const statements = { prepareMonth: vi.fn(async () => ({ prepared: 3 })) };
  return { saved, stays, statements, cron: new CronController(statements as any, stays as any, prisma as any) };
};

afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe('scheduled jobs', () => {
  it('refuse to run without CRON_SECRET (the incident e-mail of every morning)', async () => {
    const { cron, stays } = setup();
    await expect(cron.daily('Bearer x')).rejects.toThrow(/CRON_SECRET non configurée/);
    expect(stays.daily).not.toHaveBeenCalled();
  });

  it('refuse a wrong token, run with the right one and record when they ran', async () => {
    process.env.CRON_SECRET = 'un-secret-de-test-assez-long';
    const { cron, stays, statements, saved } = setup();
    await expect(cron.daily('Bearer autre-chose')).rejects.toThrow();
    expect(stays.daily).not.toHaveBeenCalled();

    await expect(cron.daily('Bearer un-secret-de-test-assez-long')).resolves.toEqual({ guests: { sent: 2 } });
    await expect(cron.monthly('Bearer un-secret-de-test-assez-long')).resolves.toEqual({ statements: { prepared: 3 } });
    expect(statements.prepareMonth).toHaveBeenCalled();
    expect(saved.value).toEqual({ daily: expect.any(String), monthly: expect.any(String) });
  });
});

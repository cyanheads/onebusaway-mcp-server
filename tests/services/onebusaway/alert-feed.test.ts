/**
 * @fileoverview Independent wire fixtures encoded with protoc and gtfs-realtime.proto.
 * @module tests/services/onebusaway/alert-feed.test
 */
import { expect, it } from 'vitest';
import { decodeAlertFeed } from '@/services/onebusaway/decode-alert-feed.js';

it('evaluates half-open periods at feed time without treating communication as impact', () => {
  const bytes = Buffer.from(
    'CgcKAzIuMBhkEgkKAUEqBAoCEGQSDQoBQioICgIIMhICCAASEQoBQyoMCgIIChICCAoaAghlEg8KAUQqChoCEFoaBAhkEHgSBQoBRSoAEgkKAUYqBAoCCGU=',
    'base64',
  );
  expect(decodeAlertFeed(bytes, '1')).toMatchObject({
    currentTime: 100000,
    timezone: 'UTC',
    alerts: [
      { id: 'A', active: false, activeWindows: [{ to: 100000 }] },
      { id: 'B', active: null, communicationWindows: [{ from: 0 }] },
      {
        id: 'C',
        active: false,
        impactWindows: [{ from: 101000 }],
        activeWindows: [{ from: 10000 }],
      },
      { id: 'D', active: true, impactWindows: [{ to: 90000 }, { from: 100000, to: 120000 }] },
      { id: 'E', active: true, activeWindows: [], summary: null, url: null },
      { id: 'F', active: false, activeWindows: [{ from: 101000 }] },
    ],
  });
});

it('distinguishes missing time, unrestricted alerts and the Unix epoch', () => {
  expect(decodeAlertFeed(Buffer.from('CgUKAzIuMBIHCgFBKgIKAA==', 'base64'), '1')).toMatchObject({
    currentTime: null,
    alerts: [{ active: true, activeWindows: [{}] }],
  });
  expect(
    decodeAlertFeed(Buffer.from('CgUKAzIuMBIJCgFBKgQaAhBkEgUKAUIqAA==', 'base64'), '1'),
  ).toMatchObject({
    currentTime: null,
    alerts: [{ active: null }, { active: true }],
  });
  expect(decodeAlertFeed(Buffer.from('CgcKAzIuMBgAEgkKAUEqBAoCCAA=', 'base64'), '1')).toMatchObject(
    {
      currentTime: 0,
      alerts: [{ active: true, activeWindows: [{ from: 0 }] }],
    },
  );
});

it.each(['', 'CgUKAzIuMBIFCgF4IgA=', 'ChAKAzIuMBj///////////8B'])(
  'rejects missing headers, non-alert exports and unsafe times (%s)',
  (data) => {
    expect(() => decodeAlertFeed(Buffer.from(data, 'base64'), '1')).toThrow(
      expect.objectContaining({
        data: expect.objectContaining({ reason: 'alert_feed_malformed' }),
      }),
    );
  },
);

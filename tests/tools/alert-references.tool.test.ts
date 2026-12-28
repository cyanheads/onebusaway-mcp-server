/**
 * @fileoverview References shared by arrival summaries, stop context and individual alerts.
 * @module tests/tools/alert-references.tool.test
 */
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { expect, it } from 'vitest';
import { getAlert } from '@/mcp-server/tools/definitions/get-alert.tool.js';
import { getArrivals } from '@/mcp-server/tools/definitions/get-arrivals.tool.js';
import { getStopContext } from '@/mcp-server/tools/definitions/get-stop-context.tool.js';
import { arrivalsFixture } from '../fixtures/load-fixture.helper.js';
import { replayOneBusAway } from '../fixtures/onebusaway-replay.js';
import { contentText } from './format-parity.helper.js';

let body: unknown;
const requests = replayOneBusAway(() => body);
const window = { stopId: '1_570', minutesBefore: 5, minutesAfter: 35 };

it.each([[], ['1_94915']].map((ids) => ({ ids })))(
  'keeps only stop references $ids with no arrivals',
  async ({ ids }) => {
    const fixture = arrivalsFixture();
    fixture.data.entry.situationIds = ids;
    fixture.data.entry.arrivalsAndDepartures = [];
    body = fixture;
    const input = { ...window, minutesBefore: 0, minutesAfter: 0 };
    const arrivals = await runToolContract(getArrivals, input);
    const context = await runToolContract(getStopContext, input);
    expect(requests).toHaveLength(2);
    const alerts = ids.map((id) => ({ id }));
    expect(arrivals.structuredContent).toMatchObject({ situations: alerts, arrivals: [] });
    expect(context.structuredContent).toMatchObject({ alerts, arrivals: [] });
    for (const result of [arrivals, context]) {
      expect(contentText(result.content)).not.toContain('1_94118');
      for (const id of ids) expect(contentText(result.content)).toContain(id);
      for (const fragment of ['only to arrivals', 'onebusaway_list_alerts', 'where supported']) {
        expect(result.structuredContent).toMatchObject({
          notice: expect.stringContaining(fragment),
        });
        expect(contentText(result.content)).toContain(fragment);
      }
    }
  },
);

it('keeps summaries light and needs no recovery for fully resolved alerts', async () => {
  body = arrivalsFixture();
  const result = await runToolContract(getArrivals, window);
  expect(result.structuredContent).toMatchObject({
    situations: [{ id: '1_94118' }, { id: '1_94915' }, { id: '1_94111' }],
  });
  expect(result.structuredContent).not.toHaveProperty('situations.0.affects');
  expect(result.structuredContent).not.toHaveProperty('notice');
  expect(contentText(result.content)).toContain('1_94915');
  expect(requests).toHaveLength(1);
});

it('reports missing references once in stop-first order without changing arrival IDs', async () => {
  const fixture = arrivalsFixture();
  fixture.data.entry.situationIds = ['1_missing', '1_94118'];
  fixture.data.entry.arrivalsAndDepartures[0]!.situationIds = ['1_other', '1_missing'];
  body = fixture;
  const result = await runToolContract(getArrivals, window);
  expect(result.structuredContent).toMatchObject({
    situations: [{ id: '1_94118' }],
    notice: expect.stringMatching(/1_missing, 1_other .*onebusaway_get_alert/),
  });
  expect(result.structuredContent).toHaveProperty('arrivals.0.situationIds', [
    '1_other',
    '1_missing',
  ]);
  expect(result.structuredContent).not.toHaveProperty('unresolvedSituationIds');
  expect(contentText(result.content)).toMatch(/1_missing, 1_other .*onebusaway_get_alert/);
  expect(requests).toHaveLength(1);
});

it('keeps a stop-only alert lookup beside the empty window and applied cap', async () => {
  const fixture = arrivalsFixture();
  fixture.data.entry.situationIds = ['1_missing'];
  fixture.data.entry.arrivalsAndDepartures = [];
  body = fixture;
  const result = await runToolContract(getArrivals, { ...window, minutesAfter: 241 });
  for (const fragment of [
    '241 to 240',
    '1_missing was referenced',
    'onebusaway_get_alert',
    'No arrivals',
  ]) {
    expect(result.structuredContent).toMatchObject({ notice: expect.stringContaining(fragment) });
    expect(contentText(result.content)).toContain(fragment);
  }
  expect(requests).toHaveLength(1);
});

it('retains opposite direction scopes and omits blank directions in both detail tools', async () => {
  const fixture = arrivalsFixture();
  const entry = {
    id: '1_94915',
    allAffects: ['1', 0, ' ', undefined].map((directionId) => ({
      agencyId: '1',
      routeId: '1_r',
      directionId,
    })),
  };
  fixture.data.entry.situationIds = [entry.id];
  fixture.data.references.situations = [entry];
  const affects = [
    { agencyId: '1', routeId: '1_r', directionId: '1' },
    { agencyId: '1', routeId: '1_r', directionId: '0' },
    { agencyId: '1', routeId: '1_r' },
    { agencyId: '1', routeId: '1_r' },
  ];
  body = fixture;
  const context = await runToolContract(getStopContext, window);
  body = { data: { entry } };
  const alert = await runToolContract(getAlert, { situationId: '1_94915' });
  expect(context.structuredContent).toHaveProperty('alerts.0.affects', affects);
  expect(alert.structuredContent).toHaveProperty('affects', affects);
  for (const response of [context, alert]) {
    expect(contentText(response.content)).toContain('route:1_r direction:1');
    expect(contentText(response.content)).toContain('route:1_r direction:0');
  }
});

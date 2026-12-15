/**
 * @fileoverview Read provider values back through a Markdown parser at the tool boundary.
 * @module tests/tools/markdown.tool.test
 */

import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { expect, it } from 'vitest';
import { getAlert } from '@/mcp-server/tools/definitions/get-alert.tool.js';
import { getArrivals } from '@/mcp-server/tools/definitions/get-arrivals.tool.js';
import { getStop } from '@/mcp-server/tools/definitions/get-stop.tool.js';
import { searchStops } from '@/mcp-server/tools/definitions/search-stops.tool.js';
import { renderSelection } from '@/mcp-server/tools/schedule-selection.js';
import { arrivalsFixture } from '../fixtures/load-fixture.helper.js';
import { replayOneBusAway } from '../fixtures/onebusaway-replay.js';
import { contentText, parseContent } from './format-parity.helper.js';

let body: unknown;
replayOneBusAway(() => body);

it('keeps ordinary literal names and IDs readable without escapes', async () => {
  const name = '1st Ave S & S Stacy St (NB)';
  body = { data: { entry: { id: '1_75403', name, lat: 47, lon: -122, routeIds: [] } } };
  const result = await runToolContract(getStop, { stopId: '1_75403' });
  expect(contentText(result.content)).toContain(`## ${name}\n**ID:** 1_75403`);
  expect(parseContent(result.content).text).toContain(name);
});

it('keeps affected stops on separate lines in the recorded alert', async () => {
  body = arrivalsFixture();
  const result = await runToolContract(getArrivals, { stopId: '1_570' });
  expect(parseContent(result.content).html).toContain('Affected stops:<br />\nStop #15206');
});

it('reads multiline titles, literal markup, lists and web links without changing the payload', async () => {
  const summary = 'Bay *A*\n# Closure';
  const description = 'Bay <B> & passengers *only*\r\n\nUse [platform](east)';
  const url = 'https://example.org/a_(b)?x=1&y=2';
  body = {
    data: {
      entry: {
        id: '1_94915',
        summary: { value: summary },
        description: { value: description },
        url: { value: url },
        allAffects: [{ routeId: 'A *42*\n- B' }],
      },
    },
  };
  const result = await runToolContract(getAlert, { situationId: '1_94915' });
  expect(result.structuredContent).toMatchObject({ summary, description, url });
  const { text, html } = parseContent(result.content);
  expect(text).toContain(summary);
  expect(text).toContain('A *42*\n- B');
  expect(text).toContain('Bay <B> & passengers *only*\n\nUse [platform](east)');
  expect(html).toContain('Bay &lt;B&gt; &amp; passengers *only*<br />\n<br />');
  expect(html).toContain('href="https://example.org/a_(b)?x=1&amp;y=2"');
  expect(html).not.toContain('href="east"');
});

it.each(['/relative', 'data:text/plain,hello'])('keeps %s as literal text', async (url) => {
  body = { data: { entry: { id: '1_alert', url: { value: url } } } };
  const { text, html } = parseContent(
    (await runToolContract(getAlert, { situationId: '1_alert' })).content,
  );
  expect(text).toContain(url);
  expect(html).not.toContain('<a ');
});

it('renders search guidance as literal text while keeping the raw notice', async () => {
  body = { data: { list: [] } };
  const query = 'Bay *A* [stop](east)';
  const result = await runToolContract(searchStops, { query });
  expect(result.structuredContent).toMatchObject({ query, notice: expect.stringContaining(query) });
  const { text, html } = parseContent(result.content);
  expect(text).toContain(`No stops returned for "${query}"`);
  expect(html).not.toContain('href="east"');
});

it('reads back exact schedule selectors alongside counts', () => {
  const line = renderSelection({ tripId: '1_*trip*', total: 10, returned: 0 });
  expect(parseContent([{ type: 'text', text: line }]).text).toContain(
    'tripId: 1_*trip* | total: 10 | returned: 0',
  );
});

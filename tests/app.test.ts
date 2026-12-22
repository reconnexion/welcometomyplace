import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { arrayOf } from '@activitypods/agent';
import { AGENT_URL, CLIENT_ID, waitFor, fetchAs } from './initialize.ts';
import { setUp } from './utils.ts';

// Nothing here depends on where the Pods are
describe('Agent', () => {
  let tearDown: (() => Promise<void>) | undefined;

  before(async () => {
    ({ tearDown } = await setUp('single-server', { alice: { name: 'Alice' }, bob: { name: 'Bob' } }));
  });

  after(async () => {
    await tearDown?.();
  });

  test('The client ID document describes the access needs', async () => {
    const { status, json: app } = await fetchAs(undefined, CLIENT_ID);
    assert.equal(status, 200);
    assert.ok(arrayOf(app.type ?? app['@type']).includes('interop:Application'));
    assert.ok(app['interop:hasAccessNeedGroup']);
  });

  test('The event formats are served at the URIs of the previous app server', async () => {
    const { status, json } = await fetchAs(undefined, new URL('api/apods/event-format', AGENT_URL).href);
    assert.equal(status, 200);
    const formats = arrayOf(json['ldp:contains']);
    assert.ok(formats.length > 0);
    assert.ok(formats.every((format: any) => arrayOf(format.type).includes('apods:EventFormat')));

    const { status: formatStatus, json: format } = await fetchAs(undefined, formats[0].id);
    assert.equal(formatStatus, 200);
    assert.equal(format.id, formats[0].id);
  });

  test('Nodeinfo counts the Pods which installed the app', async () => {
    const { json: links } = await fetchAs(undefined, new URL('.well-known/nodeinfo', AGENT_URL).href);
    // The registrations reach the agent asynchronously
    await waitFor(async () => {
      const { json: nodeinfo } = await fetchAs(undefined, links.links[0].href);
      assert.equal(nodeinfo.usage.users.total, 2);
    });
  });
});

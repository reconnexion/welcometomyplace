import assert from 'node:assert/strict';
import { arrayOf } from '@activitypods/agent';
import { JSON_CONTEXT, SHAPE_REPOSITORY_URL } from '../agent/src/config.ts';
import {
  waitFor,
  clearAllData,
  connectPodProvider,
  startTestAgent,
  createActor,
  installApp,
  waitForListeners,
  fetchAs,
  type TestAgent
} from './initialize.ts';

export { JSON_CONTEXT };

export const STATUS = {
  open: 'apods:Open',
  closed: 'apods:Closed',
  coming: 'apods:Coming',
  finished: 'apods:Finished'
};

const log = (...args: any[]) => process.env.DEBUG_TESTS && console.log(new Date().toISOString(), ...args);

/** Modes to run, e.g. `MODES=multi-server` to debug a single one */
export const MODES = process.env.MODES ? process.env.MODES.split(',') : ['single-server', 'multi-server'];

/**
 * Start the agent and create the given users, each on the Pod provider of their index (0 or 1).
 * In single-server mode, everybody is on the first one.
 */
export const setUp = async (mode: string, users: Record<string, { name: string; server?: number }>) => {
  log('Clearing data...');
  await clearAllData();

  const podProviders = [await connectPodProvider(0)];
  if (mode === 'multi-server') podProviders.push(await connectPodProvider(1));

  log('Starting the agent...');
  const agent = await startTestAgent();

  const actors: Record<string, any> = {};
  for (const [username, { name, server = 0 }] of Object.entries(users)) {
    const podProvider = podProviders[mode === 'multi-server' ? server : 0];
    log(`Creating ${username}...`);
    actors[username] = await createActor(podProvider, { username, name });
    log(`Installing the app for ${username}...`);
    await installApp(podProvider, actors[username]);
  }
  await waitForListeners(agent, Object.values(actors));

  const tearDown = async () => {
    await agent.stop();
    for (const podProvider of podProviders) await podProvider.stop();
  };

  return { agent, podProviders, actors, tearDown };
};

/** The registration reaches the agent asynchronously after the installation */
const getContainerUri = (agent: TestAgent, actor: any, shapeTree: string) =>
  waitFor(async () => {
    const containerUri: string | null = await agent.call('pod-containers.getByShapeTree', {
      shapeTreeUri: new URL(`shapetrees/${shapeTree}`, SHAPE_REPOSITORY_URL).href,
      podWebId: actor.id
    });
    assert.ok(containerUri, `No ${shapeTree} container for ${actor.id}`);
    return containerUri;
  });

export const createLocation = async (agent: TestAgent, actor: any, name: string) => {
  const containerUri = await getContainerUri(agent, actor, 'vcard/Location');
  const { status, headers } = await fetchAs(actor, containerUri, {
    method: 'POST',
    body: { '@context': JSON_CONTEXT, type: 'vcard:Location', 'vcard:given-name': name }
  });
  assert.equal(status, 201);
  return headers.get('Location')!;
};

/** Create an event like the frontend does, with a POST on the Pod's events container */
export const createEvent = async (agent: TestAgent, actor: any, event: Record<string, any>) => {
  const containerUri = await getContainerUri(agent, actor, 'as/Event');
  const { status, headers } = await fetchAs(actor, containerUri, {
    method: 'POST',
    body: { '@context': JSON_CONTEXT, type: 'Event', ...event }
  });
  assert.equal(status, 201);
  return headers.get('Location')!;
};

/** Like the frontend's data provider: read the event, then PUT it back with the changes */
export const updateEvent = async (actor: any, eventUri: string, changes: Record<string, any>) => {
  const { json: current } = await fetchAs(actor, eventUri);
  const { '@context': currentContext, ...rest } = current;
  const { status } = await fetchAs(actor, eventUri, {
    method: 'PUT',
    body: { '@context': [...JSON_CONTEXT, ...arrayOf(currentContext)], ...rest, ...changes }
  });
  assert.equal(status, 204);
};

export const getEvent = async (actor: any, eventUri: string) => (await fetchAs(actor, eventUri)).json;

export const waitForStatus = (actor: any, eventUri: string, statuses: string[], options?: { timeout?: number }) =>
  waitFor(async () => {
    const event = await getEvent(actor, eventUri);
    const current = arrayOf(event?.['apods:hasStatus']);
    assert.ok(
      statuses.every(status => current.includes(status)),
      `Expected ${statuses} but got ${current}`
    );
  }, options);

export const postActivity = (actor: any, activity: Record<string, any>) =>
  actor.call('activitypub.outbox.post', { collectionUri: actor.outbox, actor: actor.id, ...activity });

export const inSeconds = (seconds: number) => new Date(Date.now() + seconds * 1000).toISOString();

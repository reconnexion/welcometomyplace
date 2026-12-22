import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Redis } from 'ioredis';
import { ServiceBroker, type Context } from 'moleculer';
import { startAgent, arrayOf } from '@activitypods/agent';

const ROOT_DIR = path.resolve(import.meta.dirname, '..');

const TRIPLESTORE_AUTH = `Basic ${Buffer.from('admin:admin').toString('base64')}`;
// See docker-compose.yml
export const POD_PROVIDERS = [
  { baseUrl: 'http://localhost:3200/', triplestoreUrl: 'http://localhost:3241/', redisPort: 6392 },
  { baseUrl: 'http://localhost:3300/', triplestoreUrl: 'http://localhost:3242/', redisPort: 6393 }
];
const REDIS_DBS = { queue: 1, transporter: 2, oidc: 3 };

export const AGENT_PORT = 3201;
export const AGENT_URL = `http://localhost:${AGENT_PORT}/`;
export const CLIENT_ID = new URL('app.json', AGENT_URL).href;
const MAILCATCHER_URL = 'http://localhost:1081/messages';

const log = process.env.DEBUG_TESTS ? 'info' : 'warn';

/** Retry `fn` until it doesn't throw anymore (typically an assertion on asynchronous effects) */
export const waitFor = async <T>(fn: () => Promise<T>, { timeout = 30000, interval = 500 } = {}): Promise<T> => {
  const start = Date.now();
  for (;;) {
    try {
      return await fn();
    } catch (e) {
      if (Date.now() - start > timeout) throw e;
      await delay(interval);
    }
  }
};

const listDatasets = async (triplestoreUrl: string): Promise<string[]> => {
  const response = await fetch(`${triplestoreUrl}$/datasets`, { headers: { Authorization: TRIPLESTORE_AUTH } });
  if (!response.ok) return [];
  const json = await response.json();
  return json.datasets.map((dataset: any) => dataset['ds.name'].substring(1));
};

const sparqlUpdate = (triplestoreUrl: string, dataset: string, query: string) =>
  fetch(`${triplestoreUrl}${dataset}/update`, {
    method: 'POST',
    body: query,
    headers: { 'Content-Type': 'application/sparql-update', Authorization: TRIPLESTORE_AUTH }
  });

const flushRedisDb = async (port: number, db: number) => {
  const client = new Redis({ port, db });
  await client.flushdb();
  client.disconnect();
};

export const clearAllData = async () => {
  for (const { triplestoreUrl, redisPort } of POD_PROVIDERS) {
    for (const dataset of await listDatasets(triplestoreUrl)) {
      // The settings dataset of a Pod provider also holds its special endpoints, created at startup
      await sparqlUpdate(
        triplestoreUrl,
        dataset,
        dataset === 'settings'
          ? 'DELETE { ?s ?p ?o } WHERE { ?s ?p ?o . FILTER(STRSTARTS(STR(?s), "urn:")) }'
          : 'CLEAR ALL'
      );
    }
    // Not the queue: Bull workers stop for good if a job in progress disappears
    await flushRedisDb(redisPort, REDIS_DBS.oidc);
  }
  await fetch(MAILCATCHER_URL, { method: 'DELETE' });
};

export const connectPodProvider = async (index: number) => {
  const broker = new ServiceBroker({
    nodeID: `wtmp-tests-${index}`,
    logger: false,
    transporter: `redis://localhost:${POD_PROVIDERS[index].redisPort}/${REDIS_DBS.transporter}`
  });
  await broker.start();
  await broker.waitForServices(['ldp', 'solid-notifications.provider.webhook']);
  // The webhook channels have been deleted with the data, but they are still in memory
  await broker.call('solid-notifications.provider.webhook.resetCache');
  return broker;
};

const processedActivities = new Set<string>();

/** Remembers the activities the agent has finished handling, whatever the outcome */
const ProcessedActivitiesMiddleware = {
  localAction: (next: any) => async (ctx: Context<any>) => {
    const { dereferencedActivity, webId } = ctx.params ?? {};
    if (!dereferencedActivity) return next(ctx);
    try {
      return await next(ctx);
    } finally {
      processedActivities.add(`${dereferencedActivity.id} ${webId}`);
    }
  }
};

/** Start the agent with the services of the app, as in production, with its data in a temporary directory */
export const startTestAgent = async () => {
  Object.assign(process.env, { VITE_APP_LANG: 'en', RESCHEDULE_TIMERS_ON_START: 'false' });
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'wtmp-agent-'));

  const { broker, server } = await startAgent({
    dataDir,
    manifestPath: path.join(ROOT_DIR, 'frontend', 'app-manifest.json'),
    frontendDir: dataDir,
    servicesDir: path.join(ROOT_DIR, 'agent', 'src', 'services'),
    publicUrl: AGENT_URL,
    port: AGENT_PORT,
    production: true,
    brokerOptions: {
      logger: { type: 'Console', options: { level: log, formatter: 'short' } },
      middlewares: [ProcessedActivitiesMiddleware]
    }
  });
  // The Pod providers must be able to fetch the client ID document
  if (!server.listening) await once(server, 'listening');

  return {
    broker,
    call: (actionName: string, params?: any): Promise<any> => broker.call(actionName, params),
    stop: async () => {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
      await broker.stop();
      await rm(dataDir, { recursive: true, force: true });
    }
  };
};

export type TestAgent = Awaited<ReturnType<typeof startTestAgent>>;

/**
 * Create an account on a Pod provider. The returned actor has a `call` method to call actions as
 * this user on its Pod provider.
 */
export const createActor = async (podProvider: ServiceBroker, { username, name }: { username: string; name: string }) => {
  const { webId, token }: any = await podProvider.call('auth.signup', {
    username,
    email: `${username}@test.com`,
    password: 'Test1test',
    name,
    'schema:knowsLanguage': 'en'
  });

  const actor: any = await podProvider.call(
    'activitypub.actor.awaitCreateComplete',
    { actorUri: webId, additionalKeys: ['url', 'apods:contacts'] },
    { meta: { dataset: username } }
  );

  // The Pod provider keeps the WebIDs it loaded in memory, including the one of a previous run with other keys
  await podProvider.call('jsonld.document-loader.loadWithCache', { url: webId, options: { noCache: true } });

  actor.email = `${username}@test.com`;
  actor.token = token;
  actor.call = (actionName: string, params: any, options: any = {}) =>
    podProvider.call(actionName, params, { ...options, meta: { ...options.meta, webId, dataset: username } });

  return actor;
};

/** Install the app, accepting all its required access needs */
export const installApp = async (podProvider: ServiceBroker, actor: any) => {
  // Without webId, the documents are fetched from the network
  const get = (resourceUri: string): Promise<any> =>
    podProvider.call('ldp.resource.get', { resourceUri, accept: 'application/ld+json' });

  const app = await get(CLIENT_ID);
  let requiredGroup: any;
  for (const groupUri of arrayOf(app['interop:hasAccessNeedGroup'])) {
    const group = await get(groupUri);
    if (group['interop:accessNecessity'] === 'interop:AccessRequired') requiredGroup = group;
  }
  await actor.call('registration-endpoint.register', {
    appUri: CLIENT_ID,
    acceptedAccessNeeds: requiredGroup['interop:hasAccessNeed'],
    acceptedSpecialRights: requiredGroup['apods:hasSpecialRights']
  });
};

/** Until then, what the actors do on their Pod goes unnoticed by the agent */
export const waitForListeners = (agent: TestAgent, actors: any[]) =>
  waitFor(async () => {
    const listeners: any[] = await agent.call('pod-watcher.listListeners');
    for (const actor of actors) {
      for (const box of ['inbox', 'outbox']) {
        assert.ok(
          listeners.some(listener => listener.webId === actor.id && listener.box === box && listener.channelUri),
          `The ${box} of ${actor.id} is not watched`
        );
      }
    }
  });

const parseResponse = async (response: Response) => {
  const text = await response.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    // Not JSON
  }
  return { status: response.status, headers: response.headers, json };
};

/** What the frontend does: an authenticated request to the Pod, with the user's token */
export const fetchAs = async (
  actor: any,
  url: string,
  { method = 'GET', body, headers = {} }: { method?: string; body?: any; headers?: Record<string, string> } = {}
) =>
  parseResponse(
    await fetch(url, {
      method,
      headers: {
        Accept: 'application/ld+json',
        ...(body ? { 'Content-Type': 'application/ld+json' } : {}),
        ...(actor ? { Authorization: `Bearer ${actor.token}` } : {}),
        ...headers
      },
      body: body ? JSON.stringify(body) : undefined
    })
  );

/**
 * Read a resource as this actor, like the frontend's `fetchWithSession`: a Pod only accepts the
 * tokens it issued, so other servers are reached through the proxy of the actor's Pod.
 */
export const readAs = async (actor: any, url: string) => {
  if (!actor || new URL(url).origin === new URL(actor.id).origin) return fetchAs(actor, url);
  const formData = new FormData();
  formData.append('id', url);
  formData.append('method', 'GET');
  formData.append('headers', JSON.stringify({ accept: 'application/ld+json' }));
  return parseResponse(
    await fetch(actor.endpoints.proxyUrl, {
      method: 'POST',
      headers: { Accept: 'application/ld+json', Authorization: `Bearer ${actor.token}` },
      body: formData
    })
  );
};

export const getCollectionItems = async (actor: any, collectionUri: string): Promise<string[]> => {
  const { json } = await readAs(actor, collectionUri);
  if (!json) return [];
  let page = json;
  if (json.first) {
    page = typeof json.first === 'string' ? (await readAs(actor, json.first)).json : json.first;
  }
  return arrayOf(page?.orderedItems || page?.items).map((item: any) => item.id || item);
};

export const getInbox = async (actor: any): Promise<any[]> => {
  const menu = await actor.call('activitypub.collection.get', { resourceUri: actor.inbox });
  const firstPage = await actor.call('activitypub.collection.get', {
    resourceUri: actor.inbox,
    afterEq: new URL(menu.first).searchParams.get('afterEq')
  });
  return arrayOf(firstPage.orderedItems);
};

/** The Pod provider does not store the notifications of the agent, it only sends them by email */
export const getNotifications = async (actor: any): Promise<{ name: string }[]> => {
  const mails: any[] = await (await fetch(MAILCATCHER_URL)).json();
  return mails
    .filter(mail => mail.recipients.includes(`<${actor.email}>`))
    .map(mail => ({ name: mail.subject }));
};

export const waitForNotification = (actor: any, titlePattern: RegExp) =>
  waitFor(async () => {
    const titles = (await getNotifications(actor)).map(notification => notification.name);
    assert.ok(
      titles.some(title => titlePattern.test(title)),
      `No notification matching ${titlePattern}: ${JSON.stringify(titles)}`
    );
  });

/** Wait until the agent has handled the activity received by the recipient */
export const waitForProcessing = (activity: any, recipient: any) =>
  waitFor(async () =>
    assert.ok(processedActivities.has(`${activity.id} ${recipient.id}`), `${activity.id} not processed`)
  );

/** An ignored activity leaves no trace, so wait for the agent to be done with it */
export const assertNoNotification = async (activity: any, recipient: any, titlePattern: RegExp) => {
  await waitForProcessing(activity, recipient);
  // The notification would have been posted by then, but not necessarily delivered
  await delay(2000);
  const titles = (await getNotifications(recipient)).map(notification => notification.name);
  assert.ok(!titles.some(title => titlePattern.test(title)), `Unexpected notification matching ${titlePattern}`);
};

import { compactJson, matchActivity, type Fetcher } from '@activitypods/agent';

export const SHAPE_REPOSITORY_URL = 'https://shapes.activitypods.org/';

export const EVENT_SHAPE_TREE = new URL('shapetrees/as/Event', SHAPE_REPOSITORY_URL).href;

// Takes precedence over the context of the Pod provider
export const JSON_CONTEXT = [
  'https://www.w3.org/ns/activitystreams',
  {
    apods: 'http://activitypods.org/ns/core#',
    dc: 'http://purl.org/dc/terms/',
    ldp: 'http://www.w3.org/ns/ldp#',
    vcard: 'http://www.w3.org/2006/vcard/ns#',
    xsd: 'http://www.w3.org/2001/XMLSchema#',
    'apods:attendees': { '@type': '@id' },
    'apods:announces': { '@type': '@id' },
    'apods:announcers': { '@type': '@id' },
    'apods:hasStatus': { '@type': '@id' },
    'apods:hasFormat': { '@type': '@id' },
    'apods:contacts': { '@type': '@id' },
    'apods:closingTime': { '@type': 'xsd:dateTime' },
    'dc:creator': { '@type': '@id' }
  }
];

export const STATUS = {
  COMING: 'http://activitypods.org/ns/core#Coming',
  FINISHED: 'http://activitypods.org/ns/core#Finished',
  OPEN: 'http://activitypods.org/ns/core#Open',
  CLOSED: 'http://activitypods.org/ns/core#Closed'
};

export const getId = (value: any): string | undefined =>
  typeof value === 'string' ? value : (value?.id ?? value?.['@id']);

export const withContext = (resource: any) => compactJson(resource, JSON_CONTEXT);

export const isPastDate = (date: string) => new Date(date).getTime() < Date.now();

// The activities on events are matched by their type, then the event is read with the context of the app
export const eventActivityMatcher =
  (type: string, objectMatcher: Record<string, any> = { type: 'Event' }) =>
  async (activity: any, fetcher: Fetcher) => {
    const result = await matchActivity({ type, object: objectMatcher }, activity, fetcher);
    if (!result.match) return result;
    const { dereferencedActivity } = result;
    const { object } = dereferencedActivity;
    return {
      match: true,
      dereferencedActivity: {
        ...dereferencedActivity,
        // An embedded object uses the context of the activity
        object: await withContext(object['@context'] ? object : { '@context': dereferencedActivity['@context'], ...object })
      }
    };
  };

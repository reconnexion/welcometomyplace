import assert from 'node:assert/strict';
import { fetchAs, type TestAgent } from './initialize.ts';

// Same as frontend/src/utils/capability.ts
const credentialContext = [
  'https://www.w3.org/ns/credentials/v2',
  {
    as: 'https://www.w3.org/ns/activitystreams#',
    apods: 'http://activitypods.org/ns/core#',
    acl: 'http://www.w3.org/ns/auth/acl#'
  }
];

const base64url = (str: string) => Buffer.from(str).toString('base64url');

/** The unsigned presentation with which a logged-out visitor reads what a public link grants */
export const capabilityToken = (capability: any) =>
  `${base64url(JSON.stringify({ typ: 'JWT', alg: 'none' }))}.${base64url(
    JSON.stringify({
      '@context': credentialContext,
      type: 'VerifiablePresentation',
      verifiableCredential: [capability]
    })
  )}.`;

/** Issue the credential of a public event link, like the share dialog's "general access" */
// Issued through the app, as the frontend does, otherwise the agent could not read it
export const issueEventLink = async (agent: TestAgent, organizer: any, eventUri: string, accessTo: string[]) => {
  const res = await agent.call('agent.fetch', {
    url: new URL(`${organizer.id}/vc/v0.3/credentials/issue`).href,
    method: 'POST',
    headers: { 'Content-Type': 'application/ld+json' },
    body: {
      credential: {
        '@context': credentialContext,
        type: 'VerifiableCredential',
        name: 'Event Link',
        credentialSubject: {
          'apods:hasActivityGrant': {
            type: 'as:Join',
            'as:to': { '@id': organizer.id },
            'as:object': { '@id': eventUri }
          },
          'apods:hasAuthorization': {
            type: 'acl:Authorization',
            'acl:mode': 'acl:Read',
            'acl:accessTo': accessTo
          }
        }
      }
    },
    webId: organizer.id
  });
  assert.ok([200, 201].includes(res.status), JSON.stringify(res.body));
  return res.body;
};

export const fetchWithCapability = (url: string, capability: any) =>
  fetchAs(undefined, url, { headers: { Authorization: `Bearer ${capabilityToken(capability)}` } });

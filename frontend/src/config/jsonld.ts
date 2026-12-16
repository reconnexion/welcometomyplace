/** Context of what is posted to the Pods and of what is read from them. The term definitions are
 *  those published by the backend of the previous versions (`/.well-known/context.jsonld`). */
export const JSON_CONTEXT = [
  'https://www.w3.org/ns/activitystreams',
  {
    apods: 'http://activitypods.org/ns/core#',
    acl: 'http://www.w3.org/ns/auth/acl#',
    dc: 'http://purl.org/dc/terms/',
    ldp: 'http://www.w3.org/ns/ldp#',
    rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
    semapps: 'http://semapps.org/ns/core#',
    skos: 'http://www.w3.org/2004/02/skos/core#',
    vcard: 'http://www.w3.org/2006/vcard/ns#',
    xsd: 'http://www.w3.org/2001/XMLSchema#',
    'apods:closingTime': { '@type': 'xsd:dateTime' },
    'apods:hasFormat': { '@type': '@id' },
    'apods:hasStatus': { '@type': '@id' },
    'apods:contacts': { '@type': '@id' },
    'apods:announces': { '@type': '@id' },
    'apods:announcers': { '@type': '@id' },
    'apods:attendees': { '@type': '@id' },
    'skos:broader': { '@type': '@id' },
    'skos:narrower': { '@type': '@id' },
    'vcard:hasAddress': { '@type': '@id' },
    'vcard:hasGeo': { '@type': '@id' },
    'vcard:photo': { '@type': '@id' },
    'dc:created': { '@type': 'xsd:dateTime' },
    'dc:modified': { '@type': 'xsd:dateTime' },
    'dc:creator': { '@type': '@id' }
  }
];

import { readFileSync } from 'node:fs';
import { Errors, type ServiceSchema } from 'moleculer';

interface Format {
  slug: string;
  label: string;
  parent?: string;
}

const CONTEXT = [
  'https://www.w3.org/ns/activitystreams',
  {
    apods: 'http://activitypods.org/ns/core#',
    ldp: 'http://www.w3.org/ns/ldp#',
    rdfs: 'http://www.w3.org/2000/01/rdf-schema#',
    skos: 'http://www.w3.org/2004/02/skos/core#',
    'skos:broader': { '@type': '@id' }
  }
];

/**
 * Read-only catalog of the event formats, at the URIs of the previous app backend (`<app>/api/<slug>`),
 * which are referenced by the events (apods:hasFormat).
 */
const FormatsService: ServiceSchema = {
  name: 'formats',
  dependencies: ['api'],
  created() {
    const lang = process.env.VITE_APP_LANG || 'en';
    const baseUrl = new URL('api/', this.broker.metadata.publicUrl).href;
    const formats: Format[] = JSON.parse(readFileSync(new URL(`../formats/formats-${lang}.json`, import.meta.url), 'utf8'));

    this.containerUri = new URL('apods/event-format', baseUrl).href;
    this.formats = new Map(
      formats.map(({ slug, label, parent }) => [
        slug,
        {
          id: new URL(slug, baseUrl).href,
          type: 'apods:EventFormat',
          'rdfs:label': label,
          'skos:broader': parent ? new URL(parent, baseUrl).href : undefined
        }
      ])
    );
  },
  async started() {
    await this.broker.call('api.addRoute', {
      route: {
        name: 'formats',
        path: '/api',
        mappingPolicy: 'restrict',
        aliases: {
          'GET /apods/event-format': 'formats.list',
          'GET /:slug': 'formats.get'
        },
        onAfterCall(_ctx: any, _route: any, _req: any, res: any, data: any) {
          res.setHeader('Access-Control-Allow-Origin', '*');
          return data;
        }
      }
    });
  },
  actions: {
    list(ctx) {
      ctx.meta.$responseType = 'application/ld+json';
      return {
        '@context': CONTEXT,
        id: this.containerUri,
        type: ['ldp:Container', 'ldp:BasicContainer'],
        'ldp:contains': [...this.formats.values()]
      };
    },
    get(ctx) {
      const format = this.formats.get(ctx.params.slug);
      if (!format) throw new Errors.MoleculerClientError('Not found', 404, 'NOT_FOUND');
      ctx.meta.$responseType = 'application/ld+json';
      return { '@context': CONTEXT, ...format };
    }
  }
};

export default FormatsService;

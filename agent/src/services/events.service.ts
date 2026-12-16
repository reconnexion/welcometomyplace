import type { Context, ServiceSchema } from 'moleculer';
import { PodResourcesHandlerMixin } from '@activitypods/agent';
import { EVENT_SHAPE_TREE, JSON_CONTEXT, getId, withContext } from '../config.ts';

const EventsService: ServiceSchema = {
  name: 'events',
  mixins: [PodResourcesHandlerMixin],
  settings: {
    shapeTreeUri: EVENT_SHAPE_TREE,
    jsonContext: JSON_CONTEXT
  },
  actions: {
    // The announces collection may not have been created yet, so its URI is guessed
    getAnnouncesGroupUri(ctx) {
      const { resourceUri } = ctx.params;
      return ctx.call('pod-wac-groups.getUriFromCollectionUri', {
        collectionUri: `${resourceUri.replace(/\/$/, '')}/announces`
      });
    }
  },
  methods: {
    async onCreate(ctx: Context, resource: any, webId: string) {
      const event = await withContext(resource);
      await ctx.call('status.tagNewEvent', { event, webId });
      await this.giveLocationReadRight(ctx, event, webId);
    },
    async onUpdate(ctx: Context, resource: any, webId: string) {
      const event = await withContext(resource);
      await ctx.call('status.tagUpdatedEvent', { event, webId });
      // TODO use a PATCH to know the previous location and remove its rights
      await this.giveLocationReadRight(ctx, event, webId);
    },
    // The guests must be able to read the location of the event
    async giveLocationReadRight(ctx: Context, event: any, webId: string) {
      const locationUri = getId(event.location);
      if (!locationUri) return;
      await ctx.call('pod-permissions.add', {
        uri: locationUri,
        agentPredicate: 'acl:agentGroup',
        agentUri: await this.actions.getAnnouncesGroupUri({ resourceUri: getId(event) }, { parentCtx: ctx }),
        mode: 'acl:Read',
        webId
      });
    }
  }
};

export default EventsService;

import type { Context, ServiceSchema } from 'moleculer';
import { PodCollectionsHandlerMixin } from '@activitypods/agent';
import { EVENT_SHAPE_TREE, JSON_CONTEXT } from '../config.ts';

const AttendeesService: ServiceSchema = {
  name: 'attendees',
  mixins: [PodCollectionsHandlerMixin],
  settings: {
    shapeTreeUri: EVENT_SHAPE_TREE,
    jsonContext: JSON_CONTEXT,
    attachPredicate: 'http://activitypods.org/ns/core#attendees',
    collectionOptions: {
      ordered: false,
      summary: 'Event attendees'
    },
    createWacGroup: true
  },
  hooks: {
    after: {
      async createAndAttach(ctx: Context<Record<string, any>>, collectionUri: string) {
        const { resourceUri, webId } = ctx.params;

        // The organizer attends the event
        await ctx.call('attendees.add', { collectionUri, itemUri: webId, webId });

        // The guests can see who attends
        await ctx.call('pod-permissions.add', {
          uri: collectionUri,
          agentPredicate: 'acl:agentGroup',
          agentUri: await ctx.call('events.getAnnouncesGroupUri', { resourceUri }),
          mode: 'acl:Read',
          webId
        });

        return collectionUri;
      }
    }
  }
};

export default AttendeesService;

import type { ServiceSchema } from 'moleculer';
import { PodActivitiesHandlerMixin } from '@activitypods/agent';
import { eventActivityMatcher, getId } from '../config.ts';

const LikeService: ServiceSchema = {
  name: 'like',
  mixins: [PodActivitiesHandlerMixin],
  activities: {
    likeEvent: {
      match: eventActivityMatcher('Like'),
      async onReceive(this: any, ctx: any, activity: any, webId: string) {
        const event = activity.object;

        // "Interested but not available" makes no sense anymore once the event has started
        const hasStarted = event.startTime && new Date(event.startTime).getTime() < Date.now();
        if (hasStarted || (await ctx.call('status.isFinished', { event }))) {
          this.logger.warn(`Ignoring Like of ${activity.actor} on ${getId(event)}: the event has started`);
          return;
        }

        const announces: string[] = event['apods:announces']
          ? await ctx.call('pod-collections.getItems', { collectionUri: event['apods:announces'], webId })
          : [];
        if (!announces.includes(activity.actor)) {
          this.logger.warn(`Ignoring Like of ${activity.actor} on ${getId(event)}: not invited`);
          return;
        }

        // The Pod adds the actor to as:likes
        await ctx.call('pod-notifications.send', {
          template: {
            title: {
              en: `{{#if emitterProfile.vcard:given-name}}{{{emitterProfile.vcard:given-name}}}{{else}}{{{emitter.preferredUsername}}}{{/if}} is interested in your event "{{{activity.object.name}}}"`,
              fr: `{{#if emitterProfile.vcard:given-name}}{{{emitterProfile.vcard:given-name}}}{{else}}{{{emitter.preferredUsername}}}{{/if}} s'intéresse à votre rencontre "{{{activity.object.name}}}"`
            },
            actions: [
              {
                caption: { en: 'View', fr: 'Voir' },
                link: '/events/{{encodeUri activity.object.id}}'
              }
            ]
          },
          activity,
          context: getId(event),
          recipientUri: webId
        });
      }
    }
  }
};

export default LikeService;

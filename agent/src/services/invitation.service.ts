import type { ServiceSchema } from 'moleculer';
import { arrayOf, PodActivitiesHandlerMixin } from '@activitypods/agent';
import { eventActivityMatcher, getId } from '../config.ts';

const InvitationService: ServiceSchema = {
  name: 'invitation',
  mixins: [PodActivitiesHandlerMixin],
  activities: {
    invite: {
      match: eventActivityMatcher('Announce'),
      async onEmit(ctx: any, activity: any) {
        // An Announce with a context follows a Join through a public link (see registration.service.ts):
        // telling the recipient that they are invited would be misleading
        if (activity.context) return;

        // Sent directly to the recipients, in case they haven't installed the app yet
        for (const recipientUri of arrayOf(activity.to)) {
          await ctx.call('pod-notifications.send', {
            template: {
              title: {
                en: `{{#if emitterProfile.vcard:given-name}}{{{emitterProfile.vcard:given-name}}}{{else}}{{{emitter.preferredUsername}}}{{/if}} invites you to an event "{{{activity.object.name}}}"`,
                fr: `{{#if emitterProfile.vcard:given-name}}{{{emitterProfile.vcard:given-name}}}{{else}}{{{emitter.preferredUsername}}}{{/if}} vous invite à une rencontre "{{{activity.object.name}}}"`
              },
              actions: [
                {
                  caption: { en: 'View', fr: 'Voir' },
                  link: '/events/{{encodeUri activity.object.id}}'
                }
              ]
            },
            activity,
            context: getId(activity.object),
            recipientUri
          });
        }
      }
    }
  }
};

export default InvitationService;

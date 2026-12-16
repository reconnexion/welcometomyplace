import type { Context, ServiceSchema } from 'moleculer';
import { arrayOf, PodActivitiesHandlerMixin } from '@activitypods/agent';
import { eventActivityMatcher, getId } from '../config.ts';

const attendanceNotification = (en: string, fr: string) => ({
  title: {
    en: `{{#if emitterProfile.vcard:given-name}}{{{emitterProfile.vcard:given-name}}}{{else}}{{{emitter.preferredUsername}}}{{/if}} ${en} "{{{activity.object.name}}}"`,
    fr: `{{#if emitterProfile.vcard:given-name}}{{{emitterProfile.vcard:given-name}}}{{else}}{{{emitter.preferredUsername}}}{{/if}} ${fr} "{{{activity.object.name}}}"`
  },
  actions: [
    {
      caption: { en: 'View', fr: 'Voir' },
      link: '/events/{{encodeUri activity.object.id}}'
    }
  ]
});

const RegistrationService: ServiceSchema = {
  name: 'registration',
  mixins: [PodActivitiesHandlerMixin],
  methods: {
    // The organizer must be in the contacts WAC group of the attendee to see his profile (and write to him)
    async addOrganizerToContacts(ctx: Context, organizerUri: string, attendeeUri: string) {
      const attendee: any = await ctx.call('pod-resources.get', { resourceUri: attendeeUri, webId: attendeeUri });
      await ctx.call('pod-wac-groups.addMember', {
        groupUri: await ctx.call('pod-wac-groups.getUriFromCollectionUri', {
          collectionUri: getId(attendee['apods:contacts'])
        }),
        memberUri: organizerUri,
        webId: attendeeUri
      });
    },
    /**
     * Whether a Join from someone who was never invited is allowed by the credential of a public event link
     * (see frontend/src/utils/capability.ts). The URI of the credential is given by the instrument of the
     * activity: it is fetched again from the Pod of the organizer, which proves it was not revoked.
     */
    async isAllowedByPublicLink(ctx: Context, activity: any, event: any, organizerUri: string) {
      const capabilityUri = getId(activity.instrument);
      // Only the organizer can issue a credential for his own event
      if (typeof capabilityUri !== 'string' || !capabilityUri.startsWith(`${organizerUri.replace(/\/$/, '')}/`)) {
        return false;
      }

      let capability: any;
      try {
        capability = await ctx.call('pod-resources.get', { resourceUri: capabilityUri, webId: organizerUri });
      } catch {
        return false;
      }
      if (capability?.issuer !== organizerUri) return false;

      return arrayOf(capability.credentialSubject).some((subject: any) =>
        arrayOf(subject['apods:hasActivityGrant']).some((grant: any) => {
          const types = arrayOf(grant.type ?? grant['@type']);
          return (
            getId(grant['as:object']) === getId(event) &&
            types.some((type: any) => typeof type === 'string' && type.endsWith('Join'))
          );
        })
      );
    }
  },
  activities: {
    join: {
      match: eventActivityMatcher('Join'),
      async onEmit(this: any, ctx: any, activity: any, webId: string) {
        await this.addOrganizerToContacts(ctx, activity.object['dc:creator'], webId);
      },
      async onReceive(this: any, ctx: any, activity: any, webId: string) {
        const event = activity.object;
        const eventUri = getId(event);

        // Not thrown: these are expected outcomes, not processing failures
        if (await ctx.call('status.isFinished', { event })) {
          this.logger.warn(`Ignoring Join of ${activity.actor} on ${eventUri}: the event is finished`);
          return;
        } else if (await ctx.call('status.isClosed', { event })) {
          this.logger.warn(`Ignoring Join of ${activity.actor} on ${eventUri}: registrations are closed`);
          return;
        }

        const organizerUri = event['dc:creator'];

        // An event that was never shared has no announces collection
        const announces: string[] = event['apods:announces']
          ? await ctx.call('pod-collections.getItems', { collectionUri: event['apods:announces'], webId })
          : [];

        if (!announces.includes(activity.actor)) {
          if (!(await this.isAllowedByPublicLink(ctx, activity, event, organizerUri))) {
            this.logger.warn(
              `Ignoring Join of ${activity.actor} on ${eventUri}: not invited, and no valid public link capability`
            );
            return;
          }

          // Announcing the event puts the attendee on the same footing as an invited guest (apods:announces and
          // WAC group). The context marks it as a consequence of the Join, so that no invitation is notified.
          await ctx.call('pod-outbox.post', {
            activity: {
              type: 'Announce',
              actor: organizerUri,
              object: eventUri,
              target: activity.actor,
              to: activity.actor,
              context: activity.id
            },
            webId: organizerUri
          });

          // The attendee couldn't read the event when the Join left his outbox, so onEmit didn't match
          try {
            await this.addOrganizerToContacts(ctx, organizerUri, activity.actor);
          } catch (e) {
            this.logger.warn(`Could not add ${organizerUri} to the contacts of ${activity.actor}: ${(e as Error).message}`);
          }
        }

        await ctx.call('attendees.add', { collectionUri: event['apods:attendees'], itemUri: activity.actor, webId });

        // Closes the event if the max number of attendees is reached
        await ctx.call('status.tagUpdatedEvent', { event, webId });

        await ctx.call('pod-notifications.send', {
          template: attendanceNotification('is attending your event', 'participe à votre rencontre'),
          activity,
          context: eventUri,
          recipientUri: webId
        });
      }
    },
    leave: {
      match: eventActivityMatcher('Leave'),
      async onReceive(this: any, ctx: any, activity: any, webId: string) {
        const event = activity.object;

        const attendees: string[] = await ctx.call('pod-collections.getItems', {
          collectionUri: event['apods:attendees'],
          webId
        });
        if (!attendees.includes(activity.actor)) {
          this.logger.warn(`Cannot remove ${activity.actor} from ${getId(event)}: not in attendees`);
          return;
        }

        await ctx.call('attendees.remove', { collectionUri: event['apods:attendees'], itemUri: activity.actor, webId });

        // Opens the event again if the max number of attendees is not reached anymore
        await ctx.call('status.tagUpdatedEvent', { event, webId });

        await ctx.call('pod-notifications.send', {
          template: attendanceNotification('is not attending anymore your event', 'ne participe plus à votre rencontre'),
          activity,
          context: getId(event),
          recipientUri: webId
        });
      }
    }
  }
};

export default RegistrationService;

import type { ServiceSchema } from 'moleculer';
import { getId } from '../config.ts';

const NAME = `{{#if profile.vcard:given-name}}{{{profile.vcard:given-name}}}{{else}}{{{attendee.preferredUsername}}}{{/if}}`;

const OFFER_TEMPLATE = {
  summary: {
    en: `Add ${NAME} to your network`,
    fr: `Ajoutez ${NAME} à votre réseau`
  },
  content: {
    en: `Following the event {{{event.name}}}, you may add ${NAME} to your network.`,
    fr: `Suite à la rencontre {{{event.name}}}, vous avez la possibilité d'ajouter ${NAME} à vos contacts.`
  }
};

// Once an event is finished, the attendees who are not connected yet are offered to add each other to their contacts
const AttendeesMatcherService: ServiceSchema = {
  name: 'attendees-matcher',
  actions: {
    async matchAttendees(ctx) {
      const { eventUri, webId } = ctx.params;
      const attendees: Record<string, any> = {};
      const profiles: Record<string, any> = {};
      const contacts: Record<string, string[]> = {};

      const event: any = await ctx.call('events.get', { resourceUri: eventUri, webId });
      const attendeesUris: string[] = await ctx.call('pod-collections.getItems', {
        collectionUri: event['apods:attendees'],
        webId
      });

      // Everything is read on behalf of each attendee, to prevent permissions issues
      for (const attendeeUri of attendeesUris) {
        try {
          attendees[attendeeUri] = await ctx.call('pod-resources.get', { resourceUri: attendeeUri, webId: attendeeUri });
          profiles[attendeeUri] = await ctx.call('pod-resources.get', {
            resourceUri: getId(attendees[attendeeUri].url),
            webId: attendeeUri
          });
          contacts[attendeeUri] = await ctx.call('pod-collections.getItems', {
            collectionUri: getId(attendees[attendeeUri]['apods:contacts']),
            webId: attendeeUri
          });
        } catch (e) {
          delete attendees[attendeeUri];
          this.logger.warn(`Attendee ${attendeeUri} could not be fully fetched, ignoring... (${(e as Error).message})`);
        }
      }

      for (const attendeeUri of Object.keys(attendees)) {
        for (const otherAttendeeUri of Object.keys(attendees).filter(uri => uri !== attendeeUri)) {
          if (contacts[attendeeUri].includes(otherAttendeeUri)) continue;

          const recipient: any = await ctx.call('agent.getActor', { webId: otherAttendeeUri });
          const { summary, content }: any = await ctx.call('pod-notifications.render', {
            template: OFFER_TEMPLATE,
            params: { event, attendee: attendees[attendeeUri], profile: profiles[attendeeUri] },
            locale: recipient.locale ?? 'en'
          });

          await ctx.call('pod-outbox.post', {
            activity: {
              type: 'Offer',
              actor: attendeeUri,
              object: {
                type: 'Add',
                object: getId(attendees[attendeeUri].url)
              },
              summary,
              content,
              context: eventUri,
              target: otherAttendeeUri,
              to: otherAttendeeUri
            },
            webId: attendeeUri
          });
        }
      }
    }
  },
  events: {
    async 'event.finished'(ctx: any) {
      const { eventUri, webId } = ctx.params;
      await this.actions.matchAttendees({ eventUri, webId }, { parentCtx: ctx });
    }
  }
};

export default AttendeesMatcherService;

import { useQuery } from '@tanstack/react-query';

import { authProvider, readResource } from '../providers';
import { getCurrentCapabilityToken } from '../utils/capability';
import { formatUsername } from '../utils/formatUsername';

export type ActorProfile = {
  'vcard:given-name'?: string;
  'vcard:photo'?: string;
  [key: string]: any;
};

const getIconUrl = (icon: any): string | undefined => {
  const first = Array.isArray(icon) ? icon[0] : icon;
  return typeof first === 'string' ? first : first?.url;
};

/**
 * Resolve an Actor (WebID) URI to its Profile — the actor document only carries a `url` link to
 * the actual Profile resource that has the display name/photo (`vcard:given-name`/`vcard:photo`).
 * Used for event organizers and attendees, wherever only the Actor URI is available (e.g. from
 * `dc:creator` or an `apods:attendees` collection item).
 */
const useActorProfile = (actorUri?: string) => {
  // A logged-out visitor on a public event link has no session, but the link's credential grants
  // read access to the organizer's profile — without this the organizer's name is simply missing.
  const token = authProvider.getSession()?.token ?? getCurrentCapabilityToken();

  return useQuery({
    queryKey: ['actor-profile', actorUri, !!token],
    queryFn: async () => {
      const { json: actor } = await readResource(actorUri!);
      if (actor.url) {
        try {
          const { json: profile } = await readResource(actor.url);
          return profile as ActorProfile;
        } catch (e: any) {
          if (e.status !== 401 && e.status !== 403) throw e;
        }
      }
      // The private profile is only visible to the contacts: fall back to the public profile
      return {
        'vcard:given-name': actor.name || formatUsername(actorUri!),
        'vcard:photo': getIconUrl(actor.icon)
      } as ActorProfile;
    },
    enabled: !!actorUri,
    staleTime: 5 * 60 * 1000
  });
};

export default useActorProfile;

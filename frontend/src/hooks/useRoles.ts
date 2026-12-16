import { useQuery } from '@tanstack/react-query';
import { useGetIdentity } from '@refinedev/core';
import { fetchJson } from '@activitypods/refine-providers/utils';

import { authProvider } from '../providers';
import type { Identity, RoleRecord } from '../types';

/** The roles the user gave to their contacts. The Contacts role, which all of them have, is left out. */
const useRoles = () => {
  const { data: identity } = useGetIdentity<Identity>();
  const username = identity?.webIdData?.['foaf:nick'] || identity?.webIdData?.preferredUsername;
  const endpoint = identity && username ? `${new URL(identity.id).origin}/.account/${username}/roles` : undefined;

  const { data, isLoading } = useQuery({
    queryKey: ['roles', endpoint],
    queryFn: async () => {
      const { json } = await fetchJson(endpoint!, {}, authProvider.getSession()?.token);
      return (json as RoleRecord[]).filter(role => !role.isSystemRole);
    },
    enabled: !!endpoint
  });

  return { roles: data ?? [], isLoading: !!endpoint && isLoading };
};

export default useRoles;

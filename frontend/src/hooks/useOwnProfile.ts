import { useGetIdentity, useOne } from '@refinedev/core';

import type { Identity, ProfileRecord } from '../types';

/** The logged-in user's own Profile record (`actor.url` on the WebID document points to it). */
const useOwnProfile = () => {
  const { data: identity, isLoading: isIdentityLoading } = useGetIdentity<Identity>();
  const profileUri = identity?.webIdData?.url;

  const { result, query } = useOne<ProfileRecord>({
    resource: 'profile',
    id: profileUri,
    queryOptions: { enabled: !!profileUri }
  });

  return { data: result, isLoading: isIdentityLoading || query.isLoading };
};

export default useOwnProfile;

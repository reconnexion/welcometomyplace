import type { ReactNode } from 'react';
import { useGetIdentity } from '@refinedev/core';
import { useSearchParams } from 'react-router';
import { BackgroundChecks } from '@activitypods/refine-antd';

import AppBar, { APP_BAR_HEIGHT } from './AppBar';
import ScrollToTop from './ScrollToTop';
import type { Identity } from '../../types';

/**
 * Chrome around every page but the home/login/signup ones: the (always-opaque) app bar plus top
 * offset for its fixed height, wrapped — like the old app's `Layout` — in `BackgroundChecks`,
 * which refuses to render the page while the backend is offline, sends the user back through the
 * consent screen when the app's access needs changed, and checks the backend is listening to the
 * user's inbox and outbox (it needs both to relay invitations and contact requests). Nothing of
 * that applies while logged out: public pages (formats, shared event links) render as usual.
 * A shared event link (`?cap=`) skips the checks even when logged in: registering the app is
 * only asked for when the visitor joins the event (see JoinButton).
 */
const PageLayout = ({ children }: { children: ReactNode }) => {
  // `listeningTo` is empty until the identity is loaded; the checks re-run once it is.
  const { data: identity } = useGetIdentity<Identity>();
  const listeningTo = [identity?.webIdData?.inbox, identity?.webIdData?.outbox].filter((uri): uri is string => !!uri);
  const [searchParams] = useSearchParams();

  const content = (
    <>
      <ScrollToTop />
      <AppBar opaque />
      <div style={{ marginTop: APP_BAR_HEIGHT }}>{children}</div>
    </>
  );

  if (searchParams.has('cap')) return content;

  return <BackgroundChecks listeningTo={listeningTo}>{content}</BackgroundChecks>;
};

export default PageLayout;

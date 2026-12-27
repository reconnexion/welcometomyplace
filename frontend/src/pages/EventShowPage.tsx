import { useTranslation } from 'react-i18next';
import { useOne, useParsed, useGetIdentity } from '@refinedev/core';
import { useEffect } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { App, Button, Col, Grid, Row, Space, Spin } from 'antd';
import { CalendarOutlined } from '@ant-design/icons';

import { APP_BAR_HEIGHT } from '../components/layout/AppBar';
import EventDetails from '../components/event/EventDetails';
import EventAlert from '../components/event/EventAlert';
import EventConditions from '../components/event/EventConditions';
import EventJoinCard from '../components/event/EventJoinCard';
import ContactField from '../components/event/ContactField';
import AttendeeAvatar from '../components/event/AttendeeAvatar';
import HostLocationMap from '../components/event/HostLocationMap';
import MarkdownContent from '../components/common/MarkdownContent';
import BodyLabel from '../components/common/BodyLabel';
import EditButton from '../components/common/EditButton';
import ShareButton from '../components/share/ShareButton';
import CloneEventButton from '../components/event/CloneEventButton';
import JoinButton from '../components/event/JoinButton';
import InterestedButton from '../components/event/InterestedButton';
import useActivityCollection from '../hooks/useActivityCollection';
import useCapability from '../hooks/useCapability';
import useCapabilityImage from '../hooks/useCapabilityImage';
import { authProvider } from '../providers';
import type { Capability } from '../utils/capability';
import { forgetEventLinks, rememberEventLink } from '../utils/eventLinks';
import { downloadEvent } from '../utils/eventCalendar';
import { isEventFinished } from '../utils/eventStatus';
import type { EventRecord, FormatRecord, Identity } from '../types';

const { useBreakpoint } = Grid;

const Loading = () => (
  <div style={{ padding: 48, textAlign: 'center' }}>
    <Spin size="large" />
  </div>
);

/** Sends the visitor back to the homepage with a notice — used when the event can't be shown to
 *  them, either because its public link was revoked or because they were never invited. */
const useLeaveEvent = () => {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const navigate = useNavigate();
  return (messageKey: string) => {
    message.warning(t(messageKey));
    navigate('/', { replace: true });
  };
};

/** The Pod answers 404 as well as 401/403 to someone without read rights, so none of these can be
 *  told apart from "not invited" — and none of them will change on retry. */
const isAccessDenied = (error: any) => [401, 403, 404].includes(error?.status ?? error?.statusCode);

/**
 * This route is public so that public event links work for people without an account. The page
 * below is the same one members see; the only gate is here — a visitor with neither a session nor
 * a credential to read the event with is sent to log in, and one arriving with `?cap=` waits for
 * that credential to be loaded before any Pod read is attempted.
 *
 * If that credential can't be loaded (the link was revoked), a logged-out visitor is sent back to
 * the homepage straight away; a logged-in one may still have been invited, so the event is read
 * with their session and they're only sent back if that fails too. A logged-in visitor who simply
 * can't read the event (never invited) is sent back to the homepage as well.
 */
const EventShowPage = () => {
  const { capability, capabilityUri, ready, error } = useCapability();
  const location = useLocation();
  const session = authProvider.getSession();
  const leaveEvent = useLeaveEvent();
  const linkInvalid = !!capabilityUri && !!error;

  useEffect(() => {
    if (linkInvalid && !session) leaveEvent('share.link_invalid');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkInvalid]);

  if (!session && !capabilityUri) {
    return <Navigate to={`/login?redirect=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  }

  if (!ready || (linkInvalid && !session)) return <Loading />;

  return <EventShowContent capability={capability} capabilityUri={capabilityUri} linkInvalid={linkInvalid} />;
};

type ContentProps = { capability?: Capability; capabilityUri?: string; linkInvalid: boolean };

const EventShowContent = ({ capability, capabilityUri, linkInvalid }: ContentProps) => {
  const { t } = useTranslation();
  const { id } = useParsed();
  const screens = useBreakpoint();
  const isMobile = !screens.sm;
  const leaveEvent = useLeaveEvent();
  const { data: identity } = useGetIdentity<Identity>();

  const { result: event, query } = useOne<EventRecord>({
    resource: 'event',
    id,
    queryOptions: { retry: (failureCount, error) => !isAccessDenied(error) && failureCount < 3 }
  });

  useEffect(() => {
    if (query.isError && (linkInvalid || isAccessDenied(query.error))) {
      leaveEvent(linkInvalid ? 'share.link_invalid' : 'event.not_invited');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkInvalid, query.isError]);

  // So that the event can be found again from the events list (see useLinkedEvents)
  useEffect(() => {
    if (linkInvalid) forgetEventLinks([`${id}`]);
    else if (event?.id && capability && capabilityUri) rememberEventLink(event.id, capabilityUri);
  }, [linkInvalid, event?.id, capability, capabilityUri, id]);

  const { result: format } = useOne<FormatRecord>({
    resource: 'format',
    id: event?.['apods:hasFormat'],
    queryOptions: { enabled: !!event?.['apods:hasFormat'] }
  });
  const { result: formatParent } = useOne<FormatRecord>({
    resource: 'format',
    id: format?.['skos:broader'],
    queryOptions: { enabled: !!format?.['skos:broader'] }
  });
  const { items: attendeeUris } = useActivityCollection(event?.['apods:attendees']);
  const { items: interestedUris } = useActivityCollection(event?.likes);
  const interestedButNotAttendingUris = interestedUris?.filter(uri => !attendeeUris.includes(uri));

  const image = useCapabilityImage(
    event && (Array.isArray(event.image) ? event.image[0] : event.image),
    capability
  );

  if (query.isLoading || !event) return <Loading />;

  const canAddToCalendar =
    identity?.id &&
    attendeeUris.includes(identity.id) &&
    !isEventFinished(event) &&
    Date.parse(event.endTime) > Date.parse(event.startTime);

  return (
    <>
      <div style={{ backgroundColor: '#fff', paddingTop: 24, paddingBottom: 8 }}>
        <div style={{ maxWidth: 1200, margin: '0 auto', padding: '0 24px' }}>
          <Row justify="space-between" align="top" gutter={[16, 16]}>
            <Col xs={24} sm={18}>
              {format && (
                <div style={{ fontSize: 13, marginBottom: 4, textTransform: 'uppercase', color: 'rgba(0,0,0,0.65)' }}>
                  {formatParent?.['rdfs:label']}&nbsp;&nbsp;&gt;&nbsp;&nbsp;
                  {format['rdfs:label']}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
                <h1 className="ap-font-display" style={{ margin: 0, fontSize: 'clamp(28px, 4vw, 40px)', lineHeight: 1.15 }}>
                  {event.name}
                </h1>
                {/* On mobile, sharing is just an icon at the top right, instead of a row of its own */}
                {isMobile && <ShareButton event={event} iconOnly />}
              </div>
            </Col>
            {/* Cloning and editing are only offered to the organizer */}
            {(!isMobile || event['dc:creator'] === identity?.id) && (
              <Col xs={24} sm={6}>
                <Space
                  style={{ width: '100%', justifyContent: isMobile ? 'flex-start' : 'flex-end' }}
                >
                  {!isMobile && <ShareButton event={event} />}
                  <CloneEventButton event={event} />
                  <EditButton creatorUri={event['dc:creator']} to={`/events/${encodeURIComponent(event.id)}/edit`} />
                </Space>
              </Col>
            )}
          </Row>
          <div style={{ padding: '16px 0' }}>
            <EventDetails event={event} orientation={isMobile ? 'vertical' : 'horizontal'} />
            {canAddToCalendar && (
              <Button icon={<CalendarOutlined />} onClick={() => downloadEvent(event)} style={{ marginTop: 16 }}>
                {t('event.add_to_calendar')}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div style={{ maxWidth: 1200, margin: '0 auto', padding: '24px 24px 80px' }}>
        <Row gutter={24}>
          {/* Same size as the values of the details row above (IconsList), instead of Antd's 14px */}
          <Col xs={24} md={16} lg={17} style={{ fontSize: 16 }}>
            <EventAlert event={event} />

            {image && (
              <img
                src={image}
                alt={event.name}
                style={{ display: 'block', width: '100%', height: 225, objectFit: 'cover', borderRadius: 8, marginBottom: 16 }}
              />
            )}

            <BodyLabel>{t('event.content')}</BodyLabel>
            <MarkdownContent>{event.content}</MarkdownContent>

            <BodyLabel>{t('event.conditions')}</BodyLabel>
            <EventConditions event={event} />

            {attendeeUris.length > 0 && (
              <>
                <BodyLabel>{t('event.attendees')}</BodyLabel>
                <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
                  {attendeeUris.map(uri => (
                    <Col key={uri} xs={8} sm={4}>
                      <AttendeeAvatar actorUri={uri} />
                    </Col>
                  ))}
                </Row>
              </>
            )}

            {event['dc:creator'] === identity?.id && interestedButNotAttendingUris.length > 0 && (
              <>
                <BodyLabel>{t('event.interested')}</BodyLabel>
                <Row gutter={[16, 16]} style={{ marginBottom: 24 }}>
                  {interestedButNotAttendingUris.map(uri => (
                    <Col key={uri} xs={8} sm={4}>
                      <AttendeeAvatar actorUri={uri} />
                    </Col>
                  ))}
                </Row>
              </>
            )}

            {event.location && (
              <>
                <BodyLabel>{t('event.location_section')}</BodyLabel>
                <HostLocationMap locationUri={event.location} />
              </>
            )}

            <div style={{ marginTop: 40 }}>
              <ContactField event={event} />
            </div>
          </Col>

          {!isMobile && (
            <Col md={8} lg={7}>
              <div style={{ position: 'sticky', top: APP_BAR_HEIGHT + 24 }}>
                <EventJoinCard event={event}>
                  <EventDetails event={event} orientation="vertical" />
                </EventJoinCard>
              </div>
            </Col>
          )}
        </Row>
      </div>

      {isMobile && (
        <div
          className="ap-gradient-surface"
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            padding: '8px 16px',
            zIndex: 100,
            boxShadow: '0 -2px 8px rgba(0,0,0,0.15)'
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <JoinButton event={event} type="primary" block />
            </div>
            {/* Not the orange text style of the desktop card, which would vanish on this orange bar */}
            <InterestedButton event={event} short type="default" className="" />
          </div>
        </div>
      )}
    </>
  );
};

export default EventShowPage;

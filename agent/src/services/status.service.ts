import type { Context, ServiceSchema } from 'moleculer';
import rdf from '@rdfjs/data-model';
import { arrayOf, type Registration } from '@activitypods/agent';
import { STATUS, getId, isPastDate } from '../config.ts';

// Leave time to the Pod providers to answer once the agent is listening
const RESCHEDULE_ON_START_DELAY = 60 * 1000;

interface Stats {
  pods: number;
  podsFailed: number;
  events: number;
  eventsFailed: number;
  timersKept: number;
  timersSet: number;
  taggedAsFinished: number;
  taggedAsClosed: number;
}

const StatusService: ServiceSchema = {
  name: 'status',
  dependencies: ['events', 'attendees', 'timer', 'registrations'],
  events: {
    'agent.listening'() {
      if (process.env.RESCHEDULE_TIMERS_ON_START === 'false') return;
      setTimeout(() => {
        this.broker.call('status.rescheduleAll').catch((e: Error) => {
          this.logger.error(`Could not reschedule the events timers on startup: ${e.message}`);
        });
      }, RESCHEDULE_ON_START_DELAY);
    }
  },
  actions: {
    async set(ctx) {
      const { event, statusToAdd, statusToRemove, webId } = ctx.params;
      const eventUri = getId(event) as string;
      const statusPredicate = rdf.namedNode('http://activitypods.org/ns/core#hasStatus');
      await ctx.call('events.patch', {
        resourceUri: eventUri,
        triplesToAdd: [rdf.quad(rdf.namedNode(eventUri), statusPredicate, rdf.namedNode(statusToAdd))],
        triplesToRemove: [rdf.quad(rdf.namedNode(eventUri), statusPredicate, rdf.namedNode(statusToRemove))],
        webId
      });
    },
    async tagAsOpen(ctx) {
      const { event, webId } = ctx.params;
      await this.actions.set({ event, statusToAdd: STATUS.OPEN, statusToRemove: STATUS.CLOSED, webId }, { parentCtx: ctx });
    },
    async tagAsClosed(ctx) {
      const { event, webId } = ctx.params;
      await this.actions.set({ event, statusToAdd: STATUS.CLOSED, statusToRemove: STATUS.OPEN, webId }, { parentCtx: ctx });
    },
    async tagAsComing(ctx) {
      const { event, webId } = ctx.params;
      await this.actions.set({ event, statusToAdd: STATUS.COMING, statusToRemove: STATUS.FINISHED, webId }, { parentCtx: ctx });
    },
    async tagAsFinished(ctx) {
      const { event, webId } = ctx.params;
      await this.actions.set({ event, statusToAdd: STATUS.FINISHED, statusToRemove: STATUS.COMING, webId }, { parentCtx: ctx });
      ctx.emit('event.finished', { eventUri: getId(event), webId });
    },
    async tagNewEvent(ctx) {
      const { event, webId } = ctx.params;
      const eventUri = getId(event);

      await this.actions.tagAsOpen({ event, webId }, { parentCtx: ctx });
      await this.actions.tagAsComing({ event, webId }, { parentCtx: ctx });

      if (event['apods:closingTime']) {
        await ctx.call('timer.set', {
          key: [eventUri, 'closed'],
          time: event['apods:closingTime'],
          actionName: 'status.tagAsClosed',
          params: { event, webId }
        });
      }
      if (event.endTime) {
        await ctx.call('timer.set', {
          key: [eventUri, 'finished'],
          time: event.endTime,
          actionName: 'status.tagAsFinished',
          params: { event, webId }
        });
      }
    },
    async tagUpdatedEvent(ctx) {
      let { event } = ctx.params;
      const { eventUri, webId } = ctx.params;
      let maxAttendeesReached = false;
      let closingTimeReached = false;

      if (!event) {
        if (!eventUri) throw new Error(`If no event param is passed, the eventUri param is required`);
        event = await ctx.call('events.get', { resourceUri: eventUri, webId });
      }
      const id = getId(event);

      const isClosed = this.isClosed(event);
      const isFinished = this.isFinished(event);

      // Reset the timer in case the end time was changed
      // Without an end time, the timer would fire immediately and the resulting Update would loop
      if (event.endTime && !isPastDate(event.endTime)) {
        if (isFinished) await this.actions.tagAsComing({ event, webId }, { parentCtx: ctx });
        await ctx.call('timer.set', {
          key: [id, 'finished'],
          time: event.endTime,
          actionName: 'status.tagAsFinished',
          params: { event, webId }
        });
      }

      if (event['apods:closingTime']) {
        closingTimeReached = isPastDate(event['apods:closingTime']);
      } else {
        await ctx.call('timer.delete', { key: [id, 'closed'] });
      }

      if (event['apods:maxAttendees']) {
        const attendeesCollectionUri = await ctx.call('attendees.getCollectionUriFromResource', { resource: event });
        if (attendeesCollectionUri) {
          let attendees: string[];
          try {
            attendees = await ctx.call('pod-collections.getItems', { collectionUri: attendeesCollectionUri, webId });
          } catch {
            // Without the attendees, we can't tell whether the event should be closed or reopened
            this.logger.warn(`Could not get the attendees of ${id}, its status is left unchanged`);
            return;
          }
          maxAttendeesReached = attendees.length >= event['apods:maxAttendees'];
        }
      }

      if (maxAttendeesReached || closingTimeReached) {
        if (!isClosed) await this.actions.tagAsClosed({ event, webId }, { parentCtx: ctx });
      } else {
        if (isClosed) await this.actions.tagAsOpen({ event, webId }, { parentCtx: ctx });
        if (event['apods:closingTime'] && !closingTimeReached) {
          await ctx.call('timer.set', {
            key: [id, 'closed'],
            time: event['apods:closingTime'],
            actionName: 'status.tagAsClosed',
            params: { event, webId }
          });
        }
      }
    },
    /**
     * Reschedule the status timers of all the events, and fix the statuses that should already have changed.
     * Idempotent: an existing timer with the same key and time is kept.
     * Events which ended less than notifyWithinDays ago are tagged with tagAsFinished, which emits
     * event.finished (contact suggestions to the attendees). Older ones are fixed silently.
     */
    async rescheduleAll(ctx) {
      const { webId: onlyWebId, dryRun = false, notifyWithinDays = 3 } = ctx.params;

      if (this.rescheduling) {
        this.logger.warn('Events timers are already being rescheduled, skipping...');
        return;
      }
      this.rescheduling = true;

      const stats: Stats = {
        pods: 0,
        podsFailed: 0,
        events: 0,
        eventsFailed: 0,
        timersKept: 0,
        timersSet: 0,
        taggedAsFinished: 0,
        taggedAsClosed: 0
      };

      try {
        const webIds = onlyWebId
          ? [onlyWebId]
          : ((await ctx.call('registrations.list')) as Registration[]).map(registration => registration.webId);

        this.logger.info(`Rescheduling the events timers of ${webIds.length} Pod(s)${dryRun ? ' (dry run)' : ''}...`);

        for (const webId of webIds) {
          let events: any[];
          try {
            const container: any = await ctx.call('events.list', { podWebId: webId, webId });
            // Copies of shared events are in the same container, but they are updated by the Pod of their organizer
            events = arrayOf(container['ldp:contains']).filter(event => event['dc:creator'] === webId);
            stats.pods++;
          } catch (e) {
            stats.podsFailed++;
            this.logger.warn(`Could not list the events of ${webId}: ${(e as Error).message}`);
            continue;
          }

          for (const event of events) {
            stats.events++;
            try {
              await this.rescheduleEvent(ctx, event, webId, { dryRun, notifyWithinDays, stats });
            } catch (e) {
              stats.eventsFailed++;
              this.logger.warn(`Could not reschedule the timers of event ${getId(event)}: ${(e as Error).message}`);
            }
          }
        }
      } finally {
        this.rescheduling = false;
      }

      this.logger.info(`Events timers rescheduled${dryRun ? ' (dry run)' : ''}: ${JSON.stringify(stats)}`);
      return stats;
    },
    isFinished(ctx) {
      return this.isFinished(ctx.params.event);
    },
    isClosed(ctx) {
      return this.isClosed(ctx.params.event);
    }
  },
  methods: {
    isFinished(event: any) {
      const status = arrayOf(event['apods:hasStatus']);
      return status.includes('apods:Finished') || status.includes(STATUS.FINISHED);
    },
    isClosed(event: any) {
      const status = arrayOf(event['apods:hasStatus']);
      return status.includes('apods:Closed') || status.includes(STATUS.CLOSED);
    },
    async rescheduleEvent(ctx: Context, event: any, webId: string, { dryRun, notifyWithinDays, stats }: any) {
      const id = getId(event);

      // Coming -> Finished
      if (event.endTime && !this.isFinished(event)) {
        if (isPastDate(event.endTime)) {
          const notify = Date.now() - new Date(event.endTime).getTime() < notifyWithinDays * 86400000;
          this.logger.info(`Event ${id} ended on ${event.endTime}, tagging it as finished...`);
          if (!dryRun) {
            await ctx.call('timer.delete', { key: [id, 'finished'] });
            if (notify) {
              await this.actions.tagAsFinished({ event, webId }, { parentCtx: ctx });
            } else {
              await this.actions.set(
                { event, statusToAdd: STATUS.FINISHED, statusToRemove: STATUS.COMING, webId },
                { parentCtx: ctx }
              );
            }
          }
          stats.taggedAsFinished++;
        } else {
          await this.ensureTimer(ctx, [id, 'finished'], event.endTime, 'status.tagAsFinished', { event, webId, dryRun, stats });
        }
      }

      // Open -> Closed
      if (event['apods:closingTime'] && !this.isClosed(event)) {
        if (isPastDate(event['apods:closingTime'])) {
          this.logger.info(`Event ${id} closed on ${event['apods:closingTime']}, tagging it as closed...`);
          if (!dryRun) {
            await ctx.call('timer.delete', { key: [id, 'closed'] });
            await this.actions.tagAsClosed({ event, webId }, { parentCtx: ctx });
          }
          stats.taggedAsClosed++;
        } else {
          await this.ensureTimer(ctx, [id, 'closed'], event['apods:closingTime'], 'status.tagAsClosed', {
            event,
            webId,
            dryRun,
            stats
          });
        }
      }
    },
    async ensureTimer(ctx: Context, key: string[], time: string, actionName: string, { event, webId, dryRun, stats }: any) {
      const existingTimer: any = await ctx.call('timer.get', { key });
      if (
        existingTimer &&
        existingTimer.actionName === actionName &&
        new Date(existingTimer.time).getTime() === new Date(time).getTime()
      ) {
        stats.timersKept++;
        return;
      }
      this.logger.info(`Setting timer ${key.join('|')} at ${time}...`);
      if (!dryRun) await ctx.call('timer.set', { key, time, actionName, params: { event, webId } });
      stats.timersSet++;
    }
  }
};

export default StatusService;

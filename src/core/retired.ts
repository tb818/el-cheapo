import type { Trip } from './trip.js'

/**
 * The app briefly let people save Monzo and PayPal usernames. That is gone, so take any that were
 * saved out of a trip, along with where the history spells them out.
 */
export function dropPayDetails(trip: Trip): Trip {
  return {
    ...trip,
    members: trip.members.map(({ id, name }) => ({ id, name })),
    log: trip.log.map((l) => (/^set their payment details to /.test(l.text) ? { ...l, text: 'set their payment details' } : l)),
  }
}

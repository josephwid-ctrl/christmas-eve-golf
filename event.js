/* Golf day set-up: teams, players, captains and the fixed draw.
   Server-only: teams stay secret until each player logs in.
   Edit this file to change names, pairings or dates. Ids must stay unique. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GolfEvent = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  return {
    name: 'Christmas Eve Golf',
    // Players can use the app from this moment (UK time; GMT in December).
    opensAt: '2026-12-23T00:00:00Z',
    eventDate: '2026-12-24',
    // Each team's tee time is set on its team below (24-hour clock, UK time).
    // Organisers: see everything at any time and get the organiser tools.
    organisers: ['joe'],
    // Can set the longest-drive tee position on the day (organisers can too).
    teeSetters: ['pat'],
    // Longest drive is measured by GPS from the tee; nearest the pin is a measured distance.
    contests: [
      { id: 'ld', type: 'drive', name: 'Longest drive', hole: 6, points: 1 },
      { id: 'ctp', type: 'pin', name: 'Nearest the pin', hole: 16, points: 1 }
    ],
    // Course details: shown to everyone who logs in, countdown included.
    // Hole data from published scorecards; check it against the club's card.
    course: {
      name: 'Rookwood Golf Course',
      address: 'Robin Hood Lane, Warnham, Horsham RH12 3RR',
      lat: 51.080, lng: -0.348,   // for the weather forecast
      phone: '01403 252123',
      website: 'https://www.rookwoodgolfcourse.co.uk/',
      maps: 'https://www.google.com/maps/search/?api=1&query=Rookwood+Golf+Course+Robin+Hood+Lane+Horsham+RH12+3RR',
      tee: 'yellow',
      about: 'Public parkland course just off the A24 Horsham bypass. Lots of short par 4s where placing your tee shot matters more than length.',
      facts: [
        'Open 8am to dusk',
        'Bar and food in the clubhouse',
        'Golf shop, changing rooms and showers',
        'Club hire available'
      ],
      holes: [
        { n: 1, par: 5, si: 12, yds: { white: 488, yellow: 478, red: 433 } },
        { n: 2, par: 4, si: 6, yds: { white: 327, yellow: 289, red: 256 } },
        { n: 3, par: 4, si: 10, yds: { white: 304, yellow: 294, red: 277 } },
        { n: 4, par: 5, si: 2, yds: { white: 509, yellow: 499, red: 445 } },
        { n: 5, par: 4, si: 16, yds: { white: 326, yellow: 316, red: 295 } },
        { n: 6, par: 4, si: 8, yds: { white: 342, yellow: 336, red: 328 } },
        { n: 7, par: 4, si: 4, yds: { white: 381, yellow: 371, red: 343 } },
        { n: 8, par: 3, si: 18, yds: { white: 110, yellow: 98, red: 87 } },
        { n: 9, par: 4, si: 14, yds: { white: 288, yellow: 257, red: 244 } },
        { n: 10, par: 4, si: 9, yds: { white: 369, yellow: 357, red: 350 } },
        { n: 11, par: 3, si: 13, yds: { white: 163, yellow: 151, red: 120 } },
        { n: 12, par: 5, si: 1, yds: { white: 542, yellow: 527, red: 449 } },
        { n: 13, par: 3, si: 15, yds: { white: 168, yellow: 159, red: 133 } },
        { n: 14, par: 4, si: 3, yds: { white: 369, yellow: 359, red: 347 } },
        { n: 15, par: 5, si: 11, yds: { white: 564, yellow: 536, red: 498 } },
        { n: 16, par: 3, si: 17, yds: { white: 163, yellow: 155, red: 141 } },
        { n: 17, par: 4, si: 7, yds: { white: 393, yellow: 383, red: 317 } },
        { n: 18, par: 4, si: 5, yds: { white: 455, yellow: 443, red: 402 } }
      ]
    },
    teams: [
      { id: 'red', tee: '08:32', name: 'Red', colour: '#c8352b', ink: '#ffffff', captain: 'td' },
      { id: 'blue', tee: '08:24', name: 'Blue', colour: '#1f56c2', ink: '#ffffff', captain: 'pat' },
      { id: 'black', tee: '08:48', name: 'Black', colour: '#141618', ink: '#ffffff', captain: 'tim' },
      { id: 'white', tee: '08:40', name: 'White', colour: '#ffffff', ink: '#141618', captain: 'jake' }
    ],
    players: [
      { id: 'joe', name: 'Joe W', team: 'red' },
      { id: 'enda', name: 'Enda', team: 'red' },
      { id: 'ot', name: 'OT', team: 'red' },
      { id: 'td', name: 'TD', team: 'red' },
      { id: 'pat', name: 'Pat', team: 'blue' },
      { id: 'ollie', name: 'Ollie H', team: 'blue' },
      { id: 'james', name: 'James G', team: 'blue' },
      { id: 'bown', name: 'Bown', team: 'blue' },
      { id: 'luke', name: 'Luke', team: 'black' },
      { id: 'tim', name: 'Tim', team: 'black' },
      { id: 'dan', name: 'Dan', team: 'black' },
      { id: 'paul', name: 'Paul', team: 'black' },
      { id: 'connor', name: 'Connor', team: 'white' },
      { id: 'jake', name: 'Jake', team: 'white' },
      { id: 'max', name: 'Max', team: 'white' },
      { id: 'martin', name: 'Martin', team: 'white' }
    ],
    // Holes 1-6: whole-team scramble. 3, 2, 1, 0 points by total, ties share.
    scramble: { holes: [1, 2, 3, 4, 5, 6], points: [3, 2, 1, 0] },
    // Holes 7-12: alternate shot pairs. 1 point each.
    alternate: {
      holes: [7, 8, 9, 10, 11, 12],
      points: 1,
      matches: [
        { id: 'A1', a: ['pat', 'bown'], b: ['td', 'ot'] },
        { id: 'A2', a: ['ollie', 'james'], b: ['enda', 'joe'] },
        { id: 'A3', a: ['luke', 'paul'], b: ['connor', 'martin'] },
        { id: 'A4', a: ['tim', 'dan'], b: ['max', 'jake'] }
      ]
    },
    // Holes 13-18: singles. 1 point each.
    singles: {
      holes: [13, 14, 15, 16, 17, 18],
      points: 1,
      matches: [
        { id: 'S1', a: ['td'], b: ['pat'] },
        { id: 'S2', a: ['ot'], b: ['bown'] },
        { id: 'S3', a: ['james'], b: ['enda'] },
        { id: 'S4', a: ['ollie'], b: ['joe'] },
        { id: 'S5', a: ['luke'], b: ['connor'] },
        { id: 'S6', a: ['paul'], b: ['martin'] },
        { id: 'S7', a: ['tim'], b: ['jake'] },
        { id: 'S8', a: ['max'], b: ['dan'] }
      ]
    }
  };
});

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
    // First tee time. Set it to show a countdown to tee-off once the app opens.
    teeTime: null,
    // Organisers: see everything at any time and get the organiser tools.
    organisers: ['joe'],
    teams: [
      { id: 'red', name: 'Red', colour: '#c8352b', ink: '#ffffff', captain: 'td' },
      { id: 'blue', name: 'Blue', colour: '#1f56c2', ink: '#ffffff', captain: 'pat' },
      { id: 'black', name: 'Black', colour: '#141618', ink: '#ffffff', captain: 'tim' },
      { id: 'white', name: 'White', colour: '#ffffff', ink: '#141618', captain: 'jake' }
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

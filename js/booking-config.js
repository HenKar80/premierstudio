/* ─────────────────────────────────────────────────────────────
   Premier Studio FL — booking settings
   Edit this file to change services, prices and your Supabase keys.
   ───────────────────────────────────────────────────────────── */
window.PSFL_CONFIG = {
  // From Supabase → Project Settings → API. The "anon public" key is
  // designed to be public; it can only do what the database rules allow.
  // Leave both empty to run in demo mode (data stays in this browser only).
  supabaseUrl: 'https://sllgbmiswgzxewrwxrjj.supabase.co',
  supabaseAnonKey: 'sb_publishable_M-rLXxWm6P8OBnsUd58iAA_U-jst_RN',

  // New website requests are also emailed to you through your Formspree form.
  formspreeEndpoint: 'https://formspree.io/f/xzdqezkq',

  // true = preview build: website requests stay in the browser, no emails are sent.
  preview: false,

  // Who can be assigned to shoot a booking.

  // How many days ahead visitors can request, and minimum notice in days.
  bookingWindowDays: 180,

  // Overlap warnings: a booking with no end time counts as this many minutes,
  // and this much time is kept free between two shoots for travel.
  shootMinutes: 120,
  travelMinutes: 30,
  minNoticeDays: 1,

  // Services shown on the public booking page. `unit` drives the estimate.
  services: [
    { id: 'individual',     name: 'Individual — Game Day',   price: 100, unit: 'player',  note: '25+ edited photos' },
    { id: 'group-game',     name: 'Small Group — Game Day',  price: 35,  unit: 'player',  note: 'Min. 3 players', min: 3 },
    { id: 'team-game',      name: 'Team — Game Day',         price: 400, unit: 'team',    note: 'Whole roster, one game', ask: 'team' },
    { id: 'training',       name: 'Training Session',        price: 150, unit: 'session', note: '1 hour, 25+ photos', ask: 'team' },
    { id: 'group-training', name: 'Small Group Training',    price: 35,  unit: 'player',  note: '3–5 players', min: 3, max: 5 },
    { id: 'trainer',        name: 'Trainer Content Session', price: 200, unit: 'session', note: 'For trainers & coaches', ask: 'trainer' },
    { id: 'custom',         name: 'Other / Custom',          price: 0,   unit: 'custom',  note: "Tell us what you need" }
  ],

  // Fields you shoot at often. These show first when someone types a location.
  favoritePlaces: [
    'Premier Sports Campus, Lakewood Ranch, FL'
  ],
  // Location suggestions lean toward places near here (Lakewood Ranch, FL).
  placesNear: { lat: 27.40, lon: -82.40 },

  sports: ['Soccer', 'Football', 'Lacrosse', 'Basketball', 'Baseball', 'Other'],

  // Suggested player positions per sport (you can still type anything).
  positions: {
    Soccer: ['Goalkeeper', 'Defender', 'Center back', 'Full back', 'Midfielder', 'Winger', 'Forward', 'Striker'],
    Football: ['Quarterback', 'Running back', 'Wide receiver', 'Tight end', 'Offensive line', 'Defensive line', 'Linebacker', 'Cornerback', 'Safety', 'Kicker'],
    Lacrosse: ['Attack', 'Midfield', 'Defense', 'Goalie', 'Faceoff', 'LSM'],
    Basketball: ['Point guard', 'Shooting guard', 'Small forward', 'Power forward', 'Center'],
    Baseball: ['Pitcher', 'Catcher', 'First base', 'Second base', 'Shortstop', 'Third base', 'Outfield']
  }
};

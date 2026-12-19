/** The studio and its apps, described once for every page that names them. */
export const studio = {
  name: 'Yaner Apps',
  email: 'support@yanerapps.com',
  url: 'https://yanerapps.com/',
} as const;

export const apps = {
  'gps-go': {
    name: 'GPS-Go',
    /** One line for the privacy and support lists. */
    blurb: 'no-root location simulator for Android',
    // null turns every Play call to action back into "Coming soon to Google Play".
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.gpsgo' as
      string | null,

    /** Shown on the studio home page; an app without one is not listed there yet. */
    showcase: {
      icon: '/gps-go/favicon.svg',
      tagline: 'Test your app from anywhere',
      summary:
        'Explore how your app behaves in different places, without leaving your desk. Pick a location, follow a route or move around freely.',
      highlights: [
        'Jump to a place or travel along a route at your chosen pace',
        'Steer from a floating joystick while using another app',
        'No account needed — your places, routes and history stay on your device',
      ],
    },
  },
  pingdeck: {
    name: 'PingDeck',
    blurb: 'pings many hosts at once, for Android',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.pingdeck' as
      string | null,
    showcase: {
      icon: '/pingdeck/icon.png',
      tagline: 'Know when your connections need attention',
      summary:
        'Keep an eye on your network from your phone and spot connection problems as they happen.',
      highlights: [
        'See which devices and services are reachable at a glance',
        'A dashboard with availability, loss, latency and jitter for every host',
        'Get alerts when a connection goes down or recovers, and check status from your home screen',
      ],
    },
  },
  paperdot: {
    name: 'Paperdot',
    blurb: 'a daily journal and planner for Android',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.paperdot',
    showcase: {
      icon: '/paperdot/icon.svg',
      tagline: 'A daily journal that feels like paper',
      summary:
        'Log tasks, events and notes with quick signifiers, in a notebook you turn page by page, and decide each month what moves forward.',
      highlights: [
        'Quick logging with signifiers in daily, monthly and future logs',
        'A guided review of every open task: migrate, schedule or strike out, one by one or several at once',
        'No account needed — your journal stays on your device, with backups you own',
      ],
    },
  },
  compass: {
    name: 'Compass',
    blurb: 'an honest compass that shows its accuracy, for Android',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.compass',
    showcase: {
      icon: '/compass/icon.svg',
      tagline: 'Know how much to trust your heading',
      summary:
        'Shows your heading the moment it opens, tells you how accurate the reading is right now, and warns when nearby metal or electronics pull the needle.',
      highlights: [
        'Live accuracy badge in degrees, magnetic interference warnings and sun or moon checks',
        'True north or magnetic north offline with the built-in World Magnetic Model (WMM2025)',
        'Works flat with a spirit level or held upright, with offline coordinates, elevation and waypoints',
      ],
    },
  },
  tunedot: {
    name: 'Tunedot',
    blurb: 'an offline music player that remembers your place, for Android',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.tunedot',
    showcase: {
      icon: '/tunedot/icon.svg',
      tagline: 'Plays your files and remembers where you stopped',
      summary:
        'An offline music player for the audio files on your phone. Leave an album, playlist or long mix halfway and pick up from the same song and second.',
      highlights: [
        'Every album, playlist, folder and long track keeps its own place, marked by a dot on the cover',
        'Pick only the folders you want; your queue waits while you play an album and resumes after',
        'No account, no analytics — your music, playlists and listening history stay on your phone',
      ],
    },
  },
  admobdash: {
    name: 'AdDash by YanerApps',
    blurb: 'a read-only AdMob earnings dashboard for Android',
    // Not released yet: no showcase on the studio home page until it is on Google Play with its final icon.
    playStoreUrl: null as string | null,
  },
} as const;

export type AppId = keyof typeof apps;
export const appIds = Object.keys(apps) as AppId[];

/** Each app's pages live under /<id>; its privacy policy and support page are always there. */
export const appPaths = (id: AppId) => ({
  home: `/${id}`,
  privacy: `/${id}/privacy`,
  support: `/${id}/support`,
});

/** Apps with a product site at /<id>; the rest have only privacy, support and terms pages. */
export const appsWithSite: readonly AppId[] = [
  'gps-go',
  'pingdeck',
  'paperdot',
  'compass',
  'tunedot',
  'admobdash',
];

/** Apps that publish a terms page at /<id>/terms. */
export const appsWithTerms: readonly AppId[] = [
  'gps-go',
  'paperdot',
  'pingdeck',
  'compass',
  'tunedot',
];

export const mailto = (subject?: string) =>
  `mailto:${studio.email}` + (subject ? `?subject=${encodeURIComponent(subject)}` : '');

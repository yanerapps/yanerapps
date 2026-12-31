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
      summary: 'Test an app in another city. Pick a spot, follow a route or take the joystick.',
    },
  },
  pingdeck: {
    name: 'PingDeck',
    blurb: 'pings many hosts at once, for Android',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.pingdeck' as
      string | null,
    showcase: {
      icon: '/pingdeck/icon.png',
      summary:
        'Monitor your network from your phone. See which hosts are down and get alerts when they recover.',
    },
  },
  paperdot: {
    name: 'Paperdot',
    blurb: 'a daily journal and planner for Android',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.paperdot',
    showcase: {
      icon: '/paperdot/icon.svg',
      summary:
        'A paper journal on Android. Log the day and choose which tasks to carry into next month.',
    },
  },
  compass: {
    name: 'Compass',
    blurb: 'an honest compass that shows its accuracy, for Android',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.compass',
    showcase: {
      icon: '/compass/icon.svg',
      summary:
        'Read your heading and accuracy in degrees. Get a warning when nearby metal affects the needle.',
    },
  },
  tunedot: {
    name: 'Tunedot',
    blurb: 'an offline music player that remembers your place, for Android',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.tunedot',
    showcase: {
      icon: '/tunedot/icon.svg',
      summary:
        'Play music offline. Return to any album, playlist or long mix at the second you left it.',
    },
  },
  admobdash: {
    name: 'AdDash by YanerApps',
    blurb: 'a read-only AdMob earnings dashboard for Android',
    // Not released yet: no showcase on the studio home page until it is on Google Play with its final icon.
    playStoreUrl: null as string | null,
  },
  addsteps: {
    name: 'AddSteps',
    blurb: 'log missed walks in Health Connect',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.addsteps',
    showcase: {
      icon: '/addsteps/icon.png',
      summary: 'Add treadmill and missed walks to Health Connect, at the time you pick.',
    },
  },
  phrasedot: {
    name: 'Phrasedot',
    blurb: 'English listening and dictation practice',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.phrasedot',
    showcase: {
      icon: '/phrasedot/icon.png',
      summary:
        'Practice English one sentence at a time. Flag what you missed and type what you hear.',
    },
  },
  tlsdeck: {
    name: 'TLSDeck',
    blurb: 'TLS certificate expiry reminders',
    playStoreUrl: 'https://play.google.com/store/apps/details?id=com.yanerapps.certmonitor',
    showcase: {
      icon: '/tlsdeck/icon.png',
      summary: 'Track certificate expiry on your sites, NAS and homelab. Reminders work offline.',
    },
  },
} as const;

export type AppId = keyof typeof apps;
export const appIds = Object.keys(apps) as AppId[];

export const publishedApps = appIds.flatMap((id) => {
  const app = apps[id];
  return 'showcase' in app && app.playStoreUrl ? [{ id, app }] : [];
});

/** Apps with a dedicated support page. Other apps use the studio contact page. */
export const appsWithSupport: readonly AppId[] = [
  'gps-go',
  'pingdeck',
  'paperdot',
  'compass',
  'tunedot',
  'admobdash',
];

export const appPaths = (id: AppId) => ({
  home: `/${id}`,
  privacy: `/${id}/privacy`,
  support: appsWithSupport.includes(id) ? `/${id}/support` : '/support',
});

/** Apps with a product site at /<id>; the rest have only privacy, support and terms pages. */
export const appsWithSite: readonly AppId[] = [
  'gps-go',
  'pingdeck',
  'paperdot',
  'compass',
  'tunedot',
  'admobdash',
  'addsteps',
  'phrasedot',
  'tlsdeck',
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

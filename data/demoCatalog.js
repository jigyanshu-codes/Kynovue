// Built-in open-source demo catalog modeled on NetMirror's exact API schemas.
// Used when UPSTREAM_MODE=demo or when upstream returns a Cloudflare interactive challenge.

const TITLES = [
  {
    id: '900101',
    type: 'm',
    title: 'Big Buck Bunny',
    year: '2008',
    ua: 'U/A 7+',
    match: '99% match',
    runtime: '9m 56s',
    hdsd: 'FHD',
    genre: 'Animation, Comedy, Short',
    thismovieis: 'Whimsical, Heartfelt',
    creator: 'Sacha Goedegebure',
    director: 'Sacha Goedegebure',
    writer: 'Sacha Goedegebure',
    cast: 'Blender Foundation Open Movie Project',
    short_cast: 'Blender Foundation',
    d_lang: 'eng',
    desc: 'A giant, gentle rabbit faces three mischievous rodents who bully the forest creatures — until he decides to teach them a clever lesson.',
    palette: ['#e50914', '#1d1135'],
    badge: 'OPEN MOVIE',
    stream: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    sources: [
      { file: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', label: 'Auto / Full HD', type: 'application/vnd.apple.mpegurl', default: 'true' },
      { file: 'https://test-streams.mux.dev/x36xhzz/url_0/193039199_mp4_h264_aac_hd_7.m3u8', label: '720p HD', type: 'application/vnd.apple.mpegurl' },
      { file: 'https://test-streams.mux.dev/x36xhzz/url_2/193039199_mp4_h264_aac_ld_7.m3u8', label: '480p SD', type: 'application/vnd.apple.mpegurl' }
    ],
    tracks: [
      { kind: 'captions', file: '/api/demo-sub/900101-en.vtt', label: 'English', language: 'en' },
      { kind: 'captions', file: '/api/demo-sub/900101-es.vtt', label: 'Spanish', language: 'es' }
    ],
    lang: [
      { l: 'English', s: 'eng' }
    ]
  },
  {
    id: '900102',
    type: 't',
    title: 'BipBop Multi-Audio Showcase',
    year: '2024',
    ua: 'U/A 13+',
    match: '97% match',
    runtime: '2 Seasons',
    hdsd: 'FHD',
    genre: 'Tech Demo, Multi-Audio, HLS',
    thismovieis: 'Crisp, Reference-Grade',
    creator: 'Apple HLS Test Team',
    director: '',
    writer: '',
    cast: 'HLS Adaptive Stream, Multi-Language Audio, WebVTT Captions',
    short_cast: 'HLS Adaptive, Multi-Audio',
    d_lang: 'eng',
    desc: 'Reference adaptive-bitrate HLS series featuring multiple demuxed audio tracks, synchronized timecode overlays, and multi-language subtitle tracks.',
    palette: ['#0071eb', '#0b1c2c'],
    badge: 'MULTI-AUDIO',
    seasons: [
      {
        s: '1',
        id: '90010201',
        ep: '2',
        episodes: [
          {
            id: '90010211',
            t: 'Signal Calibration (Multi-Audio)',
            s: 'S1',
            ep: '1',
            time: '30m',
            complate: '42',
            ep_desc: 'Tests multi-track audio switching, adaptive bitrate switching, and WebVTT captions in hls.js.',
            stream: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
            nextep: '90010212'
          },
          {
            id: '90010212',
            t: 'TS Variant Stream',
            s: 'S1',
            ep: '2',
            time: '16m',
            complate: '0',
            ep_desc: 'Classic MPEG-TS segmented HLS stream demonstrating instant seek and quality selection.',
            stream: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_16x9/bipbop_16x9_variant.m3u8',
            nextep: ''
          }
        ]
      },
      {
        s: '2',
        id: '90010202',
        ep: '1',
        episodes: [
          {
            id: '90010221',
            t: '4K HEVC/fMP4 Reference',
            s: 'S2',
            ep: '1',
            time: '18m',
            complate: '0',
            ep_desc: 'High-bitrate fMP4 adaptive stream testing seamless quality transitions.',
            stream: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
            nextep: ''
          }
        ]
      }
    ],
    lang: [
      { l: 'English', s: 'eng' },
      { l: 'Spanish', s: 'spa' },
      { l: 'French', s: 'fra' }
    ]
  },
  {
    id: '900103',
    type: 'm',
    title: 'Tears of Steel',
    year: '2012',
    ua: 'U/A 13+',
    match: '95% match',
    runtime: '12m 14s',
    hdsd: 'FHD',
    genre: 'Sci-Fi, Action, Cyberpunk',
    thismovieis: 'Gritty, Cinematic',
    creator: 'Ian Hubert',
    director: 'Ian Hubert',
    writer: 'Ian Hubert',
    cast: 'Derek de Lint, Sergio Hasselbaink, Vanja Rukavina',
    short_cast: 'Derek de Lint, Sergio Hasselbaink',
    d_lang: 'eng',
    desc: 'In a futuristic Amsterdam, a group of warriors and scientists gather at the Oude Kerk to stage a desperate stand against destructive robots.',
    palette: ['#d97706', '#18181b'],
    badge: 'SCI-FI',
    stream: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
    sources: [
      { file: 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8', label: 'Full HD', type: 'application/vnd.apple.mpegurl', default: 'true' }
    ],
    tracks: [
      { kind: 'captions', file: '/api/demo-sub/900103-en.vtt', label: 'English', language: 'en' }
    ],
    lang: [{ l: 'English', s: 'eng' }]
  },
  {
    id: '900104',
    type: 'm',
    title: 'Sintel',
    year: '2010',
    ua: 'U/A 13+',
    match: '96% match',
    runtime: '14m 48s',
    hdsd: 'FHD',
    genre: 'Fantasy, Adventure, Animation',
    thismovieis: 'Emotional, Epic',
    creator: 'Colin Levy',
    director: 'Colin Levy',
    writer: 'Esther Wouda',
    cast: 'Halina Reijn, Thom Hoffman',
    short_cast: 'Halina Reijn, Thom Hoffman',
    d_lang: 'eng',
    desc: 'A lonely young woman travels across harsh lands searching for Scales, a baby dragon she befriended before it was snatched away.',
    palette: ['#991b1b', '#111827'],
    badge: 'FANTASY',
    stream: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
    sources: [
      { file: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8', label: 'Full HD', type: 'application/vnd.apple.mpegurl', default: 'true' }
    ],
    tracks: [
      { kind: 'captions', file: '/api/demo-sub/900104-en.vtt', label: 'English', language: 'en' }
    ],
    lang: [
      { l: 'English', s: 'eng' },
      { l: 'German', s: 'deu' }
    ]
  },
  {
    id: '900105',
    type: 't',
    title: 'Mux Adaptive Chronicles',
    year: '2025',
    ua: 'U/A 16+',
    match: '94% match',
    runtime: '1 Season',
    hdsd: 'HD',
    genre: 'Documentary, Tech, Series',
    thismovieis: 'Fast-Paced, Visual',
    creator: 'Mux Streaming Lab',
    director: '',
    writer: '',
    cast: 'HLS.js, Adaptive Bitrate Engine',
    short_cast: 'HLS.js, Adaptive Engine',
    d_lang: 'eng',
    desc: 'An anthology series built to stress-test multi-quality HLS switching, instant seeking, and episode auto-advance.',
    palette: ['#7c3aed', '#0f172a'],
    badge: 'SERIES',
    seasons: [
      {
        s: '1',
        id: '90010501',
        ep: '2',
        episodes: [
          {
            id: '90010511',
            t: 'Episode 1: Opening Frame',
            s: 'S1',
            ep: '1',
            time: '10m',
            complate: '75',
            ep_desc: 'Adaptive stream startup and initial quality negotiation.',
            stream: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
            nextep: '90010512'
          },
          {
            id: '90010512',
            t: 'Episode 2: Continuity',
            s: 'S1',
            ep: '2',
            time: '12m',
            complate: '0',
            ep_desc: 'Seamless next-episode transition via player message bridge.',
            stream: 'https://bitdash-a.akamaihd.net/content/sintel/hls/playlist.m3u8',
            nextep: ''
          }
        ]
      }
    ],
    lang: [{ l: 'English', s: 'eng' }]
  },
  {
    id: '900106',
    type: 'm',
    title: 'Parkour Motion Lab',
    year: '2023',
    ua: 'U/A 7+',
    match: '91% match',
    runtime: '4m 12s',
    hdsd: 'FHD',
    genre: 'Action, Sports, Short',
    thismovieis: 'High-Energy, Crisp',
    creator: 'Unified Streaming',
    director: 'Unified Lab',
    writer: 'Unified Lab',
    cast: 'Open Sports Demo Cast',
    short_cast: 'Open Sports Demo',
    d_lang: 'eng',
    desc: 'High-motion 60fps urban parkour test sequence designed to showcase smooth HLS playback and crisp frame pacing.',
    palette: ['#059669', '#09090b'],
    badge: '60 FPS',
    stream: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    sources: [
      { file: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8', label: 'Full HD', type: 'application/vnd.apple.mpegurl', default: 'true' }
    ],
    tracks: [
      { kind: 'captions', file: '/api/demo-sub/900106-en.vtt', label: 'English', language: 'en' }
    ],
    lang: [{ l: 'English', s: 'eng' }]
  }
];

function findById(id) {
  const sid = String(id);
  for (const item of TITLES) {
    if (item.id === sid) return { item, episode: null, season: null };
    if (item.seasons) {
      for (const season of item.seasons) {
        if (season.id === sid) return { item, episode: season.episodes[0], season };
        for (const ep of season.episodes) {
          if (ep.id === sid) return { item, episode: ep, season };
        }
      }
    }
  }
  return null;
}

function getHomeCatalog() {
  const toCard = (t) => ({
    id: t.id,
    title: t.title,
    type: t.type,
    year: t.year,
    ua: t.ua,
    hdsd: t.hdsd,
    poster: `/api/poster/${t.id}.svg`,
    backdrop: `/api/backdrop/${t.id}.svg`
  });

  const featured = TITLES[0];
  return {
    source: 'demo',
    featured: {
      ...toCard(featured),
      desc: featured.desc,
      genre: featured.genre,
      runtime: featured.runtime
    },
    rows: [
      {
        title: 'Trending Now on NetMirror',
        items: TITLES.map(toCard)
      },
      {
        title: 'Multi-Audio & Series',
        items: TITLES.filter((t) => t.type === 't' || t.lang.length > 1).map(toCard)
      },
      {
        title: 'Open Cinema & Sci-Fi',
        items: TITLES.filter((t) => t.type === 'm').map(toCard)
      },
      {
        title: 'Animation & Fantasy',
        items: [TITLES[0], TITLES[3], TITLES[2], TITLES[1], TITLES[4], TITLES[5]].map(toCard)
      }
    ]
  };
}

function searchTitles(query) {
  const q = String(query || '').trim().toLowerCase();
  const matches = q
    ? TITLES.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.genre.toLowerCase().includes(q) ||
          t.desc.toLowerCase().includes(q)
      )
    : TITLES;
  return {
    head: 'Movies & TV',
    type: 0,
    searchResult: matches.map((t) => ({
      id: t.id,
      t: t.title,
      type: t.type,
      year: t.year,
      poster: `/api/poster/${t.id}.svg`
    }))
  };
}

function getMiniInfo(id) {
  const found = findById(id);
  const t = found ? found.item : TITLES[0];
  return {
    runtime: t.runtime,
    hdsd: t.hdsd,
    ua: t.ua,
    match: t.match,
    genre: t.genre
  };
}

function getTitleDetails(id) {
  const found = findById(id);
  if (!found) return null;
  const t = found.item;
  const base = {
    status: 'y',
    id: t.id,
    d_lang: t.d_lang,
    ca: 'y',
    title: t.title,
    year: t.year,
    ua: t.ua,
    match: t.match,
    runtime: t.runtime,
    hdsd: t.hdsd,
    type: t.type,
    creator: t.creator,
    director: t.director,
    writer: t.writer,
    short_cast: t.short_cast,
    cast: t.cast,
    genre: t.genre,
    thismovieis: t.thismovieis,
    m_desc: t.desc,
    poster: `/api/poster/${t.id}.svg`,
    backdrop: `/api/backdrop/${t.id}.svg`,
    lang: t.lang,
    suggest: TITLES.filter((other) => other.id !== t.id)
      .slice(0, 6)
      .map((other) => ({
        id: other.id,
        t: other.title,
        year: other.year,
        ua: other.ua,
        runtime: other.runtime,
        desc: other.desc,
        poster: `/api/poster/${other.id}.svg`
      }))
  };

  if (t.type === 't' && t.seasons) {
    base.season = t.seasons.map((s, i) => ({
      s: s.s,
      id: s.id,
      ep: s.ep,
      sele: i === 0 ? ' selected' : ''
    }));
    base.episodes = t.seasons[0].episodes;
  } else {
    base.season = [];
    base.episodes = [];
  }
  return base;
}

function getSeasonEpisodes(seasonId, seriesId) {
  const found = findById(seriesId) || findById(seasonId);
  if (!found || !found.item.seasons) return { episodes: [], d_lang: 'eng', lang: [] };
  const t = found.item;
  const season = t.seasons.find((s) => s.id === String(seasonId)) || t.seasons[0];
  return {
    episodes: season.episodes,
    d_lang: t.d_lang,
    lang: t.lang,
    nextPageShow: '0'
  };
}

function getPlayerMetadata(id) {
  const found = findById(id);
  if (!found) return null;
  const { item, episode, season } = found;
  return {
    id: String(id),
    time: String(Math.floor(Date.now() / 1000)),
    h: `demo::${id}`,
    title: item.title,
    year: item.year,
    ua: item.ua,
    runtime: item.runtime,
    maindesc: item.desc,
    type: item.type,
    series_id: item.id,
    eptitle: episode ? episode.t : '',
    epnum: episode ? episode.ep : '',
    senum: season ? season.s : '',
    epdesc: episode ? episode.ep_desc : '',
    nextep: episode ? episode.nextep || '' : '',
    source: 'demo'
  };
}

function getPlaylist(id) {
  const found = findById(id);
  if (!found) return [];
  const { item, episode } = found;
  const stream = episode ? episode.stream : item.stream;
  const sources = item.sources || [
    {
      file: stream,
      label: 'Full HD',
      type: 'application/vnd.apple.mpegurl',
      default: 'true'
    }
  ];
  return [
    {
      image2: `/api/backdrop/${item.id}.svg`,
      sources: episode
        ? [{ file: stream, label: 'Auto / HD', type: 'application/vnd.apple.mpegurl', default: 'true' }]
        : sources,
      tracks: item.tracks || [
        { kind: 'captions', file: `/api/demo-sub/${item.id}-en.vtt`, label: 'English', language: 'en' }
      ]
    }
  ];
}

function buildDemoVtt(key) {
  const lang = key.includes('-es') ? 'es' : 'en';
  if (lang === 'es') {
    return [
      'WEBVTT',
      '',
      '00:00:01.000 --> 00:00:06.000',
      'NetMirror — Reproducción HLS de demostración',
      '',
      '00:00:06.500 --> 00:00:12.000',
      'Múltiples pistas de audio y subtítulos activos.'
    ].join('\n');
  }
  return [
    'WEBVTT',
    '',
    '00:00:01.000 --> 00:00:06.000',
    'NetMirror Recreation — Open-Source HLS Playback',
    '',
    '00:00:06.500 --> 00:00:12.000',
    'Switch quality, audio tracks, and captions from the player bar.'
  ].join('\n');
}

module.exports = {
  TITLES,
  findById,
  getHomeCatalog,
  searchTitles,
  getMiniInfo,
  getTitleDetails,
  getSeasonEpisodes,
  getPlayerMetadata,
  getPlaylist,
  buildDemoVtt
};

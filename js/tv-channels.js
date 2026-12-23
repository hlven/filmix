// Live TV channels for the «ТБ» section (SPEC-v2.1 section 4).
// Only official, free, live streams on the broadcaster's own YouTube channel.
// Every id was checked on 2026-12-23 (proof and results: D:\FILMIX\tv\REPORT.md).
// Re-check with: python D:\FILMIX\tv\check_channels.py
// Other code only imports CHANNELS and GROUPS.
//
// watch: "embed"   -> plays inside FILMIX via youtube-nocookie embed/live_stream?channel=<id>
// watch: "youtube" -> the channel runs 2+ live streams at once (YouTube then refuses
//                     live_stream?channel= with «Це відео недоступне»), or streams only part of
//                     the day: open https://www.youtube.com/channel/<id>/live in YouTube instead.
// offline: true    -> reserved for a channel that has stopped streaming (none right now).

export const GROUPS = ['Новини', 'Дитячі', 'Культура і пізнавальне', 'Інше'];

/** @type {{id: string, name: string, group: string, youtube_channel_id: string, site: string, watch: 'embed'|'youtube', offline?: boolean}[]} */
export const CHANNELS = [
  // Новини
  { id: 'suspilne-novyny', name: 'Суспільне Новини', group: 'Новини', youtube_channel_id: 'UCPY6gj8G7dqwPxg9KwHrj5Q', site: 'https://suspilne.media/', watch: 'embed' },
  { id: 'rada', name: 'Рада', group: 'Новини', youtube_channel_id: 'UC5V8mErVFOpcQXEb3y9IMZw', site: 'https://tv.rada.gov.ua/', watch: 'embed' },
  { id: '5-kanal', name: '5 канал', group: 'Новини', youtube_channel_id: 'UCkyrSWEcjZKpIwMxiPfOcgg', site: 'https://www.5.ua/', watch: 'embed' },
  { id: 'espreso', name: 'Еспресо', group: 'Новини', youtube_channel_id: 'UCMEiyV8N2J93GdPNltPYM6w', site: 'https://espreso.tv/', watch: 'youtube' },
  { id: 'pryamyi', name: 'Прямий', group: 'Новини', youtube_channel_id: 'UCH9H_b9oJtSHBovh94yB5HA', site: 'https://prm.ua/', watch: 'youtube' },
  { id: '24-kanal', name: '24 Канал', group: 'Новини', youtube_channel_id: 'UCEC4D0dTTJr_EEnEJz15hnQ', site: 'https://24tv.ua/', watch: 'youtube' },
  { id: 'tsn', name: 'ТСН', group: 'Новини', youtube_channel_id: 'UCXoJ8kY9zpLBEz-8saaT3ew', site: 'https://tsn.ua/', watch: 'youtube' },
  { id: 'fakty-ictv', name: 'Факти ICTV', group: 'Новини', youtube_channel_id: 'UCG26bSkEjJc7SqGsxoHNnbA', site: 'https://fakty.com.ua/', watch: 'youtube' },
  { id: 'apostrof-tv', name: 'Апостроф TV', group: 'Новини', youtube_channel_id: 'UC0lnIB2qcArjFJPtq79WGZA', site: 'https://apostrophe.ua/', watch: 'youtube' },
  // Інше
  { id: 'armiia-media', name: 'Армія Медіа', group: 'Інше', youtube_channel_id: 'UCWRZ7gEgbry5FI2-46EX3jA', site: 'https://mod.gov.ua/', watch: 'embed' },
  { id: 'uatv-english', name: 'UATV English', group: 'Інше', youtube_channel_id: 'UCOmfcmDrWs7iJrXx7V5Cnwg', site: 'https://uatv.ua/en/', watch: 'youtube' },
];

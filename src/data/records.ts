export interface MusicRecordDef {
  id: string;
  title: string;
  vibe: string;
  /** Maps cleanly to one of MusicEngine's 24 curated hourly bossa/lounge jazz arrangements! */
  arrangementHour: number;
  icon: string;
  coverColor: string;
}

export const MUSIC_RECORDS: readonly MusicRecordDef[] = [
  { id: 'rec_kk_bossa', title: 'K.K. Snort Bossa', vibe: 'Breezy sunlit acoustic nylon bossa', arrangementHour: 10, icon: '🎵', coverColor: '#7bc9b8' },
  { id: 'rec_biscuit_lounge', title: 'Biscuit Café Lounge', vibe: 'Warm afternoon Rhodes & upright bass', arrangementHour: 14, icon: '☕', coverColor: '#e8b36b' },
  { id: 'rec_sunset_snoot', title: 'Golden Hour Snoot', vibe: 'Mellow twilight flute serenade', arrangementHour: 18, icon: '🌇', coverColor: '#f08b65' },
  { id: 'rec_starlight_waltz', title: 'Starlight Lullaby', vibe: 'Celesta music box under midnight wool skies', arrangementHour: 23, icon: '🌙', coverColor: '#6778ba' },
  { id: 'rec_sakura_breeze', title: 'Sakura Meadow Swing', vibe: 'Cheerful spring whistle & marimba bounce', arrangementHour: 8, icon: '🌸', coverColor: '#f2a6c2' },
  { id: 'rec_zen_rain', title: 'Kyoto Sand Rain', vibe: 'Tranquil meditative chords & gentle groove', arrangementHour: 5, icon: '🪷', coverColor: '#8cb88a' },
  { id: 'rec_cove_samba', title: 'Cove Harbor Samba', vibe: 'Sunny seaside rhythm & brisk guitar comping', arrangementHour: 12, icon: '🏖️', coverColor: '#63a9d8' },
  { id: 'rec_hearth_jazz', title: 'Fireside Velvet Jazz', vibe: 'Late-evening cozy brushed percussion lounge', arrangementHour: 20, icon: '🔥', coverColor: '#c96f53' }
] as const;

export const MUSIC_RECORDS_BY_ID: Record<string, MusicRecordDef> = Object.fromEntries(MUSIC_RECORDS.map((r) => [r.id, r]));

export const PRODUCTION_FORMATS = ['ott_series', 'feature_film', 'ad_commercial', 'short_reels'] as const
export type ProductionFormat = (typeof PRODUCTION_FORMATS)[number]

export type PostMilestoneKey = 'picture_lock' | 'finishing' | 'final_delivery'

export interface FormatPresetDeliverable {
  kind: 'picture_master' | 'textless' | 'audio_mix' | 'music_effects' | 'music_stems' | 'subtitles' | 'trailer' | 'vfx_elements' | 'other'
  name: string
  spec: string
}

export interface PostFormatConfig {
  key: ProductionFormat
  label: string
  unitSingular: string
  unitPlural: string
  defaultUnitKind: 'episode' | 'reel'
  milestones: Record<PostMilestoneKey, string>
  presets: FormatPresetDeliverable[]
}

export const POST_FORMATS: Record<ProductionFormat, PostFormatConfig> = {
  ott_series: {
    key: 'ott_series',
    label: 'OTT / Web Series',
    unitSingular: 'Episode',
    unitPlural: 'Episodes',
    defaultUnitKind: 'episode',
    milestones: {
      picture_lock: 'Picture Lock',
      finishing: 'Finishing',
      final_delivery: 'OTT Delivery',
    },
    presets: [
      { kind: 'picture_master', name: '4K Master', spec: 'UHD 3840x2160 ProRes 422 HQ / IMF' },
      { kind: 'audio_mix', name: '5.1 Final Mix', spec: '24-bit 48kHz -24 LKFS' },
      { kind: 'music_effects', name: 'M&E Track', spec: 'Fully filled Music & Effects stems' },
      { kind: 'subtitles', name: 'English Subtitles', spec: 'Timed IMSC1 / SRT captions' },
      { kind: 'textless', name: 'Textless Elements', spec: 'Clean plates for localized titles' },
    ],
  },
  feature_film: {
    key: 'feature_film',
    label: 'Feature Film',
    unitSingular: 'Reel',
    unitPlural: 'Reels',
    defaultUnitKind: 'reel',
    milestones: {
      picture_lock: 'Picture Lock',
      finishing: 'DI & Final Mix',
      final_delivery: 'Theatrical / DCP',
    },
    presets: [
      { kind: 'picture_master', name: '4K DCP', spec: '24fps DCI XYZ JPEG2000' },
      { kind: 'picture_master', name: 'Censor Cut', spec: 'Board-ready clean screening master' },
      { kind: 'audio_mix', name: 'Atmos / 5.1 Stems', spec: 'Theatrical printmaster & stems' },
      { kind: 'trailer', name: 'Trailer Master', spec: '4K theatrical & digital promo master' },
    ],
  },
  ad_commercial: {
    key: 'ad_commercial',
    label: 'Ad / Commercial',
    unitSingular: 'Master Cut',
    unitPlural: 'Master Cuts',
    defaultUnitKind: 'reel',
    milestones: {
      picture_lock: 'Offline Lock',
      finishing: 'Grade & Sound',
      final_delivery: 'Client Master',
    },
    presets: [
      { kind: 'picture_master', name: '60s Broadcast Master', spec: '16:9 Rec.709 -24 LKFS' },
      { kind: 'picture_master', name: '30s TVC', spec: '16:9 broadcast commercial master' },
      { kind: 'trailer', name: '9:16 Social Cutdown', spec: '1080x1920 vertical social cut' },
      { kind: 'other', name: 'Logo & Supers Pack', spec: 'Textless master + title overlays' },
    ],
  },
  short_reels: {
    key: 'short_reels',
    label: 'Short Film / Reels',
    unitSingular: 'Cut',
    unitPlural: 'Cuts & Reels',
    defaultUnitKind: 'reel',
    milestones: {
      picture_lock: 'Rough Cut',
      finishing: 'Final Polish',
      final_delivery: 'Publish Ready',
    },
    presets: [
      { kind: 'picture_master', name: '4K Master', spec: '4K 16:9 Rec.709 web master' },
      { kind: 'trailer', name: 'Vertical 9:16 Export', spec: '1080x1920 H.264/ProRes reel cut' },
      { kind: 'subtitles', name: 'Captions SRT', spec: 'Burn-in & SRT caption file' },
    ],
  },
}

export const PRODUCTION_FORMAT_OPTIONS = PRODUCTION_FORMATS.map(key => ({
  value: key,
  label: POST_FORMATS[key].label,
  description: `${POST_FORMATS[key].unitPlural} · ${POST_FORMATS[key].milestones.final_delivery}`,
}))

export function normalizeProductionFormat(value?: string | null): ProductionFormat {
  return value && Object.prototype.hasOwnProperty.call(POST_FORMATS, value)
    ? (value as ProductionFormat)
    : 'ott_series'
}

export function getPostFormatMeta(format?: string | null): PostFormatConfig {
  return POST_FORMATS[normalizeProductionFormat(format)]
}

export function formatPostUnitTitle(
  unit: { kind?: string; number: number; title?: string | null },
  format?: string | null,
): string {
  const meta = getPostFormatMeta(format)
  const prefix = meta.key === 'ott_series' && unit.kind === 'reel' ? 'Reel' : meta.unitSingular
  return `${prefix} ${unit.number}${unit.title ? `: ${unit.title}` : ''}`
}

export function getPostMilestoneTitle(milestone: PostMilestoneKey, format?: string | null): string {
  return getPostFormatMeta(format).milestones[milestone]
}

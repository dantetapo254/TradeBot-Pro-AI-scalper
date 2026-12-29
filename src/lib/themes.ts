export type AppThemeId = 'stone' | 'paper' | 'obsidian' | 'ocean';

export interface AppThemeMeta {
  id: AppThemeId;
  label: string;
  description: string;
  isDark: boolean;
  bgMetaColor: string;
  swatches: [string, string, string];
}

export const APP_THEMES: AppThemeMeta[] = [
  {
    id: 'stone',
    label: 'Warm Stone',
    description: 'Light editorial trading desk',
    isDark: false,
    bgMetaColor: '#f2f0ec',
    swatches: ['#f2f0ec', '#15803d', '#1f3338'],
  },
  {
    id: 'paper',
    label: 'Mint Paper',
    description: 'Crisp bright sage & slate',
    isDark: false,
    bgMetaColor: '#eef4f1',
    swatches: ['#eef4f1', '#0f766e', '#0f172a'],
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    description: 'Deep carbon dark mode',
    isDark: true,
    bgMetaColor: '#0b0f17',
    swatches: ['#0b0f17', '#10b981', '#1e293b'],
  },
  {
    id: 'ocean',
    label: 'Slate Ocean',
    description: 'Cool midnight navy dark',
    isDark: true,
    bgMetaColor: '#07111c',
    swatches: ['#07111c', '#38bdf8', '#152538'],
  },
];

export const THEME_MAP: Record<AppThemeId, AppThemeMeta> = Object.fromEntries(
  APP_THEMES.map((t) => [t.id, t])
) as Record<AppThemeId, AppThemeMeta>;

export function normalizeThemeId(raw: string | null | undefined): AppThemeId {
  if (raw === 'light') return 'stone';
  if (raw === 'dark') return 'obsidian';
  if (raw && raw in THEME_MAP) return raw as AppThemeId;
  return 'stone';
}

export function applyThemeToDocument(themeId: AppThemeId): void {
  const meta = THEME_MAP[themeId] ?? THEME_MAP.stone;
  document.documentElement.setAttribute('data-theme', meta.id);
  document.documentElement.classList.toggle('dark', meta.isDark);
  const metaTag = document.querySelector('meta[name="theme-color"]');
  if (metaTag) {
    metaTag.setAttribute('content', meta.bgMetaColor);
  }
}

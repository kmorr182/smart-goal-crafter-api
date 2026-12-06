import { BOARD_SIZE, FREE_POSITION } from './types.ts'
import type { CategoryBadgeType, CategoryKey, ShapeBadgeType } from './types.ts'

export const SHAPE_BADGE_LABELS: Record<ShapeBadgeType, string> = {
  'first-goal-bingo': 'First Goal Bingo',
  'four-corners': 'Four Corners',
  'full-card-blackout': 'Full Card Blackout',
  'vertical-bingo': 'Vertical Bingo',
  'horizontal-bingo': 'Horizontal Bingo',
  'diagonal-bingo': 'Diagonal Bingo',
}

export const CATEGORY_BADGE_MAP: Record<Exclude<CategoryKey, 'uncategorized'>, { type: CategoryBadgeType; label: string }> = {
  health: { type: 'health-hero', label: 'Health Hero' },
  career: { type: 'career-crusher', label: 'Career Crusher' },
  finance: { type: 'finance-phenom', label: 'Finance Phenom' },
  learning: { type: 'learning-legend', label: 'Learning Legend' },
  relationships: { type: 'relationship-rockstar', label: 'Relationship Rockstar' },
  personal: { type: 'personal-pioneer', label: 'Personal Pioneer' },
  spiritual: { type: 'spiritual-sage', label: 'Spiritual Sage' },
  philanthropy: { type: 'philanthropy-pillar', label: 'Pillar of Philanthropy' },
}

export type LineKind = 'vertical-bingo' | 'horizontal-bingo' | 'diagonal-bingo'

export interface StandardLine {
  positions: number[]
  kind: LineKind
}

// Generated from position formulas, not hand-listed.
const COLUMNS: StandardLine[] = [0, 1, 2, 3, 4].map((col) => ({
  positions: [col, col + 5, col + 10, col + 15, col + 20],
  kind: 'vertical-bingo',
}))
const ROWS: StandardLine[] = [0, 1, 2, 3, 4].map((row) => ({
  positions: [row * 5, row * 5 + 1, row * 5 + 2, row * 5 + 3, row * 5 + 4],
  kind: 'horizontal-bingo',
}))
const DIAGONALS: StandardLine[] = [
  { positions: [0, 6, 12, 18, 24], kind: 'diagonal-bingo' },
  { positions: [4, 8, 12, 16, 20], kind: 'diagonal-bingo' },
]

/** The 12 standard bingo lines (rows, columns, diagonals). The only lines eligible for a
 * category badge, and the only source of the three line-shape badges. */
export const STANDARD_LINES: StandardLine[] = [...COLUMNS, ...ROWS, ...DIAGONALS]

export const FOUR_CORNERS: number[] = [0, 4, 20, 24]
export const FULL_CARD: number[] = Array.from({ length: BOARD_SIZE }, (_, i) => i)

export { FREE_POSITION }

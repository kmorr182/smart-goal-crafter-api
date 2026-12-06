// Mirrors smart-goal-crafter's src/types/goal.ts and recommendation.ts. Keep them in sync.
export type CategoryKey =
  | 'health'
  | 'career'
  | 'finance'
  | 'learning'
  | 'relationships'
  | 'personal'
  | 'spiritual'
  | 'philanthropy'
  | 'uncategorized'

export type GoalMetric =
  | { mode: 'quantity'; target: string; unit: string; start: string }
  | { mode: 'milestone'; criterion: string }

export interface GoalDraft {
  idea: string
  category: CategoryKey
  specific: string
  metric: GoalMetric
  confidence: number
  achievableNote: string
  relevant: string
  dueDate: string
}

export interface SupportingGoalIdea {
  title: string
  reason: string
}

export interface GoalRecommendation {
  polishedSentence: string
  supportingGoals: SupportingGoalIdea[]
}

export interface BingoSquare {
  position: number
  label: string
  completed: boolean
  categoryOverride?: CategoryKey | null
  /** The category this square actually shows on screen (override, else auto-detected from the
   * label, else null). Sent by the client since this server has no keyword-detection logic of
   * its own. Used only for category-badge evaluation. */
  effectiveCategory?: CategoryKey | null
}

export const FREE_POSITION = 12
export const BOARD_SIZE = 25

export interface BingoCard {
  id: string
  hasFreeSpace: boolean
  squares: BingoSquare[]
  createdAt: string
}

// Mirrors smart-goal-crafter UI's src/types/badge.ts. Keep them in sync.
export type ShapeBadgeType =
  | 'first-goal-bingo'
  | 'four-corners'
  | 'full-card-blackout'
  | 'vertical-bingo'
  | 'horizontal-bingo'
  | 'diagonal-bingo'

export type CategoryBadgeType =
  | 'health-hero'
  | 'career-crusher'
  | 'finance-phenom'
  | 'learning-legend'
  | 'relationship-rockstar'
  | 'personal-pioneer'
  | 'spiritual-sage'
  | 'philanthropy-pillar'

export type BadgeType = ShapeBadgeType | CategoryBadgeType

export interface Badge {
  badgeId: string
  badgeType: BadgeType
  earnedAt: string
  earnedYear: number
  cardId: string
}

// Mirrors smart-goal-crafter UI's src/types/cardShare.ts. Keep them in sync.
export interface CardShare {
  ownerSub: string
  ownerHandle: string
  recipientSub: string
  recipientHandle: string
  createdAt: string
}
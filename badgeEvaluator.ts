import { CATEGORY_BADGE_MAP, FOUR_CORNERS, FREE_POSITION, FULL_CARD, STANDARD_LINES } from './badgeDefinitions.ts'
import type { BadgeType, BingoCard, BingoSquare, CategoryKey } from './types.ts'

export interface NewlyAwardedBadge {
  badgeType: BadgeType
  cardId: string
}

const LINE_SHAPE_TYPES: BadgeType[] = ['vertical-bingo', 'horizontal-bingo', 'diagonal-bingo']

function squareAt(card: BingoCard, position: number): BingoSquare | undefined {
  return card.squares.find((sq) => sq.position === position)
}

/** A line is complete when every position in it is completed. The free square always counts
 * as completed while `hasFreeSpace` is on, regardless of what's actually stored there. */
function isLineComplete(card: BingoCard, positions: number[]): boolean {
  return positions.every((position) => {
    if (card.hasFreeSpace && position === FREE_POSITION) return true
    return squareAt(card, position)?.completed ?? false
  })
}

function effectiveCategory(square: BingoSquare | undefined): CategoryKey {
  return square?.effectiveCategory ?? 'uncategorized'
}

/** Category-badge rule, with the free-square wildcard: if the free square is part of this line
 * and currently active, only the other 4 squares need to share one non-uncategorized category;
 * otherwise all 5 do. Returns that shared category, or null if the line doesn't qualify. */
function lineCategoryMatch(card: BingoCard, positions: number[]): CategoryKey | null {
  const relevant = card.hasFreeSpace ? positions.filter((p) => p !== FREE_POSITION) : positions
  const categories = relevant.map((position) => effectiveCategory(squareAt(card, position)))
  const [first, ...rest] = categories
  if (first === 'uncategorized') return null
  if (!rest.every((category) => category === first)) return null
  return first
}

/**
 * Compares `oldCard` (the state before this save, or null if there was none) against `newCard`
 * (the incoming, already-validated card) and returns every badge newly earned by this
 * transition. `existingBadgeTypes` is the user's full badge history (types only), used to
 * resolve "First Goal Bingo".
 */
export function detectNewBadges(oldCard: BingoCard | null, newCard: BingoCard, existingBadgeTypes: BadgeType[]): NewlyAwardedBadge[] {
  const awarded: NewlyAwardedBadge[] = []
  let anyNewLineShape = false

  for (const line of STANDARD_LINES) {
    const wasComplete = oldCard ? isLineComplete(oldCard, line.positions) : false
    if (!isLineComplete(newCard, line.positions) || wasComplete) continue

    awarded.push({ badgeType: line.kind, cardId: newCard.id })
    anyNewLineShape = true

    const matchedCategory = lineCategoryMatch(newCard, line.positions)
    if (matchedCategory && matchedCategory !== 'uncategorized') {
      const categoryBadge = CATEGORY_BADGE_MAP[matchedCategory]
      awarded.push({ badgeType: categoryBadge.type, cardId: newCard.id })
    }
  }

  const cornersWereComplete = oldCard ? isLineComplete(oldCard, FOUR_CORNERS) : false
  if (isLineComplete(newCard, FOUR_CORNERS) && !cornersWereComplete) {
    awarded.push({ badgeType: 'four-corners', cardId: newCard.id })
  }

  const blackoutWasComplete = oldCard ? isLineComplete(oldCard, FULL_CARD) : false
  if (isLineComplete(newCard, FULL_CARD) && !blackoutWasComplete) {
    awarded.push({ badgeType: 'full-card-blackout', cardId: newCard.id })
  }

  const hasEverEarnedLineShape = existingBadgeTypes.some((type) => LINE_SHAPE_TYPES.includes(type))
  if (anyNewLineShape && !hasEverEarnedLineShape) {
    awarded.push({ badgeType: 'first-goal-bingo', cardId: newCard.id })
  }

  return awarded
}

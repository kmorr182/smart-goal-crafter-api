import { PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { docClient } from './dynamoClient.ts'
import type { Badge } from './types.ts'

const TABLE_NAME = process.env.DYNAMODB_BADGES_TABLE_NAME ?? 'GoalBadges'

// `earnedAt` alone can collide when several badges are awarded in the same request (stacking),
// so the sort key appends the badge type and a short random suffix. They're still chronologically
// sortable by its ISO-timestamp prefix, but guaranteed unique.
function sortKeyFor(badge: Badge): string {
  const suffix = crypto.randomUUID().slice(0, 8)
  return `${badge.earnedAt}#${badge.badgeType}#${suffix}`
}

export async function putBadges(clientId: string, badges: Badge[]): Promise<void> {
  for (const badge of badges) {
    await docClient.send(
      new PutCommand({
        TableName: TABLE_NAME,
        Item: { clientId, earnedAtSortKey: sortKeyFor(badge), ...badge },
      }),
    )
  }
}

export async function listBadges(clientId: string): Promise<Badge[]> {
  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: 'clientId = :clientId',
      ExpressionAttributeValues: { ':clientId': clientId },
    }),
  )
  return (result.Items ?? []).map((item) => ({
    badgeId: item.badgeId,
    badgeType: item.badgeType,
    earnedAt: item.earnedAt,
    earnedYear: item.earnedYear,
    cardId: item.cardId,
  }))
}

import { DeleteCommand, GetCommand, PutCommand, QueryCommand } from '@aws-sdk/lib-dynamodb'
import { docClient } from './dynamoClient.ts'
import type { CardShare } from './types.ts'

const TABLE_NAME = process.env.DYNAMODB_SHARES_TABLE_NAME ?? 'GoalCardShares'

export async function createShare(ownerSub: string, ownerHandle: string, recipientSub: string, recipientHandle: string): Promise<void> {
  const share: CardShare = { ownerSub, ownerHandle, recipientSub, recipientHandle, createdAt: new Date().toISOString() }
  await docClient.send(
    new PutCommand({ TableName: TABLE_NAME, Item: { pk: `OWNER#${ownerSub}`, sk: `RECIPIENT#${recipientSub}`, ...share } }),
  )
  await docClient.send(
    new PutCommand({ TableName: TABLE_NAME, Item: { pk: `RECIPIENT#${recipientSub}`, sk: `OWNER#${ownerSub}`, ...share } }),
  )
}

export async function deleteShare(ownerSub: string, recipientSub: string): Promise<void> {
  await docClient.send(new DeleteCommand({ TableName: TABLE_NAME, Key: { pk: `OWNER#${ownerSub}`, sk: `RECIPIENT#${recipientSub}` } }))
  await docClient.send(new DeleteCommand({ TableName: TABLE_NAME, Key: { pk: `RECIPIENT#${recipientSub}`, sk: `OWNER#${ownerSub}` } }))
}

function toCardShare(item: Record<string, unknown>): CardShare {
  return {
    ownerSub: item.ownerSub as string,
    ownerHandle: item.ownerHandle as string,
    recipientSub: item.recipientSub as string,
    recipientHandle: item.recipientHandle as string,
    createdAt: item.createdAt as string,
  }
}

export async function listSharesByOwner(ownerSub: string): Promise<CardShare[]> {
  const result = await docClient.send(
    new QueryCommand({ TableName: TABLE_NAME, KeyConditionExpression: 'pk = :pk', ExpressionAttributeValues: { ':pk': `OWNER#${ownerSub}` } }),
  )
  return (result.Items ?? []).map(toCardShare)
}

export async function listSharesByRecipient(recipientSub: string): Promise<CardShare[]> {
  const result = await docClient.send(
    new QueryCommand({
      TableName: TABLE_NAME,
      KeyConditionExpression: 'pk = :pk',
      ExpressionAttributeValues: { ':pk': `RECIPIENT#${recipientSub}` },
    }),
  )
  return (result.Items ?? []).map(toCardShare)
}

export async function getShare(ownerSub: string, recipientSub: string): Promise<CardShare | null> {
  const result = await docClient.send(
    new GetCommand({ TableName: TABLE_NAME, Key: { pk: `OWNER#${ownerSub}`, sk: `RECIPIENT#${recipientSub}` } }),
  )
  return result.Item ? toCardShare(result.Item) : null
}

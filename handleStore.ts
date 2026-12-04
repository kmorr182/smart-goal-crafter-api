import { DeleteCommand, GetCommand, PutCommand } from '@aws-sdk/lib-dynamodb'
import { docClient } from './dynamoClient.ts'

const TABLE_NAME = process.env.DYNAMODB_HANDLES_TABLE_NAME ?? 'GoalUserHandles'

export class HandleTakenError extends Error {}

function handleItem(sub: string, handle: string, handleLower: string) {
  return { sub, handle, handleLower, updatedAt: new Date().toISOString() }
}

export async function getHandleBySub(sub: string): Promise<string | null> {
  const result = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: { pk: `SUB#${sub}`, sk: 'PROFILE' } }))
  return (result.Item?.handle as string | undefined) ?? null
}

async function findSubByHandleLower(handleLower: string): Promise<string | null> {
  const result = await docClient.send(new GetCommand({ TableName: TABLE_NAME, Key: { pk: `HANDLE#${handleLower}`, sk: 'PROFILE' } }))
  return (result.Item?.sub as string | undefined) ?? null
}

export async function findSubByHandle(handle: string): Promise<string | null> {
  return findSubByHandleLower(handle.trim().toLowerCase())
}

export async function setHandle(sub: string, handle: string): Promise<void> {
  const handleLower = handle.trim().toLowerCase()

  const existingOwner = await findSubByHandleLower(handleLower)
  if (existingOwner && existingOwner !== sub) {
    throw new HandleTakenError(`"${handle}" is already taken`)
  }

  const previousHandle = await getHandleBySub(sub)
  const item = handleItem(sub, handle, handleLower)

  await docClient.send(new PutCommand({ TableName: TABLE_NAME, Item: { pk: `HANDLE#${handleLower}`, sk: 'PROFILE', ...item } }))
  await docClient.send(new PutCommand({ TableName: TABLE_NAME, Item: { pk: `SUB#${sub}`, sk: 'PROFILE', ...item } }))

  if (previousHandle && previousHandle.toLowerCase() !== handleLower) {
    await docClient.send(new DeleteCommand({ TableName: TABLE_NAME, Key: { pk: `HANDLE#${previousHandle.toLowerCase()}`, sk: 'PROFILE' } }))
  }
}

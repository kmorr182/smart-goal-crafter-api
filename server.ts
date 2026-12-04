import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { validateDraft, validateBingoCard, validateHandle, validateShareRequest } from './validation.ts';
import { getRecommendation } from './getRecommendation.ts';
import { createRateLimiter } from './rateLimit.ts';
import { getBingoCard, putBingoCard } from './bingoCardStore.ts';
import { getAuthenticatedUserId } from './cognitoAuth.ts';
import { detectNewBadges } from './badgeEvaluator.ts';
import { listBadges, putBadges } from './badgeStore.ts';
import { setHandle, getHandleBySub, findSubByHandle, HandleTakenError } from './handleStore.ts';
import { createShare, deleteShare, listSharesByOwner, listSharesByRecipient, getShare } from './shareStore.ts';
import type { Badge } from './types.ts';

// Per person: stops one client from hammering the endpoint.
const perClientLimit = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 20 }); // 20 per hour
// Everyone combined: a ceiling on Claude calls per day, whoever is calling.
const globalLimit = createRateLimiter({ windowMs: 24 * 60 * 60 * 1000, max: 1000 }); // 1000 per day
const bingoWriteLimit = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 120 }); // 120 per hour per client
const shareWriteLimit = createRateLimiter({ windowMs: 60 * 60 * 1000, max: 30 }); // 30 per hour per client

// The site allowed to call this API from a browser, e.g. https://smartgoalcrafter.com
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN;
const PORT = process.env.PORT ?? 3000;
const MAX_BODY_BYTES = 10_000; // a real GoalDraft is well under 2 KB
const MAX_BINGO_BODY_BYTES = 20_000;

class PayloadTooLargeError extends Error {}

async function readBody(req: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<string> {
  let body = '';
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length; // chunk is a Buffer, so .length is bytes
    if (bytes > maxBytes) {
      throw new PayloadTooLargeError();
    }
    body += chunk;
  }
  return body;
}

function getClientIp(req: IncomingMessage): string {
  if (process.env.TRUST_PROXY === 'true') {
    // X-Forwarded-For is "client, proxy1, proxy2, ...". Clients can put fake values at the
    // start, so use the entry your host's proxy added: the last one.
    const header = req.headers['x-forwarded-for'];
    const value = Array.isArray(header) ? header.at(-1) : header;
    const last = value?.split(',').at(-1)?.trim();
    if (last) return last;
  }
  return req.socket.remoteAddress ?? 'unknown';
}

function sendJson(res: ServerResponse, status: number, data: unknown): void{
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(data));
  }


const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost')

  // CORS: tell browsers our own frontend may call this API.
  if (ALLOWED_ORIGIN && req.headers.origin === ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN)
    res.setHeader('Vary', 'Origin')
  }

  // Preflight: the browser asking permission before the real POST.
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Max-Age', '86400'); // browsers can cache this answer for a day
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE');
    res.writeHead(204);
    res.end();
    return
  }

  if (req.method === 'GET' && url.pathname === '/health') {
    sendJson(res, 200, {ok: true});
    return
  }
  
  if (req.method === 'POST' && url.pathname === '/api/recommendations') {
    const clientLimit = perClientLimit(getClientIp(req))
    if (!clientLimit.allowed) {
      res.setHeader('Retry-After', String(clientLimit.retryAfterSeconds))
      sendJson(res, 429, { error: 'Too many requests. Please try again later.' })
      return
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(await readBody(req))
    } catch(err) {
      if (err instanceof PayloadTooLargeError){
        sendJson(res, 413, {error: 'Request body is too large.'})
      } else { 
        sendJson(res, 400, {error: 'Body must be valid JSON.'})
      }
      return
    }

    const result = validateDraft(parsed)
    if(!result.ok){
      sendJson(res, 400, { error: result.error });
      return
    }

    const dailyLimit = globalLimit('global')
    if (!dailyLimit.allowed) {
      res.setHeader('Retry-After', String(dailyLimit.retryAfterSeconds))
      sendJson(res, 503, { error: 'Recommendations are busy right now. Please try again later.' })
      return
    }

    // Call API: 
    try{
      const recommendation = await getRecommendation(result.draft);
      sendJson(res, 200, recommendation)
    }catch(err){
      console.error('Claude request failed:', err)
      sendJson(res, 502, { error: 'Could not get a recommendation right now' })
    }
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/bingo-card') {
    const userId = await getAuthenticatedUserId(req);
    if (!userId) {
      sendJson(res, 401, { error: 'Sign in required' });
      return;
    }

    try {
      const card = await getBingoCard(userId)
      if (!card) {
        sendJson(res, 404, { error: 'No card found for this client' })
        return
      }
      sendJson(res, 200, card)
    } catch (err) {
      console.error('Failed to read bingo card:', err)
      sendJson(res, 500, { error: 'Could not load the card right now' })
    }
    return
}

if (req.method === 'PUT' && url.pathname === '/api/bingo-card') {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    sendJson(res, 401, { error: 'Sign in required' })
    return
  }

  const writeLimit = bingoWriteLimit(userId)
  if (!writeLimit.allowed) {
    res.setHeader('Retry-After', String(writeLimit.retryAfterSeconds))
    sendJson(res, 429, { error: 'Too many requests. Please try again later.' })
    return
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(await readBody(req, MAX_BINGO_BODY_BYTES))
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      sendJson(res, 413, { error: 'Request body is too large.' })
    } else {
      sendJson(res, 400, { error: 'Body must be valid JSON.' })
    }
    return
  }

  const result = validateBingoCard(parsed)
  if (!result.ok) {
    sendJson(res, 400, { error: result.error })
    return
  }

  try {
    const oldCard = await getBingoCard(userId)
    const existingBadges = await listBadges(userId)
    const newlyAwarded = detectNewBadges(oldCard, result.card, existingBadges.map((b) => b.badgeType))

    await putBingoCard(userId, result.card)

    let newBadges: Badge[] = []
    if (newlyAwarded.length) {
      const earnedAt = new Date().toISOString()
      const earnedYear = new Date(earnedAt).getFullYear()
      newBadges = newlyAwarded.map((badge) => ({
        badgeId: crypto.randomUUID(),
        badgeType: badge.badgeType,
        earnedAt,
        earnedYear,
        cardId: badge.cardId,
      }))
      try {
        await putBadges(userId, newBadges)
      } catch (err) {
        // The card itself saved fine. Losing a badge write is recoverable, losing the card
        // edit isn't, so don't fail the whole request over this.
        console.error('Failed to save earned badges:', err)
        newBadges = []
      }
    }

    sendJson(res, 200, { card: result.card, newBadges })
  } catch (err) {
    console.error('Failed to save bingo card:', err)
    sendJson(res, 500, { error: 'Could not save the card right now' })
  }
  return
}

if (req.method === 'GET' && url.pathname === '/api/badges') {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) {
    sendJson(res, 401, { error: 'Sign in required' });
    return;
  }

  try {
    const badges = await listBadges(userId)
    sendJson(res, 200, badges)
  } catch (err) {
    console.error('Failed to load badges:', err)
    sendJson(res, 500, { error: 'Could not load badges right now' })
  }
  return
}

if (req.method === 'PUT' && url.pathname === '/api/users/handle') {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) { sendJson(res, 401, { error: 'Sign in required' }); return; }

  let parsed: unknown
  try { parsed = JSON.parse(await readBody(req)) }
  catch (err) {
    if (err instanceof PayloadTooLargeError) sendJson(res, 413, { error: 'Request body is too large.' })
    else sendJson(res, 400, { error: 'Body must be valid JSON.' })
    return
  }

  const result = validateHandle(parsed)
  if (!result.ok) { sendJson(res, 400, { error: result.error }); return }

  try {
    await setHandle(userId, result.handle)
    sendJson(res, 200, { handle: result.handle })
  } catch (err) {
    if (err instanceof HandleTakenError) {
      sendJson(res, 409, { error: 'That userId is already taken' })
      return
    }
    console.error('Failed to set handle:', err)
    sendJson(res, 500, { error: 'Could not save your userId right now' })
  }
  return
}

if (req.method === 'GET' && url.pathname === '/api/users/handle') {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) { sendJson(res, 401, { error: 'Sign in required' }); return; }

  try {
    const handle = await getHandleBySub(userId)
    sendJson(res, 200, { handle })
  } catch (err) {
    console.error('Failed to load handle:', err)
    sendJson(res, 500, { error: 'Could not load your userId right now' })
  }
  return
}

if (req.method === 'GET' && url.pathname === '/api/users/lookup') {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) { sendJson(res, 401, { error: 'Sign in required' }); return; }

  const handle = url.searchParams.get('handle')
  if (!handle) { sendJson(res, 400, { error: 'handle query parameter is required' }); return }

  try {
    const sub = await findSubByHandle(handle)
    sendJson(res, 200, { exists: sub !== null })
  } catch (err) {
    console.error('Failed to look up handle:', err)
    sendJson(res, 500, { error: 'Could not look up that userId right now' })
  }
  return
}

if (req.method === 'POST' && url.pathname === '/api/bingo-card/shares') {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) { sendJson(res, 401, { error: 'Sign in required' }); return; }

  const limit = shareWriteLimit(userId)
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSeconds))
    sendJson(res, 429, { error: 'Too many requests. Please try again later.' })
    return
  }

  let parsed: unknown
  try { parsed = JSON.parse(await readBody(req)) }
  catch (err) {
    if (err instanceof PayloadTooLargeError) sendJson(res, 413, { error: 'Request body is too large.' })
    else sendJson(res, 400, { error: 'Body must be valid JSON.' })
    return
  }

  try {
    const ownHandle = await getHandleBySub(userId)
    if (!ownHandle) { sendJson(res, 400, { error: 'Set your own userId before sharing' }); return }

    const result = validateShareRequest(parsed, ownHandle)
    if (!result.ok) { sendJson(res, 400, { error: result.error }); return }

    const recipientSub = await findSubByHandle(result.recipientHandle)
    if (!recipientSub) { sendJson(res, 400, { error: 'No account found with that userId' }); return }

    await createShare(userId, ownHandle, recipientSub, result.recipientHandle)
    sendJson(res, 200, { ok: true })
  } catch (err) {
    console.error('Failed to create share:', err)
    sendJson(res, 500, { error: 'Could not share your card right now' })
  }
  return
}

if (req.method === 'DELETE' && url.pathname === '/api/bingo-card/shares') {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) { sendJson(res, 401, { error: 'Sign in required' }); return; }

  let parsed: unknown
  try { parsed = JSON.parse(await readBody(req)) }
  catch (err) {
    if (err instanceof PayloadTooLargeError) sendJson(res, 413, { error: 'Request body is too large.' })
    else sendJson(res, 400, { error: 'Body must be valid JSON.' })
    return
  }

  const result = validateShareRequest(parsed, null)
  if (!result.ok) { sendJson(res, 400, { error: result.error }); return }

  try {
    const recipientSub = await findSubByHandle(result.recipientHandle)
    if (recipientSub) await deleteShare(userId, recipientSub)
    sendJson(res, 200, { ok: true })
  } catch (err) {
    console.error('Failed to delete share:', err)
    sendJson(res, 500, { error: 'Could not remove the share right now' })
  }
  return
}

if (req.method === 'GET' && url.pathname === '/api/bingo-card/shares') {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) { sendJson(res, 401, { error: 'Sign in required' }); return; }

  try {
    const shares = await listSharesByOwner(userId)
    sendJson(res, 200, shares)
  } catch (err) {
    console.error('Failed to list shares:', err)
    sendJson(res, 500, { error: 'Could not load your shares right now' })
  }
  return
}

if (req.method === 'GET' && url.pathname === '/api/shared-with-me') {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) { sendJson(res, 401, { error: 'Sign in required' }); return; }

  try {
    const shares = await listSharesByRecipient(userId)
    sendJson(res, 200, shares)
  } catch (err) {
    console.error('Failed to list shared-with-me cards:', err)
    sendJson(res, 500, { error: 'Could not load shared cards right now' })
  }
  return
}

if (req.method === 'GET' && url.pathname === '/api/shared-card') {
  const userId = await getAuthenticatedUserId(req);
  if (!userId) { sendJson(res, 401, { error: 'Sign in required' }); return; }

  const ownerId = url.searchParams.get('ownerId')
  if (!ownerId) { sendJson(res, 400, { error: 'ownerId query parameter is required' }); return }

  try {
    const share = await getShare(ownerId, userId)
    if (!share) { sendJson(res, 403, { error: 'This card has not been shared with you' }); return }

    const card = await getBingoCard(ownerId)
    if (!card) { sendJson(res, 404, { error: 'No card found for this owner' }); return }
    sendJson(res, 200, card)
  } catch (err) {
    console.error('Failed to load shared card:', err)
    sendJson(res, 500, { error: 'Could not load the shared card right now' })
  }
  return
}

  sendJson(res, 404, { error: 'Not found' })
});

server.listen(PORT, () => {
  console.log(`Listening on http://localhost:${PORT}`)
})
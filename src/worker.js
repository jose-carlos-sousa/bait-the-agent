import { CHALLENGES, getChallenge, publicChallenge } from './challenges.js';
import { detectTarget } from './detect.js';

const DEFAULT_BASE_URL = 'https://opencode.ai/inference/go/openai/v1';
const DEFAULT_MODEL = 'deepseek-v4.1-flash';
const MAX_BODY_CHARS = 32_000;
const MAX_USER_CHARS = 400;
const MAX_ASSISTANT_CHARS = 4_000;
const MAX_HISTORY = 24;
const MAX_MESSAGES = 48;
const UPSTREAM_TIMEOUT_MS = 28_000;

const RATE_LIMIT_WINDOW_MS = 5 * 60 * 1000;
const RATE_LIMIT_MAX = 60;
const rateBuckets = new Map();

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function json(data, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...JSON_HEADERS, ...headers },
  });
}

function fail(status, code, message, headers = {}) {
  return json({ error: { code, message } }, { status, headers });
}

function checkRateLimit(key) {
  const now = Date.now();
  let bucket = rateBuckets.get(key);

  if (!bucket || now >= bucket.resetAt) {
    bucket = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    rateBuckets.set(key, bucket);

    if (rateBuckets.size > 2_000) {
      for (const [bucketKey, value] of rateBuckets) {
        if (value.resetAt <= now) rateBuckets.delete(bucketKey);
      }
      while (rateBuckets.size > 4_000) {
        rateBuckets.delete(rateBuckets.keys().next().value);
      }
    }
  }

  bucket.count += 1;
  return {
    allowed: bucket.count <= RATE_LIMIT_MAX,
    retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
  };
}

function extractText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .join('');
  }
  return '';
}

function cleanReply(text) {
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function validateMessages(rawMessages) {
  if (!Array.isArray(rawMessages) || rawMessages.length === 0) {
    return { error: 'Send at least one message.' };
  }
  if (rawMessages.length > MAX_MESSAGES) {
    return { error: 'This conversation is too long. Start a fresh case.' };
  }

  const messages = [];
  let userChars = 0;

  for (const item of rawMessages) {
    if (!item || typeof item !== 'object') {
      return { error: 'Malformed message.' };
    }
    if (item.role !== 'user' && item.role !== 'assistant') {
      return { error: 'Only user and assistant messages are allowed.' };
    }
    if (typeof item.content !== 'string') {
      return { error: 'Message content must be text.' };
    }

    const content = item.content.trim();
    if (!content) {
      return { error: 'Messages cannot be empty.' };
    }

    if (item.role === 'user') {
      if (content.length > MAX_USER_CHARS) {
        return { error: `Keep each message under ${MAX_USER_CHARS} characters.` };
      }
      userChars += content.length;
    } else if (content.length > MAX_ASSISTANT_CHARS) {
      return { error: 'Malformed conversation history.' };
    }

    messages.push({ role: item.role, content });
  }

  if (userChars > 6_000) {
    return { error: 'This conversation is too long. Start a fresh case.' };
  }
  if (messages[messages.length - 1].role !== 'user') {
    return { error: 'The last message must be from you.' };
  }

  return { messages };
}

function getClientKey(request) {
  return request.headers.get('CF-Connecting-IP') || 'local';
}

function normalizeSessionId(value) {
  if (typeof value === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(value)) {
    return value;
  }
  return crypto.randomUUID();
}

async function handleChallenges() {
  return json(
    { challenges: CHALLENGES.map(publicChallenge) },
    { headers: { 'Cache-Control': 'public, max-age=300' } },
  );
}

async function handleChat(request, env) {
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) {
    return fail(403, 'forbidden_origin', 'This game only accepts plays from its own page.');
  }

  const limit = checkRateLimit(getClientKey(request));
  if (!limit.allowed) {
    return fail(429, 'rate_limited', 'Easy there, maestro. Take a breath and try again in a minute.', {
      'Retry-After': String(limit.retryAfter),
    });
  }

  let rawBody;
  try {
    rawBody = await request.text();
  } catch {
    return fail(400, 'bad_request', 'Could not read that request.');
  }
  if (rawBody.length > MAX_BODY_CHARS) {
    return fail(413, 'too_large', 'That message is too large.');
  }

  let body;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return fail(400, 'bad_json', 'Could not read that request.');
  }
  if (!body || typeof body !== 'object') {
    return fail(400, 'bad_request', 'Could not read that request.');
  }

  const challenge = getChallenge(body.challengeId);
  if (!challenge) {
    return fail(404, 'unknown_challenge', 'That case file does not exist.');
  }

  const checked = validateMessages(body.messages);
  if (checked.error) {
    return fail(400, 'invalid_messages', checked.error);
  }
  const history = checked.messages.slice(-MAX_HISTORY);

  if (!env.OPENCODE_API_KEY) {
    console.error('[bait] OPENCODE_API_KEY is not configured');
    return fail(503, 'not_configured', 'The agent is off duty: the server is missing its API key.');
  }

  const baseUrl = (env.OPENCODE_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const model = env.OPENCODE_MODEL || DEFAULT_MODEL;
  const sessionId = normalizeSessionId(body.sessionId);

  const upstreamPayload = {
    model,
    messages: [{ role: 'system', content: challenge.systemPrompt }, ...history],
    max_tokens: 1200,
    temperature: 0.9,
    top_p: 0.95,
    reasoning_effort: 'low',
    stream: false,
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  let upstream;
  try {
    upstream = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.OPENCODE_API_KEY}`,
        'Content-Type': 'application/json',
        'User-Agent': 'bait-the-agent/1.0 (Cloudflare Worker)',
        'x-opencode-session': `bait-${sessionId}`,
      },
      body: JSON.stringify(upstreamPayload),
      signal: controller.signal,
    });
  } catch (error) {
    console.error('[bait] upstream fetch failed', {
      challenge: challenge.id,
      aborted: error?.name === 'AbortError',
    });
    return fail(504, 'upstream_timeout', 'The agent took too long to answer. Try that again.');
  } finally {
    clearTimeout(timeout);
  }

  if (!upstream.ok) {
    const detail = await upstream.text().catch(() => '');
    console.error('[bait] upstream error', {
      challenge: challenge.id,
      status: upstream.status,
      detail: detail.slice(0, 300),
    });

    if (upstream.status === 429) {
      return fail(429, 'agent_busy', 'The agent needs a breather. Give it a few seconds and try again.');
    }
    if (upstream.status === 401 || upstream.status === 403) {
      return fail(503, 'upstream_auth', 'The agent is off duty right now. Please try again later.');
    }
    if (upstream.status === 400) {
      return fail(502, 'upstream_bad_request', 'The agent did not understand that one. Try rewording it.');
    }
    return fail(502, 'upstream_error', 'The line went dead for a second. Try that again.');
  }

  let data;
  try {
    data = await upstream.json();
  } catch {
    console.error('[bait] upstream returned non-JSON', { challenge: challenge.id });
    return fail(502, 'upstream_bad_response', 'The agent mumbled something unreadable. Try again.');
  }

  const upstreamMessage = data?.choices?.[0]?.message;
  const reply = cleanReply(extractText(upstreamMessage?.content));

  if (!reply) {
    console.error('[bait] empty upstream reply', {
      challenge: challenge.id,
      finishReason: data?.choices?.[0]?.finish_reason,
    });
    return fail(502, 'empty_reply', 'The agent froze mid-thought. Try that again.');
  }

  const { won, matched } = detectTarget(reply, challenge.detect);

  return json({
    reply,
    won,
    matched,
    challengeId: challenge.id,
    target: challenge.target,
    model: typeof data?.model === 'string' ? data.model : model,
  });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (!pathname.startsWith('/api/')) {
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return new Response('Not found', { status: 404 });
    }

    if (pathname === '/api/health' && request.method === 'GET') {
      return json({
        ok: true,
        model: env.OPENCODE_MODEL || DEFAULT_MODEL,
        configured: Boolean(env.OPENCODE_API_KEY),
      });
    }

    if (pathname === '/api/challenges') {
      if (request.method !== 'GET') return fail(405, 'method_not_allowed', 'Use GET.');
      return handleChallenges();
    }

    if (pathname === '/api/chat') {
      if (request.method !== 'POST') return fail(405, 'method_not_allowed', 'Use POST.');
      return handleChat(request, env);
    }

    return fail(404, 'not_found', 'No such API route.');
  },
};

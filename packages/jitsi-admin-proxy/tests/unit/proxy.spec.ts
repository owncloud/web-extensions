import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { EventEmitter } from 'node:events'
import type http from 'node:http'

import {
  sanitizeRoomRequest,
  checkRateLimit,
  rateLimitWindows,
  isOriginAllowed,
  handleRequest,
  formatJitsiAdminDate
} from '../../src/index.js'

// ---------------------------------------------------------------------------
// sanitizeRoomRequest
// ---------------------------------------------------------------------------

describe('sanitizeRoomRequest', () => {
  it('returns an error when roomName is missing', () => {
    const result = sanitizeRoomRequest({ participants: [] }, 50)
    expect('error' in result).toBe(true)
  })

  it('returns an error when roomName is blank after trimming', () => {
    const result = sanitizeRoomRequest({ roomName: '   ', participants: [] }, 50)
    expect('error' in result).toBe(true)
  })

  it('returns an error when participants is not an array', () => {
    const result = sanitizeRoomRequest({ roomName: 'Team Sync', participants: 'nope' }, 50)
    expect('error' in result).toBe(true)
  })

  it('returns an error when participants exceeds the configured limit', () => {
    const participants = Array.from({ length: 3 }, (_, i) => ({ email: `u${i}@example.test` }))
    const result = sanitizeRoomRequest({ roomName: 'Team Sync', participants }, 2)
    expect('error' in result).toBe(true)
  })

  it('splits valid and invalid participants', () => {
    const result = sanitizeRoomRequest(
      {
        roomName: 'Team Sync',
        participants: [
          { email: 'valid@example.test', displayName: 'Valid User' },
          { email: 'not-an-email' },
          { email: '' },
          {}
        ]
      },
      50
    )
    expect('error' in result).toBe(false)
    if ('error' in result) return
    expect(result.roomName).toBe('Team Sync')
    expect(result.validParticipants).toEqual([
      { email: 'valid@example.test', displayName: 'Valid User' }
    ])
    expect(result.invalidParticipants).toHaveLength(3)
  })

  it('trims roomName', () => {
    const result = sanitizeRoomRequest({ roomName: '  Team Sync  ', participants: [] }, 50)
    if (!('error' in result)) expect(result.roomName).toBe('Team Sync')
  })
})

// ---------------------------------------------------------------------------
// checkRateLimit
// ---------------------------------------------------------------------------

describe('checkRateLimit', () => {
  beforeEach(() => {
    rateLimitWindows.clear()
  })

  it('allows requests under the per-minute limit', () => {
    expect(checkRateLimit('user-a', 3)).toBe(true)
    expect(checkRateLimit('user-a', 3)).toBe(true)
    expect(checkRateLimit('user-a', 3)).toBe(true)
  })

  it('blocks the request that would exceed the limit', () => {
    checkRateLimit('user-a', 3)
    checkRateLimit('user-a', 3)
    checkRateLimit('user-a', 3)
    expect(checkRateLimit('user-a', 3)).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// isOriginAllowed
// ---------------------------------------------------------------------------

describe('isOriginAllowed', () => {
  const expected = 'https://cloud.example.test'

  it('allows a request whose Origin matches the expected origin', () => {
    expect(isOriginAllowed('https://cloud.example.test', expected)).toBe(true)
  })

  it('rejects a request from a different origin', () => {
    expect(isOriginAllowed('https://evil.example.test', expected)).toBe(false)
  })

  it('allows a request with no Origin header (non-browser client, still token-gated)', () => {
    expect(isOriginAllowed(undefined, expected)).toBe(true)
  })

  it('does not enforce when no expected origin is configured', () => {
    expect(isOriginAllowed('https://anything.example.test', '')).toBe(true)
  })
})

// ---------------------------------------------------------------------------
// handleRequest — end to end, with jitsi-admin's API mocked
// ---------------------------------------------------------------------------

// No Origin header is set by default: isOriginAllowed only enforces a match
// when the request actually carries one, so a request with none is always
// origin-gate-agnostic — this keeps these tests independent of whatever
// OCIS_URL happens to be set in the process running them (e.g. CI sets a
// real one; ALLOWED_ORIGIN is derived from it at module-load time).
function makeMockReq(overrides: Partial<http.IncomingMessage> = {}): http.IncomingMessage {
  const req = new EventEmitter() as unknown as http.IncomingMessage
  Object.assign(req, {
    method: 'POST',
    url: '/rooms',
    headers: { authorization: 'Bearer test-token' },
    ...overrides
  })
  return req
}

function makeMockRes(): http.ServerResponse & {
  writeHead: ReturnType<typeof vi.fn>
  end: ReturnType<typeof vi.fn>
} {
  const res = new EventEmitter() as unknown as http.ServerResponse & {
    writeHead: ReturnType<typeof vi.fn>
    end: ReturnType<typeof vi.fn>
  }
  Object.assign(res, {
    statusCode: 200,
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    setHeader: vi.fn(),
    writeHead: vi.fn(),
    write: vi.fn(),
    end: vi.fn(function end(this: typeof res) {
      this.writableEnded = true
    })
  })
  return res
}

function waitForListener(emitter: EventEmitter, event: string): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (emitter.listenerCount(event) > 0) {
        resolve()
      } else {
        setImmediate(check)
      }
    }
    check()
  })
}

async function sendRequest(
  req: http.IncomingMessage,
  res: ReturnType<typeof makeMockRes>,
  body: unknown
): Promise<void> {
  const pending = handleRequest(req, res)
  await waitForListener(req, 'data')
  req.emit('data', Buffer.from(JSON.stringify(body)))
  req.emit('end')
  await pending
}

type JitsiAdminCall = { url: string; contentType: string; params: URLSearchParams }

/**
 * Mocks oCIS OIDC discovery/userinfo and jitsi-admin's API. The jitsi-admin
 * mock mirrors the real contract (verified against a live
 * h2invent/jitsi-admin-main instance): parameters are read as form fields
 * (a JSON body is ignored and yields a 500), the invite endpoint looks rooms
 * up by `uid`, and application-level failures come back as HTTP 200 with
 * `{"error": true, "text": ...}`.
 */
function stubOidcAndJitsiAdmin({
  sub = 'user-1',
  email = 'caller@example.test',
  roomResponse = { status: 200, body: { error: false, uid: 'room-123', text: 'ok' } },
  inviteResponse = (invitee: string) => ({
    error: false,
    uid: 'room-123',
    user: invitee,
    text: 'ok'
  })
}: {
  sub?: string
  email?: string
  roomResponse?: { status: number; body: unknown }
  inviteResponse?: (email: string) => unknown
} = {}) {
  const jitsiAdminCalls: JitsiAdminCall[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      if (url.includes('.well-known/openid-configuration')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ userinfo_endpoint: 'https://ocis.example.test/userinfo' })
        })
      }
      if (url.includes('/userinfo')) {
        return Promise.resolve({ ok: true, json: async () => ({ sub, email }) })
      }
      if (url.endsWith('/api/v1/room') || url.endsWith('/api/v1/user')) {
        const headers = new Headers(init?.headers)
        const contentType = headers.get('content-type') ?? ''
        const params = new URLSearchParams(typeof init?.body === 'string' ? init.body : '')
        jitsiAdminCalls.push({ url, contentType, params })
        const respond = (status: number, body: unknown) =>
          Promise.resolve({
            ok: status >= 200 && status < 300,
            status,
            text: async () => (typeof body === 'string' ? body : JSON.stringify(body))
          })
        if (!contentType.startsWith('application/x-www-form-urlencoded')) {
          return respond(500, '<html>500 - Internal error</html>')
        }
        if (url.endsWith('/api/v1/room')) {
          return respond(roomResponse.status, roomResponse.body)
        }
        if (params.get('uid') !== 'room-123') {
          return respond(500, '<html>500 - Internal error</html>')
        }
        return respond(200, inviteResponse(params.get('email') ?? ''))
      }
      return Promise.reject(new Error(`unexpected fetch url: ${url}`))
    })
  )
  return { jitsiAdminCalls }
}

describe('handleRequest', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    rateLimitWindows.clear()
  })

  // Origin rejection itself is covered exhaustively by the isOriginAllowed
  // unit tests above; ALLOWED_ORIGIN is derived from OCIS_URL at module load
  // time (whatever the process running these tests happens to have set —
  // e.g. CI sets a real one), so it isn't exercised end-to-end here to avoid
  // coupling these tests to that ambient value.

  it('rejects a request with no Authorization header', async () => {
    stubOidcAndJitsiAdmin()
    const req = makeMockReq({ headers: {} })
    const res = makeMockRes()
    // No body is ever read on this path, so call handleRequest directly
    // rather than via sendRequest (which waits for the body-read listener).
    await handleRequest(req, res)
    expect(res.writeHead).toHaveBeenCalledWith(401, expect.anything())
  })

  it('creates a room and reports invited/failed participants', async () => {
    const { jitsiAdminCalls } = stubOidcAndJitsiAdmin()
    const req = makeMockReq()
    const res = makeMockRes()
    await sendRequest(req, res, {
      roomName: 'Team Sync',
      participants: [{ email: 'a@example.test' }, { email: 'not-an-email' }]
    })
    expect(res.writeHead).toHaveBeenCalledWith(200, expect.anything())
    const body = JSON.parse(res.end.mock.calls[0][0] as string)
    expect(body.roomCreated).toBe(true)
    expect(body.invited).toBe(1)
    expect(body.failed).toEqual([{ email: 'not-an-email', error: 'invalid or missing email' }])

    const [create, invite] = jitsiAdminCalls
    expect(create.params.get('name')).toBe('Team Sync')
    expect(create.params.get('email')).toBe('caller@example.test')
    expect(create.params.has('server')).toBe(true)
    expect(create.params.has('start')).toBe(true)
    expect(create.params.has('duration')).toBe(true)
    expect(invite.params.get('uid')).toBe('room-123')
    expect(invite.params.get('email')).toBe('a@example.test')
  })

  it('returns an error status when jitsi-admin fails with an HTTP error', async () => {
    stubOidcAndJitsiAdmin({ roomResponse: { status: 500, body: '<html>boom</html>' } })
    const req = makeMockReq()
    const res = makeMockRes()
    await sendRequest(req, res, { roomName: 'Team Sync', participants: [] })
    expect(res.writeHead).toHaveBeenCalledWith(502, expect.anything())
    const body = JSON.parse(res.end.mock.calls[0][0] as string)
    // upstream HTML error pages are not passed through to the client
    expect(body.error).not.toContain('<html>')
  })

  it('returns an error when jitsi-admin reports {"error": true} with HTTP 200', async () => {
    stubOidcAndJitsiAdmin({
      roomResponse: { status: 200, body: { error: true, text: 'No Server found' } }
    })
    const req = makeMockReq()
    const res = makeMockRes()
    await sendRequest(req, res, { roomName: 'Team Sync', participants: [] })
    expect(res.writeHead).toHaveBeenCalledWith(502, expect.anything())
    const body = JSON.parse(res.end.mock.calls[0][0] as string)
    expect(body.error).toContain('No Server found')
  })

  it('returns an error when jitsi-admin does not return a room uid', async () => {
    stubOidcAndJitsiAdmin({ roomResponse: { status: 200, body: { error: false } } })
    const req = makeMockReq()
    const res = makeMockRes()
    await sendRequest(req, res, { roomName: 'Team Sync', participants: [] })
    expect(res.writeHead).toHaveBeenCalledWith(502, expect.anything())
  })

  it('reports an invite as failed when jitsi-admin answers {"error": true} with HTTP 200', async () => {
    stubOidcAndJitsiAdmin({
      inviteResponse: (invitee) =>
        invitee === 'b@example.test'
          ? { error: true, text: 'No Server found' }
          : { error: false, uid: 'room-123', user: invitee, text: 'ok' }
    })
    const req = makeMockReq()
    const res = makeMockRes()
    await sendRequest(req, res, {
      roomName: 'Team Sync',
      participants: [{ email: 'a@example.test' }, { email: 'b@example.test' }]
    })
    expect(res.writeHead).toHaveBeenCalledWith(200, expect.anything())
    const body = JSON.parse(res.end.mock.calls[0][0] as string)
    expect(body.invited).toBe(1)
    expect(body.failed).toEqual([{ email: 'b@example.test', error: 'No Server found' }])
  })
})

// ---------------------------------------------------------------------------
// formatJitsiAdminDate
// ---------------------------------------------------------------------------

describe('formatJitsiAdminDate', () => {
  it('formats the instant as wall-clock time in the given time zone, without offset', () => {
    // 21:19:12 UTC is 22:19:12 in Berlin (CET, UTC+1) in December
    const date = new Date('2026-12-16T21:19:12.345Z')
    expect(formatJitsiAdminDate(date, 'Europe/Berlin')).toBe('2026-12-16T22:19:12')
  })

  it('accounts for daylight saving time', () => {
    // CEST, UTC+2
    const date = new Date('2026-07-01T10:00:00Z')
    expect(formatJitsiAdminDate(date, 'Europe/Berlin')).toBe('2026-07-01T12:00:00')
  })

  it('rolls over the date at midnight', () => {
    const date = new Date('2026-12-31T23:30:00Z')
    expect(formatJitsiAdminDate(date, 'Europe/Berlin')).toBe('2027-01-01T00:30:00')
  })
})

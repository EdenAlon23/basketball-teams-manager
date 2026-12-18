import { describe, expect, it } from 'vitest'
import { displayNameError, parseInviteToken } from '../src/utils/accountValidation'

const code = 'Ab3_-xYz0123456789abcdefghijklmnopqrstuvwxy'

describe('invite codes', () => {
  it('reads the code from a full link, a link with spaces, or the bare code', () => {
    expect(parseInviteToken(`https://basketball-teams-manager.vercel.app/#/join/${code}`)).toBe(code)
    expect(parseInviteToken(`  hoops.app/#/join/${code}  `)).toBe(code)
    expect(parseInviteToken(code)).toBe(code)
  })

  it('rejects text that is not a code', () => {
    expect(parseInviteToken('')).toBeNull()
    expect(parseInviteToken('שלום')).toBeNull()
    expect(parseInviteToken('short')).toBeNull()
  })

  it('needs a name of 2-40 characters', () => {
    expect(displayNameError(' י ')).not.toBeNull()
    expect(displayNameError('יוסי')).toBeNull()
  })
})

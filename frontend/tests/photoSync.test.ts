import { describe, expect, it } from 'vitest'
import { photoChanges, photoFingerprint } from '../src/store/useAccount'

const a = 'data:image/jpeg;base64,AAAA'
const b = 'data:image/jpeg;base64,BBBB'

describe('photos are saved one by one, only when they changed', () => {
  it('uploads nothing when the server already has every photo', () => {
    expect(photoChanges({ p1: a, p2: b }, { p1: photoFingerprint(a), p2: photoFingerprint(b) })).toEqual({ upload: [], remove: [] })
  })

  it('uploads new and changed photos and removes deleted ones', () => {
    const r = photoChanges({ p1: b, p3: a }, { p1: photoFingerprint(a), p2: photoFingerprint(b) })
    expect(r.upload).toEqual([
      ['p1', b],
      ['p3', a],
    ])
    expect(r.remove).toEqual(['p2'])
  })

  it('tells photos of the same length apart', () => {
    expect(photoFingerprint(a)).not.toBe(photoFingerprint(b))
  })
})

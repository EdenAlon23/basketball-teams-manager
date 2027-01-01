import { describe, expect, it } from 'vitest'
import { installWay, isIos } from '../src/services/install'

const prompt = {} as never

describe('installing the app', () => {
  it('offers the browser prompt, or instructions on iPhone, and nothing once installed', () => {
    expect(installWay({ prompt, installed: false }, false, false)).toBe('prompt')
    expect(installWay({ prompt: null, installed: false }, false, true)).toBe('ios')
    expect(installWay({ prompt: null, installed: false }, false, false)).toBe('none')
    expect(installWay({ prompt, installed: false }, true, false)).toBe('installed')
    expect(installWay({ prompt: null, installed: true }, false, true)).toBe('installed')
  })

  it('knows an iPhone and an iPad that says it is a Mac', () => {
    expect(isIos('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe(true)
    expect(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe(true)
    expect(isIos('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe(false)
    expect(isIos('Mozilla/5.0 (Linux; Android 15)', 5)).toBe(false)
  })
})

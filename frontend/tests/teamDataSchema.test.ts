import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseAppData, teamDataJsonSchema } from '../src/services/backup'
import { buildDemoData } from '../src/services/demo'

// The server validates every save against this file, so it must be exactly the app's own Zod schema.
// After changing the schema in src/services/backup.ts, regenerate it: UPDATE_SCHEMA=1 npm test
const FIXTURE_FILE = fileURLToPath(new URL('../../backend/tests/Pickup.Api.IntegrationTests/Fixtures/demo-team-data.json', import.meta.url))
const SCHEMA_FILE = fileURLToPath(new URL('../../backend/src/Pickup.Services/Workspaces/TeamData.schema.json', import.meta.url))

describe('team data JSON Schema shared with the server', () => {
  it('matches the Zod schema the app loads team data with', () => {
    const generated = `${JSON.stringify(teamDataJsonSchema(), null, 2)}\n`
    if (process.env.UPDATE_SCHEMA === '1') writeFileSync(SCHEMA_FILE, generated)
    expect(readFileSync(SCHEMA_FILE, 'utf8')).toBe(generated)
  })

  it('shares a real team document with the server tests, which the app itself loads', () => {
    // The server test saves this file and expects 200: one document both sides agree is valid.
    if (process.env.UPDATE_SCHEMA === '1') writeFileSync(FIXTURE_FILE, `${JSON.stringify(buildDemoData(), null, 2)}\n`)
    const r = parseAppData(JSON.parse(readFileSync(FIXTURE_FILE, 'utf8')))
    expect(r.ok).toBe(true)
  })
})

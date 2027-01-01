import { z } from 'zod'
import {
  COMPETITION_KINDS,
  GAME_FORMATS,
  MAX_BIO_LENGTH,
  MAX_ELAPSED_SEC,
  MAX_GAME_EVENTS,
  MAX_TEAM_PLAYERS,
  MAX_TRAIT_LENGTH,
  MAX_TRAITS,
  MAX_STRENGTHS,
  HANDS,
  STRENGTHS,
  POSITIONS,
  STAT_KINDS,
  TEAM_COLORS,
  type AppData,
} from '../models'
import { normalizeLeague } from '../domain/league'

// A backup file comes from outside the app (another phone, an edited file), so it is untrusted input:
// validate its full shape before it can replace local data. Strings are length-capped so a crafted file
// can't blow up storage; React escapes all text on render, so no HTML from a file is ever executed.

const id = z.string().min(1).max(64)
const periods = z.union([z.literal(1), z.literal(2), z.literal(4)])
const shotClock = z.number().int().min(0).max(60)
const name = z.string().max(60)
const side = z.object({
  teamId: id,
  name,
  color: z.enum(TEAM_COLORS),
  playerIds: z.array(id).max(MAX_TEAM_PLAYERS),
})

export const teamDataSchema = z.object({
  version: z.literal(1),
  players: z
    .array(
      z.object({
        id,
        name: name.min(1),
        nickname: name,
        jerseyNumber: z.number().int().min(0).max(99).nullable(),
        position: z.enum(POSITIONS),
        skill: z.number().min(1).max(10),
        heightCm: z.number().min(100).max(250).nullable(),
        bio: z.string().max(MAX_BIO_LENGTH).optional(),
        traits: z.array(z.string().min(1).max(MAX_TRAIT_LENGTH)).max(MAX_TRAITS).optional(),
        hand: z.enum(HANDS).optional(),
        strengths: z.array(z.enum(STRENGTHS)).max(MAX_STRENGTHS).optional(),
        createdAt: z.number(),
      }),
    )
    .max(500),
  teams: z
    .array(
      z.object({
        id,
        name,
        color: z.enum(TEAM_COLORS),
        playerIds: z.array(id).max(MAX_TEAM_PLAYERS),
        saved: z.boolean(),
        createdAt: z.number(),
      }),
    )
    .max(2000),
  nights: z
    .array(
      z.object({
        id,
        title: z.string().max(80),
        date: z.string().regex(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/),
        location: z.string().max(80),
        format: z.enum(GAME_FORMATS),
        scoring: z.enum(['classic', 'street']),
        gameMinutes: z.number().min(0).max(60),
        targetScore: z.number().int().min(1).max(200).nullable(),
        shuffleMode: z.enum(['random', 'balanced', 'positions']),
        attendeeIds: z.array(id).max(200),
        teamIds: z.array(id).max(50),
        gameIds: z.array(id).max(500),
        status: z.enum(['open', 'closed']),
        createdAt: z.number(),
        periods: periods.optional(),
        shotClockSec: shotClock.optional(),
        rsvpToken: z
          .string()
          .regex(/^[A-Za-z0-9_-]{1,128}$/)
          .optional(),
      }),
    )
    .max(2000),
  games: z
    .array(
      z.object({
        id,
        nightId: id.nullable(),
        format: z.enum(GAME_FORMATS),
        scoring: z.enum(['classic', 'street']),
        home: side,
        away: side,
        durationSec: z
          .number()
          .min(0)
          .max(4 * 3600),
        targetScore: z.number().int().min(1).max(200).nullable(),
        elapsedSec: z.number().min(0).max(MAX_ELAPSED_SEC),
        secondsPlayed: z.record(id, z.number().min(0)),
        onCourt: z.array(id).max(30),
        lineupSet: z.boolean().optional(),
        periods: periods.optional(),
        shotClockSec: shotClock.optional(),
        events: z
          .array(
            z.object({
              id,
              side: z.enum(['home', 'away']),
              playerId: id.nullable(),
              kind: z.enum(STAT_KINDS),
              atSec: z.number().min(0),
              createdAt: z.number(),
            }),
          )
          .max(MAX_GAME_EVENTS),
        status: z.enum(['ready', 'live', 'final']),
        startedAt: z.number().nullable(),
        endedAt: z.number().nullable(),
        createdAt: z.number(),
      }),
    )
    .max(10000),
  leagues: z
    .array(
      z
        .object({
          id,
          name: z.string().min(1).max(60),
          kind: z.enum(COMPETITION_KINDS).optional(),
          teamIds: z.array(id).max(64),
          format: z.enum(GAME_FORMATS),
          scoring: z.enum(['classic', 'street']),
          gameMinutes: z.number().min(0).max(60),
          targetScore: z.number().int().min(1).max(200).nullable(),
          legs: z.union([z.literal(1), z.literal(2)]),
          playoffSize: z.number().int().min(0).max(64),
          groups: z.array(z.array(id).max(64)).max(8).optional(),
          advance: z.union([z.literal(1), z.literal(2)]).optional(),
          fixtures: z
            .array(
              z.object({
                id,
                // semi/final: saves from before tournaments; normalizeLeague turns them into knockout rounds.
                stage: z.enum(['regular', 'group', 'ko', 'semi', 'final']),
                round: z.number().int().min(1).max(200),
                homeTeamId: id,
                awayTeamId: id,
                gameId: id.nullable(),
                group: z.number().int().min(0).max(7).optional(),
                slot: z.number().int().min(0).max(63).optional(),
              }),
            )
            .max(4000),
          createdAt: z.number(),
          periods: periods.optional(),
          shotClockSec: shotClock.optional(),
        })
        .transform(normalizeLeague),
    )
    .max(200)
    .optional(),
  settings: z.object({
    defaultFormat: z.enum(GAME_FORMATS),
    defaultScoring: z.enum(['classic', 'street']),
    defaultGameMinutes: z.number().min(0).max(60),
    defaultTargetScore: z.number().int().min(1).max(200).nullable(),
    foulLimit: z.number().int().min(1).max(20),
    shotClockSec: z.number().int().min(0).max(60),
    sound: z.boolean(),
    adminPinHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable(),
    introSeen: z.boolean(),
  }),
  photos: z.record(id, z.string().startsWith('data:image/jpeg;base64,').max(200_000)),
})

export type ParseResult = { ok: true; data: AppData } | { ok: false; error: string }

export function parseBackup(text: string): ParseResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'הקובץ אינו JSON תקין' }
  }
  const r = teamDataSchema.safeParse(raw)
  if (!r.success)
    return {
      ok: false,
      error: `הקובץ לא במבנה הנכון (${r.error.issues[0]?.path.join('.') ?? ''})`,
    }
  return { ok: true, data: r.data }
}

/** Validates data that came from the server: it is shared by the whole team, so it gets the same checks as a file. */
export function parseAppData(raw: unknown): ParseResult {
  const r = teamDataSchema.safeParse(raw)
  return r.success ? { ok: true, data: r.data } : { ok: false, error: `נתוני הקבוצה לא במבנה הנכון (${r.error.issues[0]?.path.join('.') ?? ''})` }
}

export function serializeBackup(data: AppData): string {
  return JSON.stringify(data)
}

/**
 * The same schema as JSON Schema (the shape the app accepts, before transforms). The server checks every save
 * against it, so no member can store team data that every phone would then refuse to load.
 * The committed copy lives in backend/src/Pickup.Services/Workspaces/TeamData.schema.json (see its test).
 */
export function teamDataJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(teamDataSchema, { io: 'input', target: 'draft-2020-12' }) as Record<string, unknown>
}

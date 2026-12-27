import { createContext } from 'react'

/** Whether this phone records the game on screen. False while someone else does, or nobody took it yet. */
export const RecordingContext = createContext(true)

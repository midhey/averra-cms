import type { LearnAudioMap } from '@averra/schema'
import { createContext } from 'react'

export const LearnAudioContext = createContext<LearnAudioMap | undefined>(undefined)

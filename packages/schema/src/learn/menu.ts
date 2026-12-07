import { z } from 'zod'

export const LearnMenuTarget = z.enum(['home', 'courses', 'reference'])
export type LearnMenuTarget = z.infer<typeof LearnMenuTarget>

export const LearnMenuLinks = z.record(LearnMenuTarget, z.url({ protocol: /^https?$/ }))
export type LearnMenuLinks = z.infer<typeof LearnMenuLinks>

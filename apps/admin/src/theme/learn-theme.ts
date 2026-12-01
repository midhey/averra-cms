import fontUrls from 'virtual:averra/font-files'
import type { Theme } from '@averra/schema'
import { themeFontCss } from '@averra/tokens'
import { learnThemeCss as siteCss } from '@averra/tokens/learn-theme'

export function learnThemeCss(theme: Theme, selector = ':root') {
  return themeFontCss(theme, fontUrls) + siteCss(theme, selector)
}

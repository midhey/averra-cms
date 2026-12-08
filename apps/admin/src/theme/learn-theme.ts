import fontUrls from 'virtual:averra/font-files'
import type { Theme } from '@averra/schema'
import { themeFontCss } from '@averra/tokens'
import { learnRoot, learnThemeCss as siteCss } from '@averra/tokens/learn-theme'

export function learnThemeCss(theme: Theme, selector = learnRoot) {
  return themeFontCss(theme, fontUrls) + siteCss(theme, selector)
}

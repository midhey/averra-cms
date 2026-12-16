/**
 * Заголовок вкладки браузера — один формат на админку, кабинет ученика и справочник: части через
 * тире, сначала самое конкретное («Курсы — Языковая школа», «Заявки — Мой сайт — Averra CMS»).
 * Узкая вкладка обрезает конец, и различимым остаётся экран. Пустые части пропускаются
 */
export function tabTitle(...parts: ReadonlyArray<string | null | undefined>) {
  return parts.filter((part): part is string => Boolean(part?.trim())).join(' — ')
}

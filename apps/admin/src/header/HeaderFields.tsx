import {
  type CustomBlockDraft,
  HEADER_LABEL_MAX,
  HeaderBrand,
  HeaderButtonHover,
  HeaderButtonShape,
  HeaderLayout,
  HeaderLinkHover,
  type HeaderLook,
  HeaderMobileAlign,
  HeaderMobileButton,
  HeaderMobileMenu,
  type HeaderTargetPage,
  headerBrandTitles,
  headerButtonHoverTitles,
  headerButtonShapeTitles,
  headerLayoutHints,
  headerLayoutTitles,
  headerLinkHoverTitles,
  headerMobileAlignTitles,
  headerMobileButtonTitles,
  headerMobileMenuTitles,
  headerUsesImage,
  LOGO_MARK_MAX,
  LOGO_TEXT_MAX,
} from '@averra/schema'
import type { Widgets } from '../forms/SchemaForm'
import { MediaPickField } from '../media/MediaPickField'
import { TextArea, TextInput } from '../ui/Field'
import { InlineAlert } from '../ui/InlineAlert'
import { Note } from '../ui/Note'
import { Section } from '../ui/Screen'
import { SegmentedControl } from '../ui/SegmentedControl'
import { Switch } from '../ui/Switch'
import { CustomPlaceFields } from './CustomPlaceFields'
import styles from './HeaderFields.module.scss'
import { HeaderLayoutSketch, LinkTarget } from './HeaderParts'
import { newHeaderButton, overlayHint, withTarget } from './header-format'
import type { HeaderEditor } from './use-header-editor'

type HeaderFieldsProps = {
  siteId: string
  siteName: string
  editor: HeaderEditor
  /** Страницы и записи сайта — куда может вести кнопка */
  pages: HeaderTargetPage[]
  /** Телефон из «SEO → Организация»; null — главная не опубликована, на сайте его ещё нет */
  contacts: { phone: string } | null
  /** Что помешает опубликовать кнопку: её страница не на сайте или блок пропал */
  buttonWarning: string | undefined
  /** Страницы, где шапка скрыта: «Шапка скрыта на страницах: «Промо»» */
  hiddenOn: string | undefined
  readOnly: boolean
  /** Раскладку, поведение и вид меняет только владелец (header.look) */
  lookReadOnly: boolean
  /** Свои блоки с местом «шапка»: из них выбирают свой вид */
  placeDefinitions: readonly CustomBlockDraft[]
  /** Виджеты полей своего вида: картинка из медиатеки */
  widgets: Widgets
  /** Владелец: делает свои блоки */
  canDefine: boolean
}

/** Вкладка «Шапка»: раскладка, поведение, кнопка, логотип и вид. Меню — на соседней вкладке */
export function HeaderFields(props: HeaderFieldsProps) {
  const { siteId, siteName, editor, pages, contacts, hiddenOn, readOnly, lookReadOnly } = props
  const { form, errors, change } = editor
  const errorOf = (path: string) => errors[path]
  const setLook = (look: Partial<HeaderLook>) =>
    change({ ...form, look: { ...form.look, ...look } })

  return (
    <div className={styles.panel}>
      <CustomPlaceFields
        place="header"
        value={form.custom}
        definitions={props.placeDefinitions}
        errors={errors}
        widgets={props.widgets}
        readOnly={readOnly}
        lookReadOnly={lookReadOnly}
        canDefine={props.canDefine}
        onChange={(next) => change({ ...form, custom: next }, 'custom.key')}
      />
      {!form.custom && (
        <Section title="Раскладка" card>
          <SegmentedControl
            legend="Раскладка"
            hideLegend
            appearance="cards"
            columns={2}
            name="layout"
            disabled={lookReadOnly}
            options={HeaderLayout.options.map((layout) => ({
              value: layout,
              label: headerLayoutTitles[layout],
              thumbnail: <HeaderLayoutSketch layout={layout} />,
            }))}
            value={form.layout}
            onChange={(layout) => change({ ...form, layout })}
          />
          <Note>{headerLayoutHints[form.layout]}.</Note>
          {lookReadOnly && !readOnly && (
            <InlineAlert tone="info">
              Раскладку, поведение и вид шапки и подвала меняет владелец установки: это фирменный
              стиль сайта. Тексты, ссылки, кнопку, логотип и меню вы меняете сами.
            </InlineAlert>
          )}
        </Section>
      )}

      <Section title="Поведение" card>
        <div className={styles.toggles}>
          <Switch
            label="Липкая шапка"
            hint="Остаётся сверху, пока листают страницу"
            checked={form.sticky}
            disabled={lookReadOnly}
            onChange={(event) =>
              change({
                ...form,
                sticky: event.target.checked,
                // Собраться может только шапка, которая остаётся сверху
                condense: event.target.checked && form.condense,
              })
            }
          />
          <Switch
            label="Собирается при прокрутке"
            name="condense"
            hint={
              form.sticky
                ? 'Наверху — полная, ниже — компактная строка с телефоном. Без JavaScript шапка просто остаётся полной'
                : 'Только у липкой шапки: включите «Липкая шапка»'
            }
            error={errorOf('condense')}
            checked={form.condense}
            disabled={lookReadOnly || !form.sticky}
            onChange={(event) => change({ ...form, condense: event.target.checked }, 'condense')}
          />
          {!form.custom && (
            <Switch
              label="Прозрачная на первом экране"
              hint={overlayHint(pages)}
              checked={form.overlay}
              disabled={lookReadOnly}
              onChange={(event) => change({ ...form, overlay: event.target.checked })}
            />
          )}
          {!form.custom && (
            <Switch
              label="Телефон в шапке"
              hint={
                contacts === null
                  ? 'Телефон из «SEO → Организация» появится в шапке, когда главная страница будет опубликована'
                  : contacts.phone
                    ? `${contacts.phone} — из «SEO → Организация», ссылкой для звонка`
                    : 'В «SEO → Организация» телефона нет — в шапке его не будет, пока его не впишут там'
              }
              checked={form.phone}
              disabled={readOnly}
              onChange={(event) => change({ ...form, phone: event.target.checked })}
            />
          )}
          {/* И у своего вида: лупу он получает пунктом меню, а страница /search своя */}
          <Switch
            label="Поиск по сайту"
            name="search"
            hint="Лупа в шапке и страница /search. Ищет по страницам и записям, кроме закрытых от поисковиков"
            error={errorOf('search')}
            checked={form.search}
            disabled={readOnly}
            onChange={(event) => change({ ...form, search: event.target.checked }, 'search')}
          />
        </div>
      </Section>

      <Section title="Кнопка" card>
        <Switch
          label="Кнопка в шапке"
          hint="Например «Рассчитать» — ведёт к форме заявки"
          checked={form.button !== null}
          disabled={readOnly}
          onChange={(event) =>
            change(
              { ...form, button: event.target.checked ? newHeaderButton(pages) : null },
              'button.label',
            )
          }
        />
        {form.button && (
          <div className={styles.buttonFields}>
            <TextInput
              label="Текст кнопки"
              name="button.label"
              value={form.button.label}
              maxChars={HEADER_LABEL_MAX}
              error={errorOf('button.label')}
              disabled={readOnly}
              onChange={(event) => {
                if (form.button) {
                  change(
                    { ...form, button: { ...form.button, label: event.target.value } },
                    'button.label',
                  )
                }
              }}
            />
            <TextInput
              label="Текст на телефоне"
              name="button.mobileLabel"
              value={form.button.mobileLabel}
              maxChars={HEADER_LABEL_MAX}
              placeholder={form.button.label}
              hint="Короче основного: на узком экране места меньше. Пусто — как основной"
              error={errorOf('button.mobileLabel')}
              disabled={readOnly}
              onChange={(event) => {
                if (form.button) {
                  change(
                    {
                      ...form,
                      button: { ...form.button, mobileLabel: event.target.value },
                    },
                    'button.mobileLabel',
                  )
                }
              }}
            />
            <LinkTarget
              label="Куда ведёт"
              path="button"
              link={form.button}
              pages={pages}
              errors={errors}
              hint={props.buttonWarning}
              disabled={readOnly}
              onChange={(link) => {
                if (form.button) {
                  editor.clearError('button.url')
                  change({ ...form, button: withTarget(form.button, link) }, 'button.page')
                }
              }}
            />
          </div>
        )}
      </Section>

      <Section title="Логотип" card>
        <SegmentedControl
          legend="Логотип в шапке"
          name="brand"
          wrap
          disabled={readOnly}
          options={HeaderBrand.options.map((brand) => ({
            value: brand,
            label: headerBrandTitles[brand],
          }))}
          value={form.brand}
          onChange={(brand) => change({ ...form, brand })}
        />
        {headerUsesImage(form.brand) && (
          <MediaPickField
            siteId={siteId}
            label="Картинка логотипа"
            name="logo"
            allowSvg
            hint={
              form.brand === 'image'
                ? `Картинка или SVG из медиатеки. Без неё в шапке — название сайта «${siteName}»`
                : 'Картинка или SVG из медиатеки, подпись — справа от неё'
            }
            value={form.logo}
            error={errorOf('logo')}
            disabled={readOnly}
            onChange={(logo) => change({ ...form, logo }, 'logo')}
          />
        )}
        {!headerUsesImage(form.brand) && form.logo !== null && (
          // Скрытая картинка мешала бы удалить её из медиатеки.
          <Note>
            Картинка логотипа уберётся из шапки при сохранении. Вернуть — выбрать «Картинку» до
            сохранения.
          </Note>
        )}
        {form.brand === 'text' && (
          <TextInput
            label="Знак"
            name="logoMark"
            value={form.logoMark}
            maxChars={LOGO_MARK_MAX}
            hint="Одна-четыре буквы акцентным шрифтом темы перед подписью, например «Ve». Пусто — без знака"
            error={errorOf('logoMark')}
            disabled={readOnly}
            onChange={(event) => change({ ...form, logoMark: event.target.value }, 'logoMark')}
          />
        )}
        {form.brand !== 'image' && (
          <TextArea
            label={form.brand === 'textFlourish' ? 'Текст логотипа' : 'Подпись'}
            name="logoText"
            rows={2}
            value={form.logoText}
            maxChars={LOGO_TEXT_MAX}
            placeholder={siteName}
            hint={
              form.brand === 'textFlourish'
                ? `Пусто — название сайта «${siteName}»`
                : `До двух строк, перенос — Enter. Пусто — название сайта «${siteName}»`
            }
            error={errorOf('logoText')}
            disabled={readOnly}
            onChange={(event) => change({ ...form, logoText: event.target.value }, 'logoText')}
          />
        )}
        {form.brand === 'textFlourish' && (
          <TextInput
            label="Выделяемая часть"
            name="logoHighlight"
            value={form.logoHighlight}
            maxChars={LOGO_TEXT_MAX}
            hint="Введите фрагмент названия с учётом регистра. Он будет выделен цветом и курсивом."
            error={errorOf('logoHighlight')}
            disabled={readOnly}
            onChange={(event) =>
              change({ ...form, logoHighlight: event.target.value }, 'logoHighlight')
            }
          />
        )}
      </Section>

      {!form.custom && (
        <Section title="Вид" description="Только роли темы: контраст уже проверен темой" card>
          <div className={styles.toggles}>
            <Switch
              label="Линия под шапкой"
              hint="Без линии шапка сливается с фоном страницы"
              checked={form.look.divider}
              disabled={lookReadOnly}
              onChange={(event) => setLook({ divider: event.target.checked })}
            />
            <SegmentedControl
              legend="Форма кнопки"
              wrap
              disabled={lookReadOnly}
              options={HeaderButtonShape.options.map((value) => ({
                value,
                label: headerButtonShapeTitles[value],
              }))}
              value={form.look.buttonShape}
              onChange={(buttonShape) => setLook({ buttonShape })}
            />
            <SegmentedControl
              legend="Кнопка при наведении"
              wrap
              disabled={lookReadOnly}
              options={HeaderButtonHover.options.map((value) => ({
                value,
                label: headerButtonHoverTitles[value],
              }))}
              value={form.look.buttonHover}
              onChange={(buttonHover) => setLook({ buttonHover })}
            />
            <SegmentedControl
              legend="Пункты меню при наведении"
              wrap
              disabled={lookReadOnly}
              options={HeaderLinkHover.options.map((value) => ({
                value,
                label: headerLinkHoverTitles[value],
              }))}
              value={form.look.linkHover}
              onChange={(linkHover) => setLook({ linkHover })}
            />
          </div>
        </Section>
      )}

      {!form.custom && (
        <Section
          title="На телефоне"
          description="Меню на телефоне открывается и без JavaScript"
          card
        >
          <div className={styles.toggles}>
            <SegmentedControl
              legend="Кнопка на телефоне"
              wrap
              disabled={lookReadOnly}
              options={HeaderMobileButton.options.map((value) => ({
                value,
                label: headerMobileButtonTitles[value],
              }))}
              value={form.look.mobileButton}
              onChange={(mobileButton) => setLook({ mobileButton })}
            />
            <Note>
              {form.look.mobileButton === 'row'
                ? 'Кнопка видна рядом с «Меню», не раскрывая его. Короткий «Текст на телефоне» держит строку на узком экране.'
                : 'Кнопка — внизу раскрытого меню. Без меню она всегда в строке.'}
            </Note>
            <SegmentedControl
              legend="Меню на телефоне"
              wrap
              disabled={lookReadOnly}
              options={HeaderMobileMenu.options.map((value) => ({
                value,
                label: headerMobileMenuTitles[value],
              }))}
              value={form.look.mobileMenu}
              onChange={(mobileMenu) => setLook({ mobileMenu })}
            />
            <SegmentedControl
              legend="Пункты меню на телефоне"
              wrap
              disabled={lookReadOnly}
              options={HeaderMobileAlign.options.map((value) => ({
                value,
                label: headerMobileAlignTitles[value],
              }))}
              value={form.look.mobileAlign}
              onChange={(mobileAlign) => setLook({ mobileAlign })}
            />
          </div>
        </Section>
      )}

      <InlineAlert tone="info">
        {hiddenOn ? `${hiddenOn}. ` : ''}Скрыть шапку на отдельной странице (например, промо) или
        сделать её короткой — логотип и «← На главную» для «Спасибо», документов и своей 404 — в
        редакторе страницы: «SEO» → «Шапка сайта».
      </InlineAlert>
    </div>
  )
}

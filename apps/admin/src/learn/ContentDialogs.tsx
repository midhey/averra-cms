import {
  LearnAccess,
  LearnCourseContent,
  LearnExerciseSet,
  LearnLessonAccess,
} from '@averra/schema'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { ConflictActions } from '../editor/ConflictActions'
import { isDraftChanged, useLostSaveRetry } from '../editor/use-draft-save'
import { MediaPickField } from '../media/MediaPickField'
import { Button } from '../ui/Button'
import { Dialog } from '../ui/Dialog'
import { Checkbox, Select, TextInput } from '../ui/Field'
import { LongTextField } from '../ui/LongTextField'
import { FormActions, formClassName } from '../ui/Screen'
import styles from './Authoring.module.scss'
import { exerciseSetTitles, issueAt, LearnWriteError, learnConflictNote } from './authoring-ui'
import {
  type CourseDetail,
  courseApi,
  courseQuery,
  coursesApi,
  type LessonRow,
  learnWrite,
  lessonApi,
  type UnitRow,
  unitApi,
  useLearnWrite,
} from './learn-api'

type Close = { onClose: () => void }

/**
 * «Загрузить свежую версию» в окнах настроек курса и юнита: оглавление с сервера заново, а форма
 * берёт из него черновик и версию. Пока идёт загрузка, кнопка остаётся на месте
 */
function useFreshCourse(siteId: string, slug: string | undefined) {
  const queryClient = useQueryClient()
  const [loading, setLoading] = useState(false)
  async function load(apply: (course: CourseDetail) => void) {
    if (loading || !slug) return
    setLoading(true)
    try {
      apply(await queryClient.fetchQuery({ ...courseQuery(siteId, slug), staleTime: 0 }))
    } finally {
      setLoading(false)
    }
  }
  return { loading, load }
}

export function CourseSettingsDialog({
  siteId,
  course,
  onClose,
  onCreated,
}: Close & {
  siteId: string
  course?: CourseDetail
  onCreated?: (slug: string) => void
}) {
  const [slug, setSlug] = useState(course?.slug ?? '')
  const [content, setContent] = useState<LearnCourseContent>(
    course?.draft ?? { title: '', description: '', exerciseSets: ['basic'], modules: [] },
  )
  // Версия настроек на момент открытия окна: настройки, которые за это время сохранили в другом
  // месте, сохранение не затрёт (409) — окно предложит загрузить свежую версию
  const [version, setVersion] = useState(course?.draftVersion)
  const write = useLearnWrite(siteId)
  const retry = useLostSaveRetry()
  const fresh = useFreshCourse(siteId, course?.slug)
  const conflict = isDraftChanged(write.error)
  const category = LearnCourseContent.shape.category.meta()
  return (
    <Dialog open onClose={onClose} title={course ? 'Настройки курса' : 'Создать курс'}>
      <form
        noValidate
        className={formClassName}
        onSubmit={(event) => {
          event.preventDefault()
          const draft = {
            ...content,
            title: content.title.trim(),
            cabinetIntro: content.cabinetIntro?.trim() || undefined,
            cabinetResume: content.cabinetResume?.trim() || undefined,
          }
          const key = slug.trim()
          write.mutate(
            () =>
              course
                ? // Ответ на прошлое сохранение мог потеряться: повтор с версией отправленного
                  retry(draft, (lost) =>
                    learnWrite(
                      courseApi.$put({
                        param: { siteId, slug: course.slug },
                        query: { version: lost ?? version },
                        json: { content: draft },
                      }),
                    ),
                  ).then(() => undefined)
                : coursesApi.$post({ param: { siteId }, json: { slug: key, content: draft } }),
            {
              onSuccess: () => {
                onClose()
                if (!course) onCreated?.(key)
              },
            },
          )
        }}
      >
        <TextInput
          label="Адрес курса"
          value={slug}
          required
          readOnly={Boolean(course)}
          mono
          hint={
            course
              ? 'Этот адрес используется в ссылках на курс.'
              : 'Строчные латинские буквы, цифры и дефисы.'
          }
          error={issueAt(write.error, 'slug')}
          onChange={(event) => setSlug(event.target.value)}
        />
        <TextInput
          label="Название курса"
          value={content.title}
          required
          error={issueAt(write.error, 'content.title')}
          onChange={(event) => setContent({ ...content, title: event.target.value })}
        />
        <LongTextField
          label="Описание курса"
          value={content.description}
          onChange={(description) => setContent({ ...content, description })}
        />
        <TextInput
          label={category?.title}
          hint={category?.description}
          value={content.category ?? ''}
          maxChars={40}
          error={issueAt(write.error, 'content.category')}
          onChange={(event) => setContent({ ...content, category: event.target.value })}
        />
        <MediaPickField
          siteId={siteId}
          label="Обложка"
          name="coverMediaId"
          allowSvg
          hint="Появится на главной и в каталоге кабинета после публикации курса."
          value={content.coverMediaId ?? null}
          error={issueAt(write.error, 'content.coverMediaId')}
          onChange={(coverMediaId) => setContent({ ...content, coverMediaId })}
        />
        <TextInput
          label="Путь к форме записи на занятия"
          hint="Например, /zapis/#forma. Ссылка появится в кабинете после публикации курса."
          value={content.tutorFormPath ?? ''}
          error={issueAt(write.error, 'content.tutorFormPath')}
          onChange={(event) =>
            setContent({ ...content, tutorFormPath: event.target.value || undefined })
          }
        />
        <TextInput
          label="Подпись приветствия в кабинете"
          hint="В приветствии на главной, если курс первый в списке."
          maxLength={120}
          value={content.cabinetIntro ?? ''}
          error={issueAt(write.error, 'content.cabinetIntro')}
          onChange={(event) =>
            setContent({ ...content, cabinetIntro: event.target.value || undefined })
          }
        />
        <TextInput
          label="Подпись над продолжением урока"
          maxLength={120}
          value={content.cabinetResume ?? ''}
          error={issueAt(write.error, 'content.cabinetResume')}
          onChange={(event) =>
            setContent({ ...content, cabinetResume: event.target.value || undefined })
          }
        />
        <fieldset className={styles.choices}>
          <legend>Наборы типов упражнений</legend>
          {LearnExerciseSet.options.map((set) => (
            <Checkbox
              key={set}
              label={exerciseSetTitles[set]}
              checked={content.exerciseSets.includes(set)}
              onChange={(event) => {
                const sets = event.target.checked
                  ? [...content.exerciseSets, set]
                  : content.exerciseSets.filter((value) => value !== set)
                setContent({ ...content, exerciseSets: sets })
              }}
            />
          ))}
        </fieldset>
        <LearnWriteError
          error={write.error}
          note={conflict ? learnConflictNote(false) : undefined}
          actions={
            conflict && (
              <ConflictActions
                stale="changed"
                busy={write.isPending}
                loadingFresh={fresh.loading}
                onLoadFresh={() =>
                  fresh.load((next) => {
                    setContent(next.draft)
                    setVersion(next.draftVersion)
                    write.reset()
                  })
                }
              />
            )
          }
        />
        <FormActions>
          <Button type="submit" variant="primary" loading={write.isPending}>
            {course ? 'Сохранить черновик' : 'Создать курс'}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

export function UnitSettingsDialog({
  siteId,
  course,
  unit,
  moduleId,
  onClose,
}: Close & {
  siteId: string
  course: CourseDetail
  unit?: UnitRow
  moduleId?: string | undefined
}) {
  const [key, setKey] = useState(unit?.key ?? '')
  const [content, setContent] = useState(unit?.draft ?? { title: '', description: '', moduleId })
  const [access, setAccess] = useState(unit?.draftAccess ?? unit?.access ?? 'locked')
  // Версия черновика юнита на момент открытия окна: оглавление может обновиться, а форма — нет.
  // Юнит, который за это время сохранили в другом месте, сохранение не затрёт (409)
  const [version, setVersion] = useState(unit?.version)
  const write = useLearnWrite(siteId)
  const retry = useLostSaveRetry()
  const fresh = useFreshCourse(siteId, course.slug)
  const conflict = isDraftChanged(write.error)
  const param = { siteId, slug: course.slug }
  const modules = course.draft.modules
  return (
    <Dialog open onClose={onClose} title={unit ? 'Настройки юнита' : 'Добавить юнит'}>
      <form
        noValidate
        className={formClassName}
        onSubmit={(event) => {
          event.preventDefault()
          const draft = { ...content, title: content.title.trim() }
          write.mutate(
            () =>
              unit
                ? // Версия юнита — отпечаток содержания и доступа: повтор после потерянного ответа
                  retry([draft, access], (lost) =>
                    learnWrite(
                      unitApi.$put({
                        param: { ...param, id: unit.key },
                        query: { version: lost ?? version },
                        json: { content: draft, access },
                      }),
                    ),
                  ).then(() => undefined)
                : courseApi.units.$post({ param, json: { id: key.trim(), content: draft } }),
            { onSuccess: onClose },
          )
        }}
      >
        {!unit && (
          <TextInput
            label="Ключ юнита"
            value={key}
            required
            mono
            hint="Строчные латинские буквы, цифры и дефисы."
            error={issueAt(write.error, 'id')}
            onChange={(event) => setKey(event.target.value)}
          />
        )}
        <TextInput
          label="Название юнита"
          value={content.title}
          required
          error={issueAt(write.error, 'content.title')}
          onChange={(event) => setContent({ ...content, title: event.target.value })}
        />
        <LongTextField
          label="Описание юнита"
          value={content.description}
          onChange={(description) => setContent({ ...content, description })}
        />
        {modules.length > 0 && (
          <Select
            label="Модуль курса"
            value={content.moduleId ?? ''}
            error={issueAt(write.error, 'content.moduleId')}
            onChange={(event) =>
              setContent({ ...content, moduleId: event.target.value || undefined })
            }
          >
            <option value="">Без модуля</option>
            {modules.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </Select>
        )}
        {unit && (
          <Select
            label="Доступ к юниту"
            value={access}
            onChange={(event) => setAccess(LearnAccess.parse(event.target.value))}
          >
            <option value="locked">Закрыт</option>
            <option value="free">Открыт</option>
          </Select>
        )}
        <LearnWriteError
          error={write.error}
          note={conflict ? learnConflictNote(false) : undefined}
          actions={
            conflict &&
            unit && (
              <ConflictActions
                stale="changed"
                busy={write.isPending}
                loadingFresh={fresh.loading}
                onLoadFresh={() =>
                  fresh.load((next) => {
                    const row = next.units.find(({ key: item }) => item === unit.key)
                    if (row) {
                      setContent(row.draft)
                      setAccess(row.draftAccess ?? row.access)
                      setVersion(row.version)
                    }
                    write.reset()
                  })
                }
              />
            )
          }
        />
        <FormActions>
          <Button type="submit" variant="primary" loading={write.isPending}>
            {unit ? 'Сохранить черновик' : 'Создать юнит'}
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

export function NewLessonDialog({
  siteId,
  slug,
  unit,
  onClose,
  onCreated,
}: Close & {
  siteId: string
  slug: string
  unit: UnitRow
  onCreated: (id: string) => void
}) {
  const [key, setKey] = useState('')
  const [title, setTitle] = useState('')
  const write = useLearnWrite(siteId)
  return (
    <Dialog open onClose={onClose} title="Добавить урок" description={unit.draft.title}>
      <form
        noValidate
        className={formClassName}
        onSubmit={(event) => {
          event.preventDefault()
          const id = key.trim()
          write.mutate(
            () =>
              unitApi.lessons.$post({
                param: { siteId, slug, id: unit.key },
                json: { id, content: { title: title.trim(), blocks: [] } },
              }),
            {
              onSuccess: () => {
                onClose()
                onCreated(id)
              },
            },
          )
        }}
      >
        <TextInput
          label="Ключ урока"
          value={key}
          required
          mono
          hint="Строчные латинские буквы, цифры и дефисы."
          error={issueAt(write.error, 'id')}
          onChange={(event) => setKey(event.target.value)}
        />
        <TextInput
          label="Название урока"
          value={title}
          required
          error={issueAt(write.error, 'content.title')}
          onChange={(event) => setTitle(event.target.value)}
        />
        <LearnWriteError error={write.error} />
        <FormActions>
          <Button type="submit" variant="primary" loading={write.isPending}>
            Создать черновик урока
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

export function LessonAccessDialog({
  siteId,
  slug,
  lesson,
  onClose,
}: Close & { siteId: string; slug: string; lesson: LessonRow }) {
  const [access, setAccess] = useState(lesson.draftAccess ?? lesson.access ?? 'inherit')
  const write = useLearnWrite(siteId)
  return (
    <Dialog open onClose={onClose} title="Доступ к уроку" description={lesson.title}>
      <form
        className={formClassName}
        onSubmit={(event) => {
          event.preventDefault()
          write.mutate(
            () =>
              lessonApi.access.$put({ param: { siteId, slug, id: lesson.id }, json: { access } }),
            { onSuccess: onClose },
          )
        }}
      >
        <Select
          label="Доступ к уроку"
          value={access}
          hint="Настройка вступит в силу при публикации урока."
          onChange={(event) => setAccess(LearnLessonAccess.parse(event.target.value))}
        >
          <option value="inherit">Как у юнита</option>
          <option value="locked">Закрыт</option>
          <option value="free">Открыт</option>
        </Select>
        <LearnWriteError error={write.error} />
        <FormActions>
          <Button type="submit" variant="primary" loading={write.isPending}>
            Сохранить черновик
          </Button>
        </FormActions>
      </form>
    </Dialog>
  )
}

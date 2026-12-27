import { describe, expect, it } from 'vitest'
import type { EditorBlock } from './draft'
import { validateBlocks } from './validation'

describe('validateBlocks', () => {
  it('пропускает правильную страницу и подставляет значения по умолчанию', () => {
    const result = validateBlocks([{ id: 'hero-1', type: 'hero', props: { title: 'Привет' } }])
    expect(result.content?.blocks[0]).toMatchObject({ props: { variant: 'centered' } })
  })

  it('раскладывает ошибки по блокам и полям', () => {
    const blocks: EditorBlock[] = [
      { id: 'hero-1', type: 'hero', props: { title: 'Привет' } },
      {
        id: 'cta-1',
        type: 'cta',
        props: { title: '', button: { label: 'Жми', href: 'javascript:alert(1)' } },
      },
    ]
    const result = validateBlocks(blocks)
    expect(result.content).toBeNull()
    expect(Object.keys(result.blockErrors)).toEqual(['cta-1'])
    expect(Object.keys(result.blockErrors['cta-1'] ?? {}).sort()).toEqual(['button.href', 'title'])
  })

  it('поля записи и список «из поля записи» — только в шаблоне', () => {
    const blocks: EditorBlock[] = [
      { id: 'record', type: 'record-hero', props: {} },
      { id: 'works', type: 'record-list', props: { source: 'relation', relation: 'works' } },
    ]
    expect(validateBlocks(blocks, [], 'template').content).not.toBeNull()
    const { content, blockErrors } = validateBlocks(blocks)
    expect(content).toBeNull()
    expect(blockErrors.record?.['']).toMatch(/только в шаблоне/)
    expect(blockErrors.works?.source).toMatch(/только в шаблоне/)
  })

  it('ловит ошибки страницы целиком: повтор id', () => {
    const block: EditorBlock = { id: 'same', type: 'hero', props: { title: 'Привет' } }
    expect(validateBlocks([block, block]).pageErrors).toHaveLength(1)
  })
})

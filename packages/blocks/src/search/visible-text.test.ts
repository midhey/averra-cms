import { describe, expect, it } from 'vitest'
import { visibleText } from './visible-text'

const lines = (html: string) => visibleText(html).lines

describe('видимый текст страницы', () => {
  it('строка — блочный элемент, выделение внутри слова её не рвёт', () => {
    expect(
      lines(
        '<section><h2>Плит<b>ка</b></h2><ul><li>Кухня<br>и коридор</li><li>Баня</li></ul></section>',
      ),
    ).toEqual(['Плитка', 'Кухня и коридор', 'Баня'])
  })

  it('соседние span не слипаются, знак после span остаётся на месте', () => {
    expect(lines('<p><span>12</span><span>лет опыта</span></p>')).toEqual(['12 лет опыта'])
    expect(lines('<p>От <span>плитки</span>, до (<span>обоев</span>)</p>')).toEqual([
      'От плитки, до (обоев)',
    ])
  })

  it('скрытое, служебное, поля форм и кнопки не попадают', () => {
    expect(
      lines(`<style>.a{}</style><script>скрипт()</script><p hidden>Скрыто</p>
        <p aria-hidden="true">*</p><p role="status">Спасибо</p><dialog>Окно</dialog>
        <svg><title>Значок</title></svg><h2>Заявка</h2>
        <form><p>Подсказка</p><label>Телефон</label><button>Отправить</button></form>
        <label>Все работы</label><a data-appearance="filled" href="/">Заказать</a>
        <a href="/ceny/">Цены</a><p>—</p>`),
    ).toEqual(['Заявка', 'Цены'])
  })

  it('мягкий перенос убран, неразрывный пробел цел, сущности раскрыты', () => {
    expect(lines('<p>гидро&shy;изоляция &amp; 180&nbsp;000&nbsp;₽</p>')).toEqual([
      'гидроизоляция & 180\u00A0000\u00A0₽',
    ])
  })

  it('первый абзац — первый непустой p', () => {
    expect(visibleText('<h1>О студии</h1><p> </p><p>Работаем с 2010 года.</p>').paragraph).toBe(
      'Работаем с 2010 года.',
    )
    expect(visibleText('<h1>О студии</h1>').paragraph).toBe('')
  })
})

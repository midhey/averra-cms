import { parseTextBody } from '@averra/schema'
import { Fragment } from 'react'

function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g).map((part, index) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={index}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return <em key={index}>{part.slice(1, -1)}</em>
    }
    return <Fragment key={index}>{part}</Fragment>
  })
}

export function RichText({ text, heading = 'h3' }: { text: string; heading?: 'h3' | 'h4' }) {
  const Heading = heading
  return parseTextBody(text).map((part, index) => {
    switch (part.kind) {
      case 'heading':
        return <Heading key={index}>{inline(part.text)}</Heading>
      case 'list':
        return (
          <ul key={index}>
            {part.items.map((item, itemIndex) => (
              <li key={itemIndex}>{inline(item)}</li>
            ))}
          </ul>
        )
      default:
        return <p key={index}>{inline(part.text)}</p>
    }
  })
}

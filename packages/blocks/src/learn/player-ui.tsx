import {
  type ComponentPropsWithRef,
  type ComponentType,
  createContext,
  type PropsWithChildren,
  type Ref,
  useContext,
} from 'react'

export type PlayerButtonProps = ComponentPropsWithRef<'button'> & {
  look?: 'primary' | 'play' | 'stop' | undefined
}

type PlayerUi = {
  Button: ComponentType<PlayerButtonProps>
  linkClassName: string
  Hint: ComponentType<PropsWithChildren>
  Material: ComponentType<PropsWithChildren<{ kind: 'theory' | 'summary' }>>
  Row: ComponentType<
    PropsWithChildren<{ kind: 'example' | 'dialogue'; className?: string | undefined }>
  >
  Toc: ComponentType<PropsWithChildren<{ summary: string; ref: Ref<HTMLDetailsElement> }>>
}

// Кабинет подставляет мастер-компоненты, а встраиваемый плеер работает и без админки.
export const LearnPlayerUi = createContext<PlayerUi | undefined>(undefined)

export function PlayerButton({ look, type = 'button', ...props }: PlayerButtonProps) {
  const ui = useContext(LearnPlayerUi)
  if (ui) return <ui.Button {...props} type={type} look={look} />
  return <button {...props} type={type} />
}

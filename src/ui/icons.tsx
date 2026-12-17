import type { CSSProperties } from 'react'

export type IconName =
  | 'camera'
  | 'link'
  | 'headphones'
  | 'copy'
  | 'image'
  | 'settings'
  | 'chevron-down'
  | 'chevron-up'
  | 'close'
  | 'refresh'
  | 'download'
  | 'check'
  | 'info'
  | 'comments'

interface IconProps {
  name: IconName
  size?: number
  className?: string
  style?: CSSProperties
}

function pathsFor(name: IconName): string[] {
  switch (name) {
    case 'camera':
      return [
        'M4 8.5A2.5 2.5 0 0 1 6.5 6h1.2l.8-1.5h6l.8 1.5h1.7A2.5 2.5 0 0 1 19.5 8.5v7A2.5 2.5 0 0 1 17 18H6.5A2.5 2.5 0 0 1 4 15.5z',
        'M12 9.2a3.3 3.3 0 1 0 0 6.6 3.3 3.3 0 0 0 0-6.6z',
      ]
    case 'link':
      return [
        'M10 14a3.5 3.5 0 0 0 4.9 0l2.8-2.8a3.5 3.5 0 0 0-4.9-4.9L11.4 7.7',
        'M14 10a3.5 3.5 0 0 0-4.9 0l-2.8 2.8a3.5 3.5 0 0 0 4.9 4.9l1.4-1.4',
      ]
    case 'headphones':
      return [
        'M4.5 13a7.5 7.5 0 0 1 15 0',
        'M5.5 13H8a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1z',
        'M18.5 13H16a1 1 0 0 0-1 1v3.5a1 1 0 0 0 1 1h1.5a1 1 0 0 0 1-1z',
      ]
    case 'copy':
      return [
        'M9 8h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2z',
        'M5 16H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1',
      ]
    case 'image':
      return [
        'M4 5.5h16v13H4z',
        'M4 15l4.5-4.5 3.5 3.5 3-3L20 16',
        'M8.5 9.2a1 1 0 1 0 0-.1',
      ]
    case 'settings':
      return [
        'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
        'M19 12a7 7 0 0 0-.1-1.2l1.7-1.3-1.8-3.1-2 .8a7 7 0 0 0-2-1.2L14.4 4h-3.6l-.4 2a7 7 0 0 0-2 1.2l-2-.8-1.8 3.1 1.7 1.3A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-1.7 1.3 1.8 3.1 2-.8a7 7 0 0 0 2 1.2l.4 2h3.6l.4-2a7 7 0 0 0 2-1.2l2 .8 1.8-3.1-1.7-1.3c.1-.4.1-.8.1-1.2z',
      ]
    case 'chevron-down':
      return ['M6 9l6 6 6-6']
    case 'chevron-up':
      return ['M6 15l6-6 6 6']
    case 'close':
      return ['M6 6l12 12', 'M18 6L6 18']
    case 'refresh':
      return [
        'M19 12a7 7 0 1 1-2.1-5',
        'M19 5v4h-4',
      ]
    case 'download':
      return [
        'M12 4v10',
        'M8 10l4 4 4-4',
        'M4.5 18.5h15',
      ]
    case 'check':
      return ['M5 12.5l4.2 4.2L19 7']
    case 'info':
      return [
        'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z',
        'M12 10.5v5.5',
        'M12 7.5v.2',
      ]
    case 'comments':
      return [
        'M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v8.5A1.5 1.5 0 0 1 19 17H11l-4.5 3v-3H5a1.5 1.5 0 0 1-1.5-1.5V7A1.5 1.5 0 0 1 5 5.5z',
        'M8 10h8',
        'M8 13h5',
      ]
    default:
      return []
  }
}

export function Icon({ name, size = 16, className, style }: IconProps) {
  return (
    <svg
      className={className}
      style={style}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {pathsFor(name).map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}

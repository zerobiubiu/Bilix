import logoUrl from '../images/logo.svg'

interface BilixLogoProps {
  size?: number
  className?: string
}

/**
 * 网页内复用的项目 Logo：直接引用 src/images/logo.svg 主资产，
 * 与 manifest 图标共享同一套矢量设计。
 */
export function BilixLogo({ size = 24, className }: BilixLogoProps) {
  return (
    <img
      className={className}
      src={logoUrl}
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
    />
  )
}

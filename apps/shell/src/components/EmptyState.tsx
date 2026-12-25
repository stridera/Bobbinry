import Link from 'next/link'
import { buttonPrimary, buttonSecondary } from '@/lib/ui'

interface EmptyStateAction {
  label: string
  href?: string
  onClick?: () => void
}

interface EmptyStateProps {
  icon?: React.ReactNode
  title: string
  description: string
  action?: EmptyStateAction
  secondaryAction?: EmptyStateAction
}

function ActionButton({ action, variant }: { action: EmptyStateAction; variant: 'primary' | 'secondary' }) {
  const className = variant === 'primary'
    ? buttonPrimary
    : buttonSecondary

  if (action.href) {
    return <Link href={action.href} className={className}>{action.label}</Link>
  }
  return <button onClick={action.onClick} className={className}>{action.label}</button>
}

export function EmptyState({ icon, title, description, action, secondaryAction }: EmptyStateProps) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700 px-4 py-12 sm:px-12 text-center">
      {icon && <div className="flex justify-center mb-5">{icon}</div>}
      <h3 className="font-display text-lg font-semibold text-gray-900 dark:text-gray-100 mb-2">{title}</h3>
      <p className="text-gray-500 dark:text-gray-400 mb-6 max-w-sm mx-auto">{description}</p>
      {(action || secondaryAction) && (
        <div className={secondaryAction ? 'flex flex-wrap items-center justify-center gap-3' : ''}>
          {action && <ActionButton action={action} variant="primary" />}
          {secondaryAction && <ActionButton action={secondaryAction} variant="secondary" />}
        </div>
      )}
    </div>
  )
}

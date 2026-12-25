import Link from 'next/link'
import { field, focusRing } from '@/lib/ui'

/** The frame around signing in, signing up and account recovery. */
export function AuthShell({ title, description, children }: {
  title: string
  description?: string | undefined
  children?: React.ReactNode
}) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-950 px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <Link href="/" className={`font-story inline-flex min-h-11 items-center rounded-sm text-3xl font-bold tracking-tight text-gray-900 dark:text-gray-100 ${focusRing}`}>
            Bobbinry
          </Link>
        </div>
        <div className="rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 p-6 sm:p-8">
          <h1 className="font-display text-xl font-semibold text-gray-900 dark:text-gray-100">{title}</h1>
          {description && <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{description}</p>}
          <div className="mt-5">{children}</div>
        </div>
      </div>
    </div>
  )
}

export const authLabel = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5'
export const authField = `${field} w-full`

type PasswordInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'className'> & {
  shown: boolean
  onToggle: () => void
}

/** A password field with its show/hide button. Label it from outside with `htmlFor`. */
export function PasswordInput({ shown, onToggle, ...input }: PasswordInputProps) {
  return (
    <div className="relative">
      <input {...input} type={shown ? 'text' : 'password'} className={`${authField} pr-11`} />
      <button
        type="button"
        onClick={onToggle}
        className={`absolute right-0 top-1/2 -translate-y-1/2 inline-flex h-10 w-10 sm:h-9 sm:w-9 cursor-pointer items-center justify-center rounded-md text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 ${focusRing}`}
        aria-label={shown ? 'Hide password' : 'Show password'}
      >
        <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
          {shown ? (
            <path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 0 0 1.934 12c1.292 4.338 5.31 7.5 10.066 7.5.993 0 1.953-.138 2.863-.395M6.228 6.228A10.451 10.451 0 0 1 12 4.5c4.756 0 8.773 3.162 10.065 7.498a10.522 10.522 0 0 1-4.293 5.774M6.228 6.228 3 3m3.228 3.228 3.65 3.65m7.894 7.894L21 21m-3.228-3.228-3.65-3.65m0 0a3 3 0 1 0-4.243-4.243m4.242 4.242L9.88 9.88" />
          ) : (
            <>
              <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
            </>
          )}
        </svg>
      </button>
    </div>
  )
}

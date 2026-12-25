'use client'

import { useState, Suspense } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { signIn } from 'next-auth/react'
import { trackEvent } from '@bobbinry/sdk'
import { config } from '@/lib/config'
import { GoogleOAuthButton } from '@/components/GoogleOAuthButton'
import { safeCallbackPath } from '@/lib/auth-redirect'
import { AuthShell, PasswordInput, authField, authLabel } from '@/components/AuthShell'
import { buttonPrimary, errorBox, textLink } from '@/lib/ui'

function SignupForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const callbackUrl = safeCallbackPath(searchParams.get('callbackUrl'))

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const response = await fetch(`${config.apiUrl}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name })
      })

      if (!response.ok) {
        const data = await response.json()
        setError(data.error || "Couldn't create your account. Try again.")
        setLoading(false)
        return
      }

      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
      })

      if (result?.error) {
        setError('Your account was created, but signing in failed. Sign in with your email and password.')
      } else if (result?.ok) {
        trackEvent('signup_completed', { method: 'credentials' })
        router.push(callbackUrl || '/verify-email')
        router.refresh()
      }
    } catch {
      setError("Couldn't create your account. Check your connection and try again.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <AuthShell title="Create account">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div role="alert" className={errorBox}>{error}</div>}

        <div>
          <label htmlFor="name" className={authLabel}>
            Name <span className="text-gray-500 dark:text-gray-400 font-normal">(optional)</span>
          </label>
          <input
            id="name"
            type="text"
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={authField}
            placeholder="Your name"
          />
        </div>

        <div>
          <label htmlFor="email" className={authLabel}>
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className={authField}
            placeholder="you@example.com"
          />
        </div>

        <div>
          <label htmlFor="password" className={authLabel}>
            Password
          </label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            aria-describedby="password-rule"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            shown={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
          />
          <p id="password-rule" className="mt-1.5 text-xs text-gray-500 dark:text-gray-400">Minimum 8 characters</p>
        </div>

        <button type="submit" disabled={loading} className={`${buttonPrimary} w-full`}>
          {loading ? 'Creating account...' : 'Create account'}
        </button>
      </form>

      <p className="mt-4 text-center text-sm text-gray-500 dark:text-gray-400">
        Already have an account?{' '}
        <Link
          href={callbackUrl ? `/login?callbackUrl=${encodeURIComponent(callbackUrl)}` : '/login'}
          className={`${textLink} inline-block py-2 font-medium`}
        >
          Sign in
        </Link>
      </p>

      <GoogleOAuthButton label="Sign up with Google" {...(callbackUrl ? { callbackUrl } : {})} />
    </AuthShell>
  )
}

export default function SignupPage() {
  return (
    <Suspense>
      <SignupForm />
    </Suspense>
  )
}

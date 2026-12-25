'use client'

import { useState, Suspense } from 'react'
import { signIn } from 'next-auth/react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { config } from '@/lib/config'
import { GoogleOAuthButton } from '@/components/GoogleOAuthButton'
import { safeCallbackPath } from '@/lib/auth-redirect'
import { AuthShell, PasswordInput, authField, authLabel } from '@/components/AuthShell'
import { buttonPrimary, errorBox, textLink } from '@/lib/ui'

function LoginForm() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const callbackUrl = safeCallbackPath(searchParams.get('callbackUrl')) ?? '/dashboard'

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState(searchParams.get('error') || '')
  const [loading, setLoading] = useState(false)

  // 2FA state
  const [twoFactorUserId, setTwoFactorUserId] = useState<string | null>(null)
  const [challengeToken, setChallengeToken] = useState<string | null>(null)
  const [totpCode, setTotpCode] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      // Call API directly to check credentials and detect 2FA
      // (NextAuth v5 doesn't propagate custom error messages from authorize())
      const apiRes = await fetch(`${config.apiUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })

      if (!apiRes.ok) {
        if (apiRes.status === 429) {
          setError('Too many sign-in attempts. Wait a few minutes, then try again.')
        } else {
          setError('Invalid email or password. Check them and try again, or reset your password.')
        }
        return
      }

      const data = await apiRes.json()

      if (data.requiresTwoFactor) {
        setTwoFactorUserId(data.userId)
        setChallengeToken(data.challengeToken)
        return
      }

      // Credentials valid, no 2FA — create NextAuth session
      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
      })

      if (result?.error) {
        setError("Sign-in didn't go through. Try again.")
      } else if (result?.ok) {
        router.push(callbackUrl)
        router.refresh()
      }
    } catch {
      setError("Couldn't sign you in. Check your connection and try again.")
    } finally {
      setLoading(false)
    }
  }

  const handleTotpSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      // authorize() does the only verification: backup codes are single-use, so
      // checking the code here first would consume it before sign-in sees it.
      const result = await signIn('credentials', {
        email,
        password,
        totpCode,
        userId: twoFactorUserId,
        challengeToken,
        redirect: false,
      })

      if (result?.error) {
        setError('Invalid verification code. Enter the current code from your app, or a backup code.')
      } else if (result?.ok) {
        router.push(callbackUrl)
        router.refresh()
      }
    } catch {
      setError("Couldn't sign you in. Check your connection and try again.")
    } finally {
      setLoading(false)
    }
  }

  // 2FA verification step
  if (twoFactorUserId) {
    return (
      <AuthShell title="Two-factor authentication" description="Enter the code from your authenticator app, or use a backup code.">
        <form onSubmit={handleTotpSubmit} className="space-y-4">
          {error && <div role="alert" className={errorBox}>{error}</div>}

          <div>
            <label htmlFor="totpCode" className={authLabel}>
              Verification code
            </label>
            <input
              id="totpCode"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              required
              className={`${authField} text-center text-lg tracking-widest font-mono`}
              placeholder="000000"
              autoFocus
            />
          </div>

          <button type="submit" disabled={loading} className={`${buttonPrimary} w-full`}>
            {loading ? 'Verifying...' : 'Verify'}
          </button>
        </form>

        <p className="mt-3 text-center text-sm">
          <button
            type="button"
            onClick={() => {
              setTwoFactorUserId(null)
              setChallengeToken(null)
              setTotpCode('')
              setError('')
            }}
            className={`${textLink} min-h-10 cursor-pointer font-medium`}
          >
            Back to sign in
          </button>
        </p>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Sign in">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div role="alert" className={errorBox}>{error}</div>}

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
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            shown={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
          />
          <Link href="/forgot-password" className={`${textLink} inline-flex min-h-10 sm:min-h-8 items-center text-sm`}>
            Forgot password?
          </Link>
        </div>

        <button type="submit" disabled={loading} className={`${buttonPrimary} w-full`}>
          {loading ? 'Signing in...' : 'Sign in'}
        </button>
      </form>

      <p className="mt-4 text-center text-sm text-gray-500 dark:text-gray-400">
        Don&apos;t have an account?{' '}
        <Link href="/signup" className={`${textLink} inline-block py-2 font-medium`}>
          Create one
        </Link>
      </p>

      <GoogleOAuthButton callbackUrl={callbackUrl} />
    </AuthShell>
  )
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  )
}

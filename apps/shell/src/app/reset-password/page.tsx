'use client'

import { useState, Suspense } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { config } from '@/lib/config'
import { AuthShell, PasswordInput, authLabel } from '@/components/AuthShell'
import { buttonPrimary, errorBox, textLink } from '@/lib/ui'

function ResetPasswordForm() {
  const searchParams = useSearchParams()
  const token = searchParams.get('token')

  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  if (!token) {
    return (
      <AuthShell title="Invalid reset link" description="This password reset link is missing or invalid.">
        <Link href="/forgot-password" className={`${buttonPrimary} w-full`}>
          Request a new link
        </Link>
      </AuthShell>
    )
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')

    if (password.length < 8) {
      setError('Use a password of at least 8 characters.')
      return
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match. Type the same one in both fields.')
      return
    }

    setLoading(true)

    try {
      const res = await fetch(`${config.apiUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password }),
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error || "Couldn't reset your password. Request a new link and try again.")
      }

      setSuccess(true)
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : "Couldn't reset your password. Check your connection and try again.")
    } finally {
      setLoading(false)
    }
  }

  if (success) {
    return (
      <AuthShell title="Password reset" description="Your password has been updated.">
        <Link href="/login" className={`${buttonPrimary} w-full`}>
          Sign in with your new password
        </Link>
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Set a new password" description="Choose a new password for your account.">
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && <div role="alert" className={errorBox}>{error}</div>}

        <div>
          <label htmlFor="password" className={authLabel}>
            New password
          </label>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            placeholder="At least 8 characters"
            shown={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
          />
        </div>

        <div>
          <label htmlFor="confirmPassword" className={authLabel}>
            Confirm password
          </label>
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            placeholder="Re-enter your password"
            shown={showPassword}
            onToggle={() => setShowPassword(!showPassword)}
          />
        </div>

        <button type="submit" disabled={loading} className={`${buttonPrimary} w-full`}>
          {loading ? 'Resetting...' : 'Reset password'}
        </button>
      </form>
      <p className="mt-3 text-center text-sm">
        <Link href="/forgot-password" className={`${textLink} inline-block py-2`}>
          Request a new link
        </Link>
      </p>
    </AuthShell>
  )
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<AuthShell title="Set a new password" />}>
      <ResetPasswordForm />
    </Suspense>
  )
}

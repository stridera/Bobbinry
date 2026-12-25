'use client'

import { useState } from 'react'
import Link from 'next/link'
import { config } from '@/lib/config'
import { AuthShell, authField, authLabel } from '@/components/AuthShell'
import { buttonPrimary, errorBox, textLink } from '@/lib/ui'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const res = await fetch(`${config.apiUrl}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || "Couldn't send the link. Try again.")
      }

      setSubmitted(true)
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : "Couldn't send the link. Check your connection and try again.")
    } finally {
      setLoading(false)
    }
  }

  const backToSignIn = (
    <p className="mt-3 text-center text-sm">
      <Link href="/login" className={`${textLink} inline-block py-2 font-medium`}>
        Back to sign in
      </Link>
    </p>
  )

  if (submitted) {
    return (
      <AuthShell title="Check your email" description="If an account exists with that email, we've sent a password reset link. It expires in 1 hour.">
        {backToSignIn}
      </AuthShell>
    )
  }

  return (
    <AuthShell title="Forgot your password?" description="Enter your email and we'll send you a link to reset your password.">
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

        <button type="submit" disabled={loading} className={`${buttonPrimary} w-full`}>
          {loading ? 'Sending...' : 'Send reset link'}
        </button>
      </form>
      {backToSignIn}
    </AuthShell>
  )
}

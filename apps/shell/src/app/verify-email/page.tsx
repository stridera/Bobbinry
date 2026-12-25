'use client'

import { Suspense, useState, useEffect, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'
import { useSession } from 'next-auth/react'
import Link from 'next/link'
import { config } from '@/lib/config'
import { AuthShell } from '@/components/AuthShell'
import { buttonPrimary, buttonSecondary, errorBox, textLink } from '@/lib/ui'

export default function VerifyEmailPage() {
  return (
    <Suspense fallback={<AuthShell title="Verify your email" />}>
      <VerifyEmailContent />
    </Suspense>
  )
}

function VerifyEmailContent() {
  const searchParams = useSearchParams()
  const router = useRouter()
  const { data: session, update: updateSession } = useSession()
  const token = searchParams.get('token')

  const [status, setStatus] = useState<'verifying' | 'success' | 'error' | 'check-email'>('check-email')
  const [error, setError] = useState('')
  const [resending, setResending] = useState(false)
  const [resendSuccess, setResendSuccess] = useState(false)
  const [resendError, setResendError] = useState('')

  const verifiedRef = useRef(false)

  useEffect(() => {
    if (!token || verifiedRef.current) return
    verifiedRef.current = true

    setStatus('verifying')
    fetch(`${config.apiUrl}/api/auth/verify-email?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const data = await res.json()
        if (res.ok) {
          setStatus('success')
          // Only update the current session if the verified user matches
          if (session?.user?.id === data.userId) {
            await updateSession({ emailVerified: true })
          }
          setTimeout(() => router.push('/dashboard'), 2000)
        } else {
          setStatus('error')
          setError(data.error || 'The link could not be verified. Request a new email.')
        }
      })
      .catch(() => {
        setStatus('error')
        setError("Couldn't verify your email. Check your connection and open the link again.")
      })
  }, [token]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleResend = async () => {
    if (!session?.apiToken) return
    setResending(true)
    setResendSuccess(false)
    setResendError('')

    try {
      const res = await fetch(`${config.apiUrl}/api/auth/resend-verification`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.apiToken}`,
        },
      })

      const data = await res.json()
      if (res.ok) {
        setResendSuccess(true)
      } else if (data.error === 'Email is already verified') {
        setStatus('success')
        await updateSession({ emailVerified: true })
        setTimeout(() => router.push('/dashboard'), 2000)
      } else {
        setResendError(data.error || "Couldn't send the email. Try again.")
      }
    } catch {
      setResendError("Couldn't send the email. Check your connection and try again.")
    } finally {
      setResending(false)
    }
  }

  const resend = session?.apiToken && (
    <div className="space-y-2">
      <button type="button" onClick={handleResend} disabled={resending} className={`${buttonSecondary} w-full`}>
        {resending ? 'Sending...' : 'Resend verification email'}
      </button>
      {resendSuccess && (
        <p role="status" className="text-green-700 dark:text-green-400 text-sm">Verification email sent.</p>
      )}
      {resendError && <p role="alert" className={errorBox}>{resendError}</p>}
    </div>
  )

  if (status === 'verifying') {
    return (
      <AuthShell title="Verifying your email">
        <div className="animate-spin w-8 h-8 border-2 border-blue-600 border-t-transparent rounded-full mx-auto" />
      </AuthShell>
    )
  }

  if (status === 'success') {
    return (
      <AuthShell title="Email verified" description="Taking you to your dashboard...">
        <Link href="/dashboard" className={`${buttonPrimary} w-full`}>
          Go to dashboard
        </Link>
      </AuthShell>
    )
  }

  if (status === 'error') {
    return (
      <AuthShell title="Verification failed">
        <p role="alert" className={`${errorBox} mb-4`}>{error}</p>
        {resend}
      </AuthShell>
    )
  }

  return (
    <AuthShell
      title="Check your email"
      description="We sent a verification link to your email address. Click it to verify your account and unlock all features."
    >
      {resend}
      <p className="mt-3 text-center text-sm">
        <Link href="/dashboard" className={`${textLink} inline-block py-2`}>
          Continue to dashboard
        </Link>
      </p>
    </AuthShell>
  )
}

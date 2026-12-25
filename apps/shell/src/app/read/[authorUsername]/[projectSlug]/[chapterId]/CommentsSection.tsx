import { useState, useEffect } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { loginHref } from '@/lib/auth-redirect'
import { LoadError } from '@/components/LoadError'
import { buttonPrimary, focusRing } from '@/lib/ui'
import type { ReaderThemeClasses } from './reader-theme'
import { MAX_REPLY_DEPTH, type Comment } from './types'

const POST_FAILED = "Couldn't post that. Your words are still here; try again."

interface CommentsSectionProps {
  theme: ReaderThemeClasses
  comments: Comment[]
  signedIn: boolean
  /** Resolves true when the server accepted the comment; the box clears on success. */
  onPost: (content: string, parentId?: string) => Promise<boolean>
  /** The list couldn't be fetched, so it must not read as "no comments". */
  loadFailed?: boolean
  onRetry?: () => void
}

/** Threaded comments. Owns the draft and reply-box state so the page does not have to. */
export function CommentsSection({ theme, comments, signedIn, onPost, loadFailed = false, onRetry }: CommentsSectionProps) {
  const { borderColor, mutedText, linkColor } = theme
  const pathname = usePathname()
  const [newComment, setNewComment] = useState('')
  const [replyingTo, setReplyingTo] = useState<string | null>(null)
  const [replyContent, setReplyContent] = useState('')
  const [posting, setPosting] = useState(false)
  // Which box the last post failed from: null for the top one.
  const [failedAt, setFailedAt] = useState<{ parentId: string | null } | null>(null)

  // Deep links from the author's dashboard arrive as #comment-<id>. Comments
  // load after the page, so the browser's own hash scroll fires too early.
  useEffect(() => {
    const hash = typeof window !== 'undefined' ? window.location.hash : ''
    if (!hash.startsWith('#comment-') || comments.length === 0) return
    const el = document.getElementById(hash.slice(1))
    if (!el) return
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
    el.classList.add('ring-2', 'ring-blue-400/60', 'rounded-md')
    const timer = setTimeout(() => el.classList.remove('ring-2', 'ring-blue-400/60', 'rounded-md'), 2500)
    return () => clearTimeout(timer)
  }, [comments])

  const post = async (parentId?: string) => {
    const content = (parentId ? replyContent : newComment).trim()
    if (!content || posting) return
    setPosting(true)
    setFailedAt(null)
    const ok = await onPost(content, parentId)
    setPosting(false)
    if (!ok) {
      setFailedAt({ parentId: parentId ?? null })
      return
    }
    if (parentId) {
      setReplyContent('')
      setReplyingTo(null)
    } else {
      setNewComment('')
    }
  }

  return (
    <div className={`mt-12 pt-6 border-t ${borderColor}`}>
      <h2 className="font-display text-lg font-semibold mb-4">
        {loadFailed && comments.length === 0 ? 'Comments' : `Comments (${comments.length})`}
      </h2>

      {signedIn ? (
        <div className="mb-6">
          <textarea
            value={newComment}
            onChange={e => setNewComment(e.target.value)}
            placeholder="Share your thoughts..."
            aria-label="Your comment"
            rows={3}
            className={`w-full px-3 py-2 border ${borderColor} bg-transparent rounded-lg text-sm resize-none ${focusRing}`}
          />
          {failedAt && failedAt.parentId === null && (
            <p role="alert" className={`mt-1 text-sm ${theme.errorText}`}>{POST_FAILED}</p>
          )}
          <div className="flex justify-end mt-2">
            <button
              type="button"
              onClick={() => post()}
              disabled={!newComment.trim() || posting}
              className={buttonPrimary}
            >
              Comment
            </button>
          </div>
        </div>
      ) : (
        <p className={`text-sm ${mutedText} mb-6`}>
          <Link href={loginHref(pathname)} className={`${linkColor} underline`}>Sign in</Link> to comment.
        </p>
      )}

      {loadFailed && (
        <LoadError message="Couldn't load comments." onRetry={() => onRetry?.()} tone={theme.errorBox} className="mb-4" />
      )}

      <div className="space-y-4">
        {comments.map(comment => (
          <CommentThread
            key={comment.id}
            comment={comment}
            depth={0}
            theme={theme}
            isLoggedIn={signedIn}
            replyingTo={replyingTo}
            replyContent={replyContent}
            onSetReplyingTo={setReplyingTo}
            onSetReplyContent={setReplyContent}
            onPostReply={post}
            posting={posting}
            failedReplyTo={failedAt?.parentId ?? null}
          />
        ))}
      </div>
    </div>
  )
}

interface CommentThreadProps {
  comment: Comment
  depth: number
  theme: ReaderThemeClasses
  isLoggedIn: boolean
  replyingTo: string | null
  replyContent: string
  onSetReplyingTo: (id: string | null) => void
  onSetReplyContent: (s: string) => void
  onPostReply: (parentId?: string) => void
  posting?: boolean
  failedReplyTo?: string | null
}

export function CommentThread({
  comment,
  depth,
  theme,
  isLoggedIn,
  replyingTo,
  replyContent,
  onSetReplyingTo,
  onSetReplyContent,
  onPostReply,
  posting = false,
  failedReplyTo = null,
}: CommentThreadProps) {
  const { mutedText, borderColor, contentColor } = theme
  const isReplying = replyingTo === comment.id

  return (
    <div className={depth > 0 ? `ml-6 pl-4 border-l-2 ${borderColor}` : ''}>
      <div id={`comment-${comment.id}`} className="text-sm scroll-mt-24 transition-shadow">
        <div className="flex items-center gap-2 mb-1">
          <span className="font-medium">{comment.authorName || 'Anonymous'}</span>
          <span className={`${mutedText} text-xs`}>
            {new Date(comment.createdAt).toLocaleDateString()}
          </span>
        </div>
        <p className={`${contentColor} whitespace-pre-line`}>{comment.content}</p>
        {isLoggedIn && depth < MAX_REPLY_DEPTH && (
          <button
            type="button"
            onClick={() => onSetReplyingTo(isReplying ? null : comment.id)}
            className={`${mutedText} inline-flex min-h-10 sm:min-h-7 min-w-10 items-center rounded-sm text-xs hover:underline ${focusRing}`}
          >
            {isReplying ? 'Cancel' : 'Reply'}
          </button>
        )}
        {isReplying && (
          <div className="mt-2 mb-2">
            <textarea
              value={replyContent}
              onChange={e => onSetReplyContent(e.target.value)}
              placeholder="Write a reply..."
              aria-label={`Reply to ${comment.authorName || 'Anonymous'}`}
              rows={2}
              className={`w-full px-3 py-2 border ${borderColor} bg-transparent rounded-lg text-sm resize-none ${focusRing}`}
            />
            {failedReplyTo === comment.id && (
              <p role="alert" className={`mt-1 text-sm ${theme.errorText}`}>{POST_FAILED}</p>
            )}
            <div className="flex justify-end mt-1 gap-2">
              <button
                type="button"
                onClick={() => onSetReplyingTo(null)}
                className={`min-h-10 sm:min-h-9 px-3 rounded-md text-sm ${mutedText} hover:underline ${focusRing}`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => onPostReply(comment.id)}
                disabled={!replyContent.trim() || posting}
                className={buttonPrimary}
              >
                Reply
              </button>
            </div>
          </div>
        )}
      </div>
      {comment.replies && comment.replies.length > 0 && (
        <div className="mt-3 space-y-3">
          {comment.replies.map(reply => (
            <CommentThread
              key={reply.id}
              comment={reply}
              depth={depth + 1}
              theme={theme}
              isLoggedIn={isLoggedIn}
              replyingTo={replyingTo}
              replyContent={replyContent}
              onSetReplyingTo={onSetReplyingTo}
              onSetReplyContent={onSetReplyContent}
              onPostReply={onPostReply}
              posting={posting}
              failedReplyTo={failedReplyTo}
            />
          ))}
        </div>
      )}
    </div>
  )
}

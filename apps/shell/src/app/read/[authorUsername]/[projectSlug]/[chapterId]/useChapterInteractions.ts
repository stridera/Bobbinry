import { useCallback, useEffect, useRef, useState } from 'react'
import { trackEvent } from '@bobbinry/sdk'
import { readerApi } from './reader-api'
import type { Comment, ReactionCount } from './types'

interface UseChapterInteractionsArgs {
  chapterId: string | null
  projectId: string | null
  apiToken: string | undefined
}

/** Reactions and threaded comments for the loaded chapter. */
export function useChapterInteractions({ chapterId, projectId, apiToken }: UseChapterInteractionsArgs) {
  const [reactions, setReactions] = useState<ReactionCount[]>([])
  const [comments, setComments] = useState<Comment[]>([])
  const [reactionsFailed, setReactionsFailed] = useState(false)
  const [commentsFailed, setCommentsFailed] = useState(false)

  // The chapter and session on screen, and the newest request for each list.
  // Every load checks both, so a slow answer can't replace a newer one.
  const scope = `${chapterId}|${apiToken}`
  const latest = useRef({ scope, reactions: 0, comments: 0 })

  const loadReactions = useCallback(async () => {
    if (!chapterId || latest.current.scope !== scope) return
    const request = ++latest.current.reactions
    const fresh = await readerApi.fetchReactions(chapterId, apiToken).catch(() => null)
    if (latest.current.scope !== scope || latest.current.reactions !== request) return
    if (fresh) setReactions(fresh)
    setReactionsFailed(!fresh)
  }, [chapterId, apiToken, scope])

  const loadComments = useCallback(async () => {
    if (!chapterId || latest.current.scope !== scope) return
    const request = ++latest.current.comments
    const fresh = await readerApi.fetchComments(chapterId, apiToken).catch(() => null)
    if (latest.current.scope !== scope || latest.current.comments !== request) return
    if (fresh) setComments(fresh)
    setCommentsFailed(!fresh)
  }, [chapterId, apiToken, scope])

  useEffect(() => {
    latest.current.scope = scope
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch
    void loadReactions()
    void loadComments()
  }, [scope, loadReactions, loadComments])

  /** Resolves false when the server didn't take it. */
  const toggleReaction = useCallback(async (reactionType: string): Promise<boolean> => {
    if (!apiToken || !chapterId) return false
    try {
      const action = await readerApi.toggleReaction(chapterId, apiToken, reactionType)
      if (!action) return false
      // The endpoint toggles, so only count the adds — otherwise removing a
      // reaction would register as engagement.
      if (action === 'added') {
        trackEvent('reaction_added', { projectId, chapterId, reactionType })
      }
      await loadReactions()
      return true
    } catch {
      return false
    }
  }, [apiToken, chapterId, projectId, loadReactions])

  const postComment = useCallback(async (content: string, parentId?: string): Promise<boolean> => {
    if (!apiToken || !chapterId || !content.trim()) return false
    try {
      const ok = await readerApi.postComment(chapterId, apiToken, content.trim(), parentId)
      if (!ok) return false
      trackEvent('comment_posted', { projectId, chapterId, isReply: !!parentId })
      await loadComments()
      return true
    } catch {
      return false
    }
  }, [apiToken, chapterId, projectId, loadComments])

  return {
    reactions, comments, toggleReaction, postComment,
    reactionsFailed, commentsFailed, reloadReactions: loadReactions, reloadComments: loadComments,
  }
}

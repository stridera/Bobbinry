import { FastifyPluginAsync } from 'fastify'
import { getStripe } from '../lib/stripe'
import { db } from '../db/connection'
import {
  subscriptions,
  subscriptionPayments,
  subscriptionTiers,
  discountCodes,
  accessGrants,
  users,
  userProfiles,
  projects,
  notifications,
  userNotificationPreferences
} from '../db/schema'
import { eq, and, or, desc, sql, isNull } from 'drizzle-orm'
import { requireAuth, requireSelf, requireOwner, denyApiKeyAuth } from '../middleware/auth'
import { sendEmail } from '../lib/email'
import { isUuid as isValidUUID } from '../lib/slugs'
import { downgradeAfterSubscriptionsEnd } from '../lib/author-subscriptions'

const subscriptionsPlugin: FastifyPluginAsync = async (fastify) => {
  // ============================================================================
  // SUBSCRIPTION MANAGEMENT ROUTES
  // ============================================================================

  // Get subscriptions for a user (as subscriber)
  fastify.get<{
    Params: { userId: string }
    Querystring: { status?: string }
  }>('/users/:userId/subscriptions', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { userId } = request.params
      const { status } = request.query

      if (!requireSelf(request, reply, userId)) return

      if (!isValidUUID(userId)) {
        return reply.status(400).send({ error: 'Invalid user ID format' })
      }

      const whereConditions = status
        ? and(eq(subscriptions.subscriberId, userId), eq(subscriptions.status, status))
        : eq(subscriptions.subscriberId, userId)

      const subs = await db
        .select({
          subscription: subscriptions,
          tier: subscriptionTiers,
          author: users
        })
        .from(subscriptions)
        .leftJoin(subscriptionTiers, eq(subscriptions.tierId, subscriptionTiers.id))
        .leftJoin(users, eq(subscriptions.authorId, users.id))
        .where(whereConditions)
        .orderBy(desc(subscriptions.createdAt))

      return reply.status(200).send({ subscriptions: subs })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to fetch subscriptions' })
    }
  })

  // Get subscribers for an author (author-only)
  fastify.get<{
    Params: { authorId: string }
    Querystring: { status?: string; tierId?: string }
  }>('/authors/:authorId/subscribers', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { authorId } = request.params
      const { status, tierId } = request.query

      if (!isValidUUID(authorId)) {
        return reply.status(400).send({ error: 'Invalid author ID format' })
      }

      // Only the author can view their subscriber list
      if (!requireSelf(request, reply, authorId)) return

      if (tierId && !isValidUUID(tierId)) {
        return reply.status(400).send({ error: 'Invalid tier ID format' })
      }

      const conditions = [eq(subscriptions.authorId, authorId)]
      if (status) {
        conditions.push(eq(subscriptions.status, status))
      }
      if (tierId) {
        conditions.push(eq(subscriptions.tierId, tierId))
      }

      const subscribers = await db
        .select({
          subscription: subscriptions,
          subscriber: users,
          tier: subscriptionTiers
        })
        .from(subscriptions)
        .leftJoin(users, eq(subscriptions.subscriberId, users.id))
        .leftJoin(subscriptionTiers, eq(subscriptions.tierId, subscriptionTiers.id))
        .where(and(...conditions))
        .orderBy(desc(subscriptions.createdAt))

      return reply.status(200).send({ subscribers })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to fetch subscribers' })
    }
  })

  // Create subscription (placeholder - Stripe integration needed)
  fastify.post<{
    Params: { userId: string }
    Body: {
      authorId: string
      tierId: string
      paymentMethodId?: string // Stripe payment method
      discountCode?: string
    }
  }>('/users/:userId/subscribe', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { userId } = request.params
      const { authorId, tierId, discountCode } = request.body

      if (!requireSelf(request, reply, userId)) return

      if (!isValidUUID(userId) || !isValidUUID(authorId) || !isValidUUID(tierId)) {
        return reply.status(400).send({ error: 'Invalid ID format' })
      }

      // Verify tier exists
      const tier = await db
        .select()
        .from(subscriptionTiers)
        .where(and(
          eq(subscriptionTiers.id, tierId),
          eq(subscriptionTiers.authorId, authorId)
        ))
        .limit(1)

      if (tier.length === 0) {
        return reply.status(404).send({ error: 'Subscription tier not found' })
      }

      // Guard: paid tiers must use Stripe checkout
      const tierPrice = parseFloat(tier[0]!.priceMonthly || '0')
      if (tierPrice > 0) {
        return reply.status(400).send({ error: 'Use Stripe checkout for paid tiers', useCheckout: true })
      }

      // Check for existing active subscription
      const existing = await db
        .select()
        .from(subscriptions)
        .where(and(
          eq(subscriptions.subscriberId, userId),
          eq(subscriptions.authorId, authorId),
          or(
            eq(subscriptions.status, 'active'),
            eq(subscriptions.status, 'past_due')
          )
        ))
        .limit(1)

      if (existing.length > 0) {
        return reply.status(400).send({ error: 'Already subscribed to this author' })
      }

      // Validate discount code if provided
      if (discountCode) {
        const code = await db
          .select()
          .from(discountCodes)
          .where(and(
            eq(discountCodes.code, discountCode),
            eq(discountCodes.authorId, authorId),
            eq(discountCodes.isActive, true)
          ))
          .limit(1)

        if (code.length === 0) {
          return reply.status(400).send({ error: 'Invalid discount code' })
        }

        const discount = code[0]!

        // Check if code is expired
        if (discount.expiresAt && new Date(discount.expiresAt) < new Date()) {
          return reply.status(400).send({ error: 'Discount code has expired' })
        }

        // Check max uses
        if (discount.maxUses) {
          if (discount.currentUses >= discount.maxUses) {
            return reply.status(400).send({ error: 'Discount code has reached maximum uses' })
          }
        }
      }

      // Free tiers: no Stripe subscription needed — just track the relationship locally.
      // Paid tiers are rejected above and must go through Stripe checkout.
      const now = new Date()
      const nextMonth = new Date(now)
      nextMonth.setMonth(nextMonth.getMonth() + 1)

      const [subscription] = await db
        .insert(subscriptions)
        .values({
          subscriberId: userId,
          authorId,
          tierId,
          status: 'active',
          currentPeriodStart: now,
          currentPeriodEnd: nextMonth,
          cancelAtPeriodEnd: false,
          stripeSubscriptionId: null,
          patreonMemberId: null
        })
        .returning()

      // Increment discount code usage if used
      if (discountCode) {
        await db
          .update(discountCodes)
          .set({
            currentUses: sql`CAST(${discountCodes.currentUses} AS INTEGER) + 1`
          })
          .where(eq(discountCodes.code, discountCode))
      }

      // Notify author of new subscriber (fire-and-forget)
      ;(async () => {
        const [subscriber] = await db
          .select({ name: users.name })
          .from(users)
          .where(eq(users.id, userId))
          .limit(1)

        const subscriberName = subscriber?.name || 'Someone'
        const tierName = tier[0]!.name || 'a tier'

        // Insert in-app notification
        await db.insert(notifications).values({
          recipientId: authorId,
          actorId: userId,
          type: 'new_subscriber',
          title: `${subscriberName} subscribed to "${tierName}"`,
          metadata: {
            tierId,
            tierName,
            url: `/dashboard`,
          },
        })

        // Send email if enabled
        const [prefs] = await db
          .select({ emailNewSubscriber: userNotificationPreferences.emailNewSubscriber })
          .from(userNotificationPreferences)
          .where(eq(userNotificationPreferences.userId, authorId))
          .limit(1)

        if (!prefs || prefs.emailNewSubscriber) {
          const [author] = await db
            .select({ email: users.email })
            .from(users)
            .where(eq(users.id, authorId))
            .limit(1)

          if (author) {
            await sendEmail({
              to: author.email,
              subject: `${subscriberName} subscribed to "${tierName}"`,
              html: `<p><strong>${subscriberName}</strong> subscribed to your <strong>${tierName}</strong> tier.</p><p><a href="https://bobbinry.com/dashboard">View your dashboard &rarr;</a></p>`,
              text: `${subscriberName} subscribed to your "${tierName}" tier. View your dashboard at https://bobbinry.com/dashboard`,
            })
          }
        }
      })().catch(err => {
        fastify.log.warn({ err }, 'Failed to send new subscriber notification')
      })

      return reply.status(201).send({
        subscription,
        message: 'Subscription created successfully'
      })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to create subscription' })
    }
  })

  // Update subscription (change tier, cancel, etc.)
  fastify.put<{
    Params: { subscriptionId: string }
    Body: {
      tierId?: string
      cancelAtPeriodEnd?: boolean
    }
  }>('/subscriptions/:subscriptionId', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { subscriptionId } = request.params
      const { tierId, cancelAtPeriodEnd } = request.body

      if (!isValidUUID(subscriptionId)) {
        return reply.status(400).send({ error: 'Invalid subscription ID format' })
      }

      // Get current subscription and verify ownership
      const current = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, subscriptionId))
        .limit(1)

      if (current.length === 0) {
        return reply.status(404).send({ error: 'Subscription not found' })
      }

      // Only the subscriber can modify their own subscription
      if (current[0]!.subscriberId !== request.user!.id) {
        return reply.status(403).send({ error: 'You can only modify your own subscriptions' })
      }

      const updateData: any = {}
      const stripe = current[0]!.stripeSubscriptionId ? getStripe() : null

      // Change tier
      if (tierId) {
        if (!isValidUUID(tierId)) {
          return reply.status(400).send({ error: 'Invalid tier ID format' })
        }

        // Verify tier belongs to same author
        const tier = await db
          .select()
          .from(subscriptionTiers)
          .where(and(
            eq(subscriptionTiers.id, tierId),
            eq(subscriptionTiers.authorId, current[0]!.authorId)
          ))
          .limit(1)

        if (tier.length === 0) {
          return reply.status(400).send({ error: 'Invalid tier for this author' })
        }

        // Get current tier level to determine upgrade vs downgrade
        const [currentTier] = await db
          .select({ tierLevel: subscriptionTiers.tierLevel })
          .from(subscriptionTiers)
          .where(eq(subscriptionTiers.id, current[0]!.tierId))
          .limit(1)

        const oldLevel = currentTier?.tierLevel ?? 0
        const newLevel = tier[0]!.tierLevel ?? 0
        const isUpgrade = newLevel > oldLevel

        if (!isUpgrade) {
          // Downgrades are deferred — keep current access until period ends
          return reply.status(400).send({
            error: 'Downgrades take effect at the end of your current billing period. Use cancelAtPeriodEnd and resubscribe at the new tier.',
          })
        }

        updateData.tierId = tierId

        // Upgrades: swap immediately with prorated charge for the delta
        if (stripe) {
          const stripeSub = await stripe.subscriptions.retrieve(current[0]!.stripeSubscriptionId!)
          const currentItem = stripeSub.items.data[0]
          if (!currentItem) {
            return reply.status(500).send({ error: 'Stripe subscription has no items' })
          }

          // Tiers only carry monthly/yearly prices; anything else falls back to
          // monthly (also narrows Stripe's open string union for prices.create).
          const interval = currentItem.price.recurring?.interval === 'year' ? 'year' : 'month'
          const price = interval === 'year'
            ? Math.round(parseFloat(tier[0]!.priceYearly || '0') * 100)
            : Math.round(parseFloat(tier[0]!.priceMonthly || '0') * 100)

          if (price <= 0) {
            return reply.status(400).send({ error: 'New tier has no price set for current billing interval' })
          }

          const newPrice = await stripe.prices.create({
            currency: 'usd',
            unit_amount: price,
            recurring: { interval },
            product_data: {
              name: tier[0]!.name,
              ...(tier[0]!.description ? { description: tier[0]!.description } : {}),
            },
          })

          await stripe.subscriptions.update(current[0]!.stripeSubscriptionId!, {
            items: [{ id: currentItem.id, price: newPrice.id }],
            metadata: {
              ...stripeSub.metadata,
              bobbinry_tier_id: tierId,
            },
            proration_behavior: 'create_prorations',
          })
        }
      }


      // Cancel subscription at period end (or undo pending cancellation)
      if (typeof cancelAtPeriodEnd === 'boolean') {
        updateData.cancelAtPeriodEnd = cancelAtPeriodEnd

        if (stripe) {
          await stripe.subscriptions.update(current[0]!.stripeSubscriptionId!, {
            cancel_at_period_end: cancelAtPeriodEnd,
          })
        }
      }

      const [updated] = await db
        .update(subscriptions)
        .set({
          ...updateData,
          updatedAt: new Date()
        })
        .where(eq(subscriptions.id, subscriptionId))
        .returning()

      return reply.status(200).send({ subscription: updated })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to update subscription' })
    }
  })

  // Force-cancel subscription immediately (admin only — for bans/rule violations)
  fastify.delete<{
    Params: { subscriptionId: string }
  }>('/subscriptions/:subscriptionId', {
    preHandler: [requireAuth, requireOwner, denyApiKeyAuth]
  }, async (request, reply) => {
    try {
      const { subscriptionId } = request.params

      if (!isValidUUID(subscriptionId)) {
        return reply.status(400).send({ error: 'Invalid subscription ID format' })
      }

      const [current] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, subscriptionId))
        .limit(1)

      if (!current) {
        return reply.status(404).send({ error: 'Subscription not found' })
      }

      // Cancel in Stripe first — if this fails, don't update locally
      if (current.stripeSubscriptionId) {
        const stripe = getStripe()
        if (stripe) {
          await stripe.subscriptions.cancel(current.stripeSubscriptionId)
        }
      }

      const [canceled] = await db
        .update(subscriptions)
        .set({
          status: 'canceled',
          cancelAtPeriodEnd: false,
          updatedAt: new Date()
        })
        .where(eq(subscriptions.id, subscriptionId))
        .returning()

      if (!canceled) {
        return reply.status(404).send({ error: 'Subscription not found' })
      }

      await downgradeAfterSubscriptionsEnd([canceled.authorId])

      return reply.status(200).send({
        subscription: canceled,
        message: 'Subscription force-canceled by admin'
      })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to cancel subscription' })
    }
  })

  // ============================================================================
  // PAYMENT HISTORY ROUTES
  // ============================================================================

  // Get payment history for a subscription
  fastify.get<{
    Params: { subscriptionId: string }
  }>('/subscriptions/:subscriptionId/payments', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { subscriptionId } = request.params

      if (!isValidUUID(subscriptionId)) {
        return reply.status(400).send({ error: 'Invalid subscription ID format' })
      }

      // Verify the requester owns this subscription
      const [sub] = await db
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.id, subscriptionId))
        .limit(1)

      if (!sub) {
        return reply.status(404).send({ error: 'Subscription not found' })
      }

      if (sub.subscriberId !== request.user!.id && sub.authorId !== request.user!.id) {
        return reply.status(403).send({ error: 'Access denied' })
      }

      const payments = await db
        .select()
        .from(subscriptionPayments)
        .where(eq(subscriptionPayments.subscriptionId, subscriptionId))
        .orderBy(desc(subscriptionPayments.createdAt))

      return reply.status(200).send({ payments })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to fetch payment history' })
    }
  })

  // Get all payments for a user (as subscriber)
  fastify.get<{
    Params: { userId: string }
    Querystring: { status?: string }
  }>('/users/:userId/payments', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { userId } = request.params
      const { status } = request.query

      if (!requireSelf(request, reply, userId)) return

      if (!isValidUUID(userId)) {
        return reply.status(400).send({ error: 'Invalid user ID format' })
      }

      // Get user's subscriptions
      const userSubs = await db
        .select({ id: subscriptions.id })
        .from(subscriptions)
        .where(eq(subscriptions.subscriberId, userId))

      const subIds = userSubs.map(s => s.id)

      if (subIds.length === 0) {
        return reply.status(200).send({ payments: [] })
      }

      const whereConditions = status
        ? and(
            sql`${subscriptionPayments.subscriptionId} IN ${sql.raw(`(${subIds.map(() => '?').join(', ')})`)}`,
            eq(subscriptionPayments.status, status)
          )
        : sql`${subscriptionPayments.subscriptionId} IN ${sql.raw(`(${subIds.map(() => '?').join(', ')})`)}`;

      const payments = await db
        .select({
          payment: subscriptionPayments,
          subscription: subscriptions,
          author: users
        })
        .from(subscriptionPayments)
        .leftJoin(subscriptions, eq(subscriptionPayments.subscriptionId, subscriptions.id))
        .leftJoin(users, eq(subscriptions.authorId, users.id))
        .where(whereConditions)
        .orderBy(desc(subscriptionPayments.createdAt))

      return reply.status(200).send({ payments })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to fetch payments' })
    }
  })

  // ============================================================================
  // DISCOUNT CODE ROUTES
  // ============================================================================

  // Get discount codes for an author
  fastify.get<{
    Params: { authorId: string }
    Querystring: { active?: string; projectId?: string }
  }>('/authors/:authorId/discount-codes', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { authorId } = request.params
      const { active, projectId } = request.query

      if (!isValidUUID(authorId)) {
        return reply.status(400).send({ error: 'Invalid author ID format' })
      }

      if (!requireSelf(request, reply, authorId)) return

      const conditions = [eq(discountCodes.authorId, authorId)]
      if (active === 'true') {
        conditions.push(eq(discountCodes.isActive, true))
      }
      if (projectId) {
        if (!isValidUUID(projectId)) {
          return reply.status(400).send({ error: 'Invalid project ID format' })
        }
        // Show codes for this project + author-wide codes
        conditions.push(or(eq(discountCodes.projectId, projectId), isNull(discountCodes.projectId))!)
      }

      const codes = await db
        .select()
        .from(discountCodes)
        .where(and(...conditions))
        .orderBy(desc(discountCodes.createdAt))

      return reply.status(200).send({ discountCodes: codes })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to fetch discount codes' })
    }
  })

  // Create discount code
  fastify.post<{
    Params: { authorId: string }
    Body: {
      code: string
      discountType: 'percent' | 'fixed_amount' | 'free_trial'
      discountValue: string
      maxUses?: string
      expiresAt?: string
      projectId?: string
    }
  }>('/authors/:authorId/discount-codes', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { authorId } = request.params
      const { code, discountType, discountValue, maxUses, expiresAt, projectId } = request.body

      if (!isValidUUID(authorId)) {
        return reply.status(400).send({ error: 'Invalid author ID format' })
      }

      if (!requireSelf(request, reply, authorId)) return

      if (!code || code.trim().length === 0) {
        return reply.status(400).send({ error: 'Code is required' })
      }

      // Validate projectId belongs to author if provided
      if (projectId) {
        if (!isValidUUID(projectId)) {
          return reply.status(400).send({ error: 'Invalid project ID format' })
        }
        const [project] = await db
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.id, projectId), eq(projects.ownerId, authorId)))
          .limit(1)
        if (!project) {
          return reply.status(400).send({ error: 'Project not found or does not belong to you' })
        }
      }

      // Check if code already exists
      const existing = await db
        .select()
        .from(discountCodes)
        .where(eq(discountCodes.code, code.toUpperCase()))
        .limit(1)

      if (existing.length > 0) {
        return reply.status(400).send({ error: 'Code already exists' })
      }

      const [discountCode] = await db
        .insert(discountCodes)
        .values({
          authorId,
          projectId: projectId || null,
          code: code.toUpperCase(),
          discountType,
          discountValue,
          maxUses: maxUses ? Number(maxUses) : null,
          currentUses: 0,
          expiresAt: expiresAt ? new Date(expiresAt) : null,
          isActive: true
        })
        .returning()

      return reply.status(201).send({ discountCode })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to create discount code' })
    }
  })

  // Update discount code
  fastify.put<{
    Params: { codeId: string }
    Body: {
      isActive?: boolean
      maxUses?: string
      expiresAt?: string
    }
  }>('/discount-codes/:codeId', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { codeId } = request.params
      const updateData = request.body

      if (!isValidUUID(codeId)) {
        return reply.status(400).send({ error: 'Invalid code ID format' })
      }

      // Verify the author owns this discount code
      const [existing] = await db
        .select()
        .from(discountCodes)
        .where(eq(discountCodes.id, codeId))
        .limit(1)

      if (!existing) {
        return reply.status(404).send({ error: 'Discount code not found' })
      }

      if (existing.authorId !== request.user!.id) {
        return reply.status(403).send({ error: 'You can only modify your own discount codes' })
      }

      const [updated] = await db
        .update(discountCodes)
        .set({
          isActive: updateData.isActive,
          maxUses: updateData.maxUses ? Number(updateData.maxUses) : undefined,
          expiresAt: updateData.expiresAt ? new Date(updateData.expiresAt) : undefined,
          updatedAt: new Date()
        })
        .where(eq(discountCodes.id, codeId))
        .returning()

      if (!updated) {
        return reply.status(404).send({ error: 'Discount code not found' })
      }

      return reply.status(200).send({ discountCode: updated })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to update discount code' })
    }
  })

  // Delete discount code
  fastify.delete<{
    Params: { codeId: string }
  }>('/discount-codes/:codeId', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { codeId } = request.params

      if (!isValidUUID(codeId)) {
        return reply.status(400).send({ error: 'Invalid code ID format' })
      }

      // Verify the author owns this discount code
      const [existing] = await db
        .select()
        .from(discountCodes)
        .where(eq(discountCodes.id, codeId))
        .limit(1)

      if (!existing) {
        return reply.status(404).send({ error: 'Discount code not found' })
      }

      if (existing.authorId !== request.user!.id) {
        return reply.status(403).send({ error: 'You can only delete your own discount codes' })
      }

      await db
        .delete(discountCodes)
        .where(eq(discountCodes.id, codeId))

      return reply.status(200).send({ success: true })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to delete discount code' })
    }
  })

  // Validate discount code
  fastify.post<{
    Body: {
      code: string
      authorId: string
      projectId?: string
    }
  }>('/discount-codes/validate', async (request, reply) => {
    try {
      const { code, authorId, projectId } = request.body

      if (!code || !authorId) {
        return reply.status(400).send({ error: 'Code and authorId are required' })
      }

      if (!isValidUUID(authorId)) {
        return reply.status(400).send({ error: 'Invalid author ID format' })
      }

      if (projectId && !isValidUUID(projectId)) {
        return reply.status(400).send({ error: 'Invalid project ID format' })
      }

      const discountCode = await db
        .select()
        .from(discountCodes)
        .where(and(
          eq(discountCodes.code, code.toUpperCase()),
          eq(discountCodes.authorId, authorId),
          eq(discountCodes.isActive, true)
        ))
        .limit(1)

      if (discountCode.length === 0) {
        return reply.status(404).send({ valid: false, error: 'Invalid code' })
      }

      const discount = discountCode[0]!

      // Check project scope: per-project codes only valid for their project
      if (discount.projectId && projectId && discount.projectId !== projectId) {
        return reply.status(400).send({ valid: false, error: 'Code is not valid for this project' })
      }

      // Check expiration
      if (discount.expiresAt && new Date(discount.expiresAt) < new Date()) {
        return reply.status(400).send({ valid: false, error: 'Code has expired' })
      }

      // Check max uses
      if (discount.maxUses) {
        if (discount.currentUses >= discount.maxUses) {
          return reply.status(400).send({ valid: false, error: 'Code has reached maximum uses' })
        }
      }

      return reply.status(200).send({
        valid: true,
        discountCode: discount
      })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to validate discount code' })
    }
  })

  // ============================================================================
  // ACCESS GRANT ROUTES (Gifts, Comps)
  // ============================================================================

  // Get access grants for a user
  fastify.get<{
    Params: { userId: string }
    Querystring: { type?: string; active?: string }
  }>('/users/:userId/access-grants', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { userId } = request.params
      const { type, active } = request.query

      if (!requireSelf(request, reply, userId)) return

      if (!isValidUUID(userId)) {
        return reply.status(400).send({ error: 'Invalid user ID format' })
      }

      const conditions = [eq(accessGrants.grantedTo, userId)]
      if (type) {
        conditions.push(eq(accessGrants.grantType, type))
      }
      if (active === 'true') {
        conditions.push(eq(accessGrants.isActive, true))
      }

      const grants = await db
        .select({
          grant: accessGrants,
          author: users
        })
        .from(accessGrants)
        .leftJoin(users, eq(accessGrants.authorId, users.id))
        .where(and(...conditions))
        .orderBy(desc(accessGrants.createdAt))

      return reply.status(200).send({ accessGrants: grants })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to fetch access grants' })
    }
  })

  // Get access grants created BY an author (for author management UI)
  fastify.get<{
    Params: { authorId: string }
    Querystring: { projectId?: string; active?: string }
  }>('/authors/:authorId/access-grants', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { authorId } = request.params
      const { projectId, active } = request.query

      if (!isValidUUID(authorId)) {
        return reply.status(400).send({ error: 'Invalid author ID format' })
      }

      if (!requireSelf(request, reply, authorId)) return

      const conditions = [eq(accessGrants.authorId, authorId)]
      if (projectId) {
        if (!isValidUUID(projectId)) {
          return reply.status(400).send({ error: 'Invalid project ID format' })
        }
        conditions.push(or(eq(accessGrants.projectId, projectId), isNull(accessGrants.projectId))!)
      }
      if (active === 'true') {
        conditions.push(eq(accessGrants.isActive, true))
      }

      const grants = await db
        .select({
          grant: accessGrants,
          user: {
            id: users.id,
            name: users.name,
            email: users.email,
            username: userProfiles.username
          }
        })
        .from(accessGrants)
        .leftJoin(users, eq(accessGrants.grantedTo, users.id))
        .leftJoin(userProfiles, eq(accessGrants.grantedTo, userProfiles.userId))
        .where(and(...conditions))
        .orderBy(desc(accessGrants.createdAt))

      return reply.status(200).send({ accessGrants: grants })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to fetch access grants' })
    }
  })

  // Create access grant (gift subscription, comp access)
  fastify.post<{
    Params: { authorId: string }
    Body: {
      grantedTo: string
      projectId?: string
      grantType: 'gift' | 'comp' | 'beta' | 'promotional'
      expiresAt?: string
      reason?: string
    }
  }>('/authors/:authorId/access-grants', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { authorId } = request.params
      const { grantedTo, projectId, grantType, expiresAt, reason } = request.body

      if (!requireSelf(request, reply, authorId)) return

      if (!isValidUUID(authorId) || !isValidUUID(grantedTo)) {
        return reply.status(400).send({ error: 'Invalid ID format' })
      }

      if (projectId && !isValidUUID(projectId)) {
        return reply.status(400).send({ error: 'Invalid project ID format' })
      }

      if (!['gift', 'comp', 'beta', 'promotional'].includes(grantType)) {
        return reply.status(400).send({ error: 'Invalid grant type' })
      }

      // A grant can only name one of the granting author's own projects.
      if (projectId) {
        const [project] = await db
          .select({ id: projects.id })
          .from(projects)
          .where(and(eq(projects.id, projectId), eq(projects.ownerId, authorId), isNull(projects.deletedAt)))
          .limit(1)
        if (!project) {
          return reply.status(404).send({ error: 'Project not found' })
        }
      }

      const [grant] = await db
        .insert(accessGrants)
        .values({
          grantedTo,
          authorId,
          projectId: projectId || null,
          grantType,
          expiresAt: expiresAt ? new Date(expiresAt) : null,
          grantedBy: authorId, // Assuming author is granting
          reason,
          isActive: true
        })
        .returning()

      return reply.status(201).send({ accessGrant: grant })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to create access grant' })
    }
  })

  // Revoke access grant
  fastify.delete<{
    Params: { grantId: string }
  }>('/access-grants/:grantId', {
    preHandler: requireAuth
  }, async (request, reply) => {
    try {
      const { grantId } = request.params

      if (!isValidUUID(grantId)) {
        return reply.status(400).send({ error: 'Invalid grant ID format' })
      }

      // Verify the author owns this grant
      const [existing] = await db
        .select()
        .from(accessGrants)
        .where(eq(accessGrants.id, grantId))
        .limit(1)

      if (!existing) {
        return reply.status(404).send({ error: 'Access grant not found' })
      }

      if (existing.authorId !== request.user!.id) {
        return reply.status(403).send({ error: 'You can only revoke your own access grants' })
      }

      const [revoked] = await db
        .update(accessGrants)
        .set({ isActive: false })
        .where(eq(accessGrants.id, grantId))
        .returning()

      if (!revoked) {
        return reply.status(404).send({ error: 'Access grant not found' })
      }

      return reply.status(200).send({ accessGrant: revoked })
    } catch (error) {
      fastify.log.error(error)
      return reply.status(500).send({ error: 'Failed to revoke access grant' })
    }
  })
}

export default subscriptionsPlugin

import { Router, Response } from 'express';
import { z } from 'zod';
import { authenticateJwt, requireRoles, type AuthenticatedRequest } from '../../middleware/auth.middleware.js';
import { tenantRateLimiter } from '../../middleware/rate-limiter.middleware.js';
import { CommerceOrderService } from './commerce-order.service.js';
import { orderStatusSchema } from '@ai-saas/shared';
import { diagnosticError, diagnosticLog } from '../../utils/diagnostic-log.js';
import { withTenantContext } from '@ai-saas/shared';

export const commerceRouter = Router();
commerceRouter.use(authenticateJwt, tenantRateLimiter);

function fail(req: AuthenticatedRequest, res: Response, error: unknown) {
  const validation = (error as any)?.name === 'ZodError';
  const status = validation ? 400 : Number((error as any)?.statusCode) || 400;
  diagnosticLog('commerce_request_failed', {
    ...diagnosticError(error),
    method: req.method,
    endpoint: req.path,
    request_id: String(req.header('X-Request-ID') || ''),
    tenant_id: req.tenantId || null,
    user_id: req.user?.userId || null,
    status_code: status,
  });
  res.status(status).json({ error: validation ? 'Validation Error' : (error as Error).message });
}

// 1. List Orders
commerceRouter.get('/orders', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const status = req.query.status ? orderStatusSchema.parse(req.query.status) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    const offset = req.query.offset ? Number(req.query.offset) : 0;
    const result = await CommerceOrderService.listOrders(req.tenantId!, { status, limit, offset });
    res.json(result);
  } catch (e) {
    fail(req, res, e);
  }
});

// 2. Get Single Order Detail
commerceRouter.get('/orders/:id', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const order = await CommerceOrderService.getOrderWithDetails(req.tenantId!, id);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    res.json({ order });
  } catch (e) {
    fail(req, res, e);
  }
});

// 3. Approve Payment (Merchant Manual Review Confirmation)
const approvePaymentSchema = z.object({
  notes: z.string().max(500).optional(),
  verifiedAmount: z.number().positive().optional(),
  transactionReference: z.string().max(128).optional(),
});

commerceRouter.post('/orders/:id/approve-payment', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const body = approvePaymentSchema.parse(req.body);

    const order = await CommerceOrderService.getOrderWithDetails(req.tenantId!, id);
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    // Deterministic state machine update: payment_review -> payment_verified -> confirmed
    if (order.status === 'pending_payment') {
      await CommerceOrderService.transitionStatus(req.tenantId!, id, 'payment_review');
    }
    await CommerceOrderService.transitionStatus(req.tenantId!, id, 'payment_verified', {
      approved_by_user_id: req.user!.userId,
      approved_at: new Date().toISOString(),
      notes: body.notes || 'Merchant manual approval',
      verified_amount: body.verifiedAmount || order.total_amount,
      manual_approval: true,
    });
    const confirmed = await CommerceOrderService.transitionStatus(req.tenantId!, id, 'confirmed');

    // Also update any pending bank slip verification record
    await withTenantContext(req.tenantId!, async (sql: any) => {
      await sql`
        UPDATE bank_slip_verifications
        SET verification_status = 'verified',
            reviewed_by = ${req.user!.userId},
            reviewed_at = CURRENT_TIMESTAMP,
            review_notes = ${body.notes || 'Approved by merchant'}
        WHERE tenant_id = ${req.tenantId!} AND order_id = ${id}
      `;
    });

    res.json({ order: confirmed });
  } catch (e) {
    fail(req, res, e);
  }
});

// 4. Reject Payment
const rejectPaymentSchema = z.object({
  reason: z.string().min(1).max(500),
});

commerceRouter.post('/orders/:id/reject-payment', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const body = rejectPaymentSchema.parse(req.body);

    await withTenantContext(req.tenantId!, async (sql: any) => {
      await sql`
        UPDATE bank_slip_verifications
        SET verification_status = 'rejected',
            reviewed_by = ${req.user!.userId},
            reviewed_at = CURRENT_TIMESTAMP,
            review_notes = ${body.reason}
        WHERE tenant_id = ${req.tenantId!} AND order_id = ${id}
      `;
    });

    const rejected = await CommerceOrderService.transitionStatus(req.tenantId!, id, 'rejected', {
      rejection_reason: body.reason,
      rejected_by: req.user!.userId,
    });

    res.json({ order: rejected });
  } catch (e) {
    fail(req, res, e);
  }
});

// 5. Dispatch Order
const dispatchOrderSchema = z.object({
  trackingNumber: z.string().max(100).optional(),
  courierName: z.string().max(100).optional(),
});

commerceRouter.post('/orders/:id/dispatch', requireRoles('owner', 'admin', 'agent'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const body = dispatchOrderSchema.parse(req.body);

    const dispatched = await CommerceOrderService.transitionStatus(req.tenantId!, id, 'dispatched', {
      tracking_number: body.trackingNumber || null,
      courier_name: body.courierName || null,
      dispatched_at: new Date().toISOString(),
      dispatched_by: req.user!.userId,
    });

    res.json({ order: dispatched });
  } catch (e) {
    fail(req, res, e);
  }
});

// 6. Mark Delivered
commerceRouter.post('/orders/:id/deliver', requireRoles('owner', 'admin', 'agent'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const delivered = await CommerceOrderService.transitionStatus(req.tenantId!, id, 'delivered', {
      delivered_at: new Date().toISOString(),
      delivered_by: req.user!.userId,
    });
    res.json({ order: delivered });
  } catch (e) {
    fail(req, res, e);
  }
});

// 7. Cancel Order
commerceRouter.post('/orders/:id/cancel', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    const cancelled = await CommerceOrderService.transitionStatus(req.tenantId!, id, 'cancelled', {
      cancelled_at: new Date().toISOString(),
      cancelled_by: req.user!.userId,
    });
    res.json({ order: cancelled });
  } catch (e) {
    fail(req, res, e);
  }
});

// 8. Bank Account Endpoints
const createBankAccountSchema = z.object({
  bank_name: z.string().min(2).max(128),
  account_number: z.string().min(4).max(64),
  account_name: z.string().min(2).max(255),
  branch_name: z.string().max(128).optional().nullable(),
});

commerceRouter.get('/bank-accounts', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const accounts = await CommerceOrderService.listBankAccounts(req.tenantId!);
    res.json({ bank_accounts: accounts });
  } catch (e) {
    fail(req, res, e);
  }
});

commerceRouter.post('/bank-accounts', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const body = createBankAccountSchema.parse(req.body);
    const account = await CommerceOrderService.createBankAccount(req.tenantId!, body);
    res.status(201).json({ bank_account: account });
  } catch (e) {
    fail(req, res, e);
  }
});

commerceRouter.delete('/bank-accounts/:id', requireRoles('owner', 'admin'), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const id = z.string().uuid().parse(req.params.id);
    await CommerceOrderService.deleteBankAccount(req.tenantId!, id);
    res.status(204).end();
  } catch (e) {
    fail(req, res, e);
  }
});

// 9. List Slips
commerceRouter.get('/slips', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    const slips = await CommerceOrderService.listSlips(req.tenantId!, limit);
    res.json({ slips });
  } catch (e) {
    fail(req, res, e);
  }
});

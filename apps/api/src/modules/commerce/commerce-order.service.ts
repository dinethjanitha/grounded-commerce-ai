import crypto from 'node:crypto';
import {
  withTenantContext,
  assertValidOrderStateTransition,
  type CommerceOrder,
  type CreateCommerceOrderDto,
  type OrderStatus,
} from '@ai-saas/shared';

export interface ParsedAddress {
  name: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  confidence: number;
}

export class CommerceOrderService {
  /**
   * Generates a human-friendly sequential or cryptographically-seeded order number
   */
  private static generateOrderNumber(): string {
    const timestamp = Date.now().toString().slice(-6);
    const random = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `ORD-${timestamp}-${random}`;
  }

  /**
   * Conversational delivery address & phone parser
   * Sanitizes all extracted fields to prevent stored XSS
   */
  static parseAddressFromText(text: string): ParsedAddress | null {
    if (!text || text.length < 10) return null;

    // Sri Lankan phone number pattern: 07X XXX XXXX, +947X..., 7XXXXXXXX
    const phoneMatch = text.match(/(?:\+94|0)?7[0-9]{8}\b/);
    if (!phoneMatch) return null;

    const rawPhone = phoneMatch[0];
    const phone = rawPhone.startsWith('+94')
      ? '0' + rawPhone.slice(3)
      : rawPhone.startsWith('7') && rawPhone.length === 9
      ? '0' + rawPhone
      : rawPhone;

    // Remove phone from text to parse remainder
    const withoutPhone = text.replace(phoneMatch[0], '').trim();

    // Split by comma or newline
    const segments = withoutPhone
      .split(/[,\n]/)
      .map((s) => s.replace(/<[^>]*>/g, '').trim()) // Strip HTML tags
      .filter(Boolean);

    if (segments.length < 2) return null;

    const nameCandidate = segments[0]
      .replace(/^(?:deliver\s+to|send\s+to|ship\s+to|please\s+send\s+to|name\s*:\s*|to)\s+/i, '')
      .slice(0, 100)
      .trim();
    const lastSegment = segments[segments.length - 1].slice(0, 80);
    const addressCandidate = segments.slice(1).join(', ').slice(0, 300);

    return {
      name: nameCandidate,
      phone,
      address: addressCandidate,
      city: lastSegment,
      confidence: 0.85,
    };
  }

  /**
   * Calculate standard delivery fee based on city/district
   */
  static calculateDeliveryFee(city: string | null): number {
    if (!city) return 350; // Standard outstation flat rate
    const normalized = city.trim().toLowerCase();
    const colomboZones = ['colombo', 'dehiwala', 'mount lavinia', 'moratuwa', 'kotte', 'nugegoda', 'maharagama', 'battaramulla', 'rajagiriya', 'malabe'];
    if (colomboZones.some((zone) => normalized.includes(zone))) {
      return 250; // Colombo district flat rate
    }
    return 350; // Islandwide outstation
  }

  /**
   * Create a new Commerce Order in 'draft' or 'pending_payment'
   */
  static async createOrder(
    tenantId: string,
    input: CreateCommerceOrderDto
  ): Promise<CommerceOrder> {
    return withTenantContext(tenantId, async (sql: any) => {
      const orderNumber = this.generateOrderNumber();
      const status: OrderStatus = input.payment_method === 'cod' ? 'pending_payment' : 'pending_payment';

      // Sanitize text inputs
      const cleanName = input.shipping_name ? input.shipping_name.replace(/<[^>]*>/g, '').trim().slice(0, 128) : null;
      const cleanPhone = input.shipping_phone ? input.shipping_phone.replace(/[^\d+]/g, '').slice(0, 32) : null;
      const cleanAddress = input.shipping_address ? input.shipping_address.replace(/<[^>]*>/g, '').trim().slice(0, 500) : null;
      const cleanCity = input.shipping_city ? input.shipping_city.replace(/<[^>]*>/g, '').trim().slice(0, 128) : null;
      const cleanDistrict = input.shipping_district ? input.shipping_district.replace(/<[^>]*>/g, '').trim().slice(0, 128) : null;

      const [row] = await sql`
        INSERT INTO commerce_orders (
          tenant_id, conversation_id, customer_id, order_number, status, payment_method,
          subtotal, delivery_fee, total_amount, currency,
          shipping_name, shipping_phone, shipping_address, shipping_city, shipping_district,
          items, metadata
        ) VALUES (
          ${tenantId}, ${input.conversation_id}, ${input.customer_id || null}, ${orderNumber}, ${status}, ${input.payment_method},
          ${input.subtotal}, ${input.delivery_fee}, ${input.total_amount}, ${input.currency || 'LKR'},
          ${cleanName}, ${cleanPhone}, ${cleanAddress}, ${cleanCity}, ${cleanDistrict},
          ${sql.json(input.items)}, ${sql.json(input.metadata || {})}
        ) RETURNING *
      `;

      return row as CommerceOrder;
    });
  }

  /**
   * Transitions an order status adhering strictly to the state machine
   */
  static async transitionStatus(
    tenantId: string,
    orderId: string,
    targetStatus: OrderStatus,
    metadataUpdate?: Record<string, unknown>,
    existingSql?: any
  ): Promise<CommerceOrder> {
    const run = async (sql: any) => {
      const [current] = await sql`
        SELECT * FROM commerce_orders
        WHERE tenant_id = ${tenantId} AND id = ${orderId}
        FOR UPDATE
      `;

      if (!current) {
        throw new Error(`ORDER_NOT_FOUND: Order ${orderId} does not exist`);
      }

      // Assert transition is valid
      assertValidOrderStateTransition(current.status as OrderStatus, targetStatus);

      const mergedMetadata = {
        ...(current.metadata || {}),
        ...(metadataUpdate || {}),
        transitioned_at: new Date().toISOString(),
      };

      const [updated] = await sql`
        UPDATE commerce_orders
        SET status = ${targetStatus},
            metadata = ${sql.json(mergedMetadata)},
            updated_at = CURRENT_TIMESTAMP
        WHERE tenant_id = ${tenantId} AND id = ${orderId}
        RETURNING *
      `;

      return updated as CommerceOrder;
    };

    if (existingSql) return run(existingSql);
    return withTenantContext(tenantId, run);
  }

  /**
   * Find active pending order for a conversation
   */
  static async getActivePendingOrder(
    tenantId: string,
    conversationId: string,
    existingSql?: any
  ): Promise<CommerceOrder | null> {
    const run = async (sql: any) => {
      const rows = await sql`
        SELECT * FROM commerce_orders
        WHERE tenant_id = ${tenantId}
          AND conversation_id = ${conversationId}
          AND status IN ('draft', 'pending_payment', 'payment_review')
        ORDER BY created_at DESC
        LIMIT 1
      `;
      return (rows[0] as CommerceOrder) || null;
    };

    if (existingSql) return run(existingSql);
    return withTenantContext(tenantId, run);
  }

  /**
   * List orders for tenant with optional status filter & pagination
   */
  static async listOrders(
    tenantId: string,
    options: { status?: OrderStatus; limit?: number; offset?: number } = {}
  ): Promise<{ orders: CommerceOrder[]; total: number }> {
    return withTenantContext(tenantId, async (sql: any) => {
      const limit = Math.min(Math.max(Number(options.limit) || 20, 1), 100);
      const offset = Math.max(Number(options.offset) || 0, 0);
      const statusFilter = options.status ? sql`AND status = ${options.status}` : sql``;

      const [countRow] = await sql`
        SELECT COUNT(*)::int AS count
        FROM commerce_orders
        WHERE tenant_id = ${tenantId} ${statusFilter}
      `;

      const orders = await sql`
        SELECT *
        FROM commerce_orders
        WHERE tenant_id = ${tenantId} ${statusFilter}
        ORDER BY created_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `;

      return {
        orders: orders as CommerceOrder[],
        total: Number(countRow?.count || 0),
      };
    });
  }

  /**
   * Get single order with its items, slips, and media details
   */
  static async getOrderWithDetails(tenantId: string, orderId: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [order] = await sql`
        SELECT * FROM commerce_orders
        WHERE tenant_id = ${tenantId} AND id = ${orderId}
      `;
      if (!order) return null;

      const slips = await sql`
        SELECT s.*, m.whatsapp_media_id, m.mime_type AS media_mime_type, m.file_size AS media_file_size
        FROM bank_slip_verifications s
        LEFT JOIN conversation_media_attachments m ON m.id = s.media_attachment_id AND m.tenant_id = s.tenant_id
        WHERE s.tenant_id = ${tenantId} AND s.order_id = ${orderId}
        ORDER BY s.created_at DESC
      `;

      return {
        ...order,
        bank_slips: slips,
      };
    });
  }

  /**
   * Bank account management
   */
  static async listBankAccounts(tenantId: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      return sql`
        SELECT id, bank_name, account_number, account_name, branch_name, is_active, created_at
        FROM tenant_bank_accounts
        WHERE tenant_id = ${tenantId}
        ORDER BY created_at ASC
      `;
    });
  }

  static async createBankAccount(
    tenantId: string,
    input: { bank_name: string; account_number: string; account_name: string; branch_name?: string | null }
  ) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [row] = await sql`
        INSERT INTO tenant_bank_accounts (
          tenant_id, bank_name, account_number, account_name, branch_name
        ) VALUES (
          ${tenantId}, ${input.bank_name.trim()}, ${input.account_number.trim()}, ${input.account_name.trim()}, ${input.branch_name?.trim() || null}
        )
        ON CONFLICT (tenant_id, bank_name, account_number)
        DO UPDATE SET
          account_name = EXCLUDED.account_name,
          branch_name = EXCLUDED.branch_name,
          is_active = true,
          updated_at = CURRENT_TIMESTAMP
        RETURNING *
      `;
      return row;
    });
  }

  static async deleteBankAccount(tenantId: string, id: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      await sql`
        DELETE FROM tenant_bank_accounts
        WHERE tenant_id = ${tenantId} AND id = ${id}
      `;
      return { success: true };
    });
  }

  /**
   * List recent bank slip verifications
   */
  static async listSlips(tenantId: string, limit = 50) {
    return withTenantContext(tenantId, async (sql: any) => {
      return sql`
        SELECT s.*, o.order_number, o.total_amount AS order_total, o.shipping_name
        FROM bank_slip_verifications s
        LEFT JOIN commerce_orders o ON o.id = s.order_id AND o.tenant_id = s.tenant_id
        WHERE s.tenant_id = ${tenantId}
        ORDER BY s.created_at DESC
        LIMIT ${limit}
      `;
    });
  }
}

import crypto from 'node:crypto';
import {
  withTenantContext,
  assertValidOrderStateTransition,
  type CommerceOrder,
  type CreateCommerceOrderDto,
  type OrderStatus,
  type TenantCommerceSettings,
  type UpdateTenantCommerceSettingsDto,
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
   * Calculate standard delivery fee based on city/district and tenant settings
   */
  static calculateDeliveryFee(
    city: string | null,
    subtotal = 0,
    settings?: TenantCommerceSettings | null
  ): number {
    if (settings?.free_delivery_threshold != null && subtotal >= Number(settings.free_delivery_threshold)) {
      return 0;
    }

    const colomboFee = settings?.delivery_fee_colombo != null ? Number(settings.delivery_fee_colombo) : 250;
    const outstationFee = settings?.delivery_fee_outstation != null ? Number(settings.delivery_fee_outstation) : 350;

    if (!city) return outstationFee;
    const normalized = city.trim().toLowerCase();
    const colomboZones = ['colombo', 'dehiwala', 'mount lavinia', 'moratuwa', 'kotte', 'nugegoda', 'maharagama', 'battaramulla', 'rajagiriya', 'malabe'];
    if (colomboZones.some((zone) => normalized.includes(zone))) {
      return colomboFee;
    }
    return outstationFee;
  }

  /**
   * Create a new Commerce Order in 'draft' or 'pending_payment'
   */
  static async createOrder(
    tenantId: string,
    input: CreateCommerceOrderDto,
    existingSql?: any
  ): Promise<CommerceOrder> {
    const run = async (sql: any) => {
      const orderNumber = this.generateOrderNumber();
      const status: OrderStatus = 'pending_payment';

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
          ${sql.json(input.items)}, ${sql.json({ ...(input.metadata || {}), idempotency_key: input.idempotency_key || null })}
        )
        ON CONFLICT DO NOTHING
        RETURNING *
      `;

      if (!row && input.idempotency_key) {
        const [existing] = await sql`
          SELECT * FROM commerce_orders
          WHERE tenant_id = ${tenantId} AND metadata->>'idempotency_key' = ${input.idempotency_key}
          LIMIT 1
        `;
        if (existing) return existing as CommerceOrder;
      }
      if (!row) throw new Error('ORDER_CREATION_CONFLICT: Could not create the order safely. Please retry.');

      return row as CommerceOrder;
    };

    if (existingSql) return run(existingSql);
    return withTenantContext(tenantId, run);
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

      if (targetStatus === 'cancelled' && current.metadata?.inventory_reserved && Array.isArray(current.items)) {
        for (const item of current.items) {
          if (!item?.product_id || !Number.isInteger(item.quantity) || item.quantity <= 0) continue;
          const [product] = await sql`
            SELECT metadata FROM knowledge_items
            WHERE tenant_id = ${tenantId} AND id = ${item.product_id} AND kind = 'product'
            FOR UPDATE
          `;
          if (!product) continue;
          const metadata = product.metadata || {};
          if (!Object.prototype.hasOwnProperty.call(metadata, 'stock_quantity')) continue;
          const stock = Math.max(0, Number(metadata.stock_quantity) || 0) + item.quantity;
          await sql`
            UPDATE knowledge_items
            SET metadata = ${sql.json({ ...metadata, stock_quantity: stock, availability: stock === 0 ? 'out_of_stock' : stock <= 5 ? 'low_stock' : 'in_stock' })},
                updated_at = CURRENT_TIMESTAMP
            WHERE tenant_id = ${tenantId} AND id = ${item.product_id}
          `;
        }
        mergedMetadata.inventory_reserved = false;
        mergedMetadata.inventory_released_at = new Date().toISOString();
      }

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
        SELECT s.*, m.whatsapp_media_id, m.mime_type AS media_mime_type, m.file_size AS media_file_size, m.processing_status AS media_processing_status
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
  static async listBankAccounts(tenantId: string, existingSql?: any) {
    const run = async (sql: any) => {
      return sql`
        SELECT id, bank_name, account_number, account_name, branch_name, is_active, created_at
        FROM tenant_bank_accounts
        WHERE tenant_id = ${tenantId}
        ORDER BY created_at ASC
      `;
    };
    if (existingSql) return run(existingSql);
    return withTenantContext(tenantId, run);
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
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 100);
    return withTenantContext(tenantId, async (sql: any) => {
      return sql`
        SELECT s.*, o.order_number, o.total_amount AS order_total, o.shipping_name, m.processing_status AS media_processing_status
        FROM bank_slip_verifications s
        LEFT JOIN commerce_orders o ON o.id = s.order_id AND o.tenant_id = s.tenant_id
        LEFT JOIN conversation_media_attachments m ON m.id = s.media_attachment_id AND m.tenant_id = s.tenant_id
        WHERE s.tenant_id = ${tenantId}
        ORDER BY s.created_at DESC
        LIMIT ${safeLimit}
      `;
    });
  }

  static async retryMediaProcessing(tenantId: string, attachmentId: string) {
    return withTenantContext(tenantId, async (sql: any) => {
      const [job] = await sql`
        UPDATE media_processing_jobs j
        SET status = 'queued', attempts = 0, worker_id = NULL, lock_token = NULL,
            locked_at = NULL, heartbeat_at = NULL, available_at = CURRENT_TIMESTAMP,
            error_details = NULL, updated_at = CURRENT_TIMESTAMP
        WHERE j.tenant_id = ${tenantId} AND j.media_attachment_id = ${attachmentId}
          AND j.status = 'failed'
        RETURNING j.id, j.media_attachment_id, j.status, j.attempts
      `;
      if (!job) throw new Error('MEDIA_RETRY_NOT_AVAILABLE: No failed media job is available for retry.');
      await sql`
        UPDATE conversation_media_attachments
        SET processing_status = 'queued', extracted_data = '{}'::jsonb
        WHERE tenant_id = ${tenantId} AND id = ${attachmentId}
      `;
      return job;
    });
  }

  /**
   * Retrieves tenant commerce and checkout settings, returning defaults if not yet configured
   */
  static async getCommerceSettings(tenantId: string, existingSql?: any): Promise<TenantCommerceSettings> {
    const run = async (sql: any): Promise<TenantCommerceSettings> => {
      const [row] = await sql`
        SELECT * FROM tenant_commerce_settings
        WHERE tenant_id = ${tenantId}
      `;

      if (row) {
        return row as TenantCommerceSettings;
      }

      // Default settings
      return {
        tenant_id: tenantId,
        currency: 'LKR',
        enabled_payment_methods: ['bank_transfer', 'cod'],
        required_checkout_fields: ['customer_name', 'shipping_address', 'shipping_city', 'shipping_phone'],
        custom_checkout_fields: [],
        delivery_fee_colombo: 250,
        delivery_fee_outstation: 350,
        free_delivery_threshold: null,
        delivery_coverage: 'islandwide',
        high_value_threshold: 25000,
        special_instructions: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      } as TenantCommerceSettings;
    };

    if (existingSql) return run(existingSql);
    return withTenantContext(tenantId, run);
  }

  /**
   * Updates or initializes tenant commerce settings
   */
  static async updateCommerceSettings(
    tenantId: string,
    dto: UpdateTenantCommerceSettingsDto
  ): Promise<TenantCommerceSettings> {
    return withTenantContext(tenantId, async (sql: any) => {
      const current = await this.getCommerceSettings(tenantId);

      const merged = {
        currency: dto.currency ?? current.currency ?? 'LKR',
        enabled_payment_methods: dto.enabled_payment_methods ?? current.enabled_payment_methods ?? ['bank_transfer', 'cod'],
        required_checkout_fields: dto.required_checkout_fields ?? current.required_checkout_fields ?? ['customer_name', 'shipping_address', 'shipping_city', 'shipping_phone'],
        custom_checkout_fields: dto.custom_checkout_fields ?? current.custom_checkout_fields ?? [],
        delivery_fee_colombo: dto.delivery_fee_colombo !== undefined ? Number(dto.delivery_fee_colombo) : Number(current.delivery_fee_colombo ?? 250),
        delivery_fee_outstation: dto.delivery_fee_outstation !== undefined ? Number(dto.delivery_fee_outstation) : Number(current.delivery_fee_outstation ?? 350),
        free_delivery_threshold: dto.free_delivery_threshold !== undefined ? (dto.free_delivery_threshold ? Number(dto.free_delivery_threshold) : null) : current.free_delivery_threshold,
        delivery_coverage: dto.delivery_coverage ?? current.delivery_coverage ?? 'islandwide',
        high_value_threshold: dto.high_value_threshold !== undefined ? Number(dto.high_value_threshold) : Number(current.high_value_threshold ?? 25000),
        special_instructions: dto.special_instructions !== undefined ? dto.special_instructions : current.special_instructions,
      };

      const [row] = await sql`
        INSERT INTO tenant_commerce_settings (
          tenant_id, currency, enabled_payment_methods, required_checkout_fields,
          custom_checkout_fields, delivery_fee_colombo, delivery_fee_outstation,
          free_delivery_threshold, delivery_coverage, high_value_threshold,
          special_instructions, updated_at
        ) VALUES (
          ${tenantId}, ${merged.currency}, ${sql.json(merged.enabled_payment_methods)}, ${sql.json(merged.required_checkout_fields)},
          ${sql.json(merged.custom_checkout_fields)}, ${merged.delivery_fee_colombo}, ${merged.delivery_fee_outstation},
          ${merged.free_delivery_threshold}, ${merged.delivery_coverage}, ${merged.high_value_threshold},
          ${merged.special_instructions}, CURRENT_TIMESTAMP
        )
        ON CONFLICT (tenant_id) DO UPDATE SET
          currency = EXCLUDED.currency,
          enabled_payment_methods = EXCLUDED.enabled_payment_methods,
          required_checkout_fields = EXCLUDED.required_checkout_fields,
          custom_checkout_fields = EXCLUDED.custom_checkout_fields,
          delivery_fee_colombo = EXCLUDED.delivery_fee_colombo,
          delivery_fee_outstation = EXCLUDED.delivery_fee_outstation,
          free_delivery_threshold = EXCLUDED.free_delivery_threshold,
          delivery_coverage = EXCLUDED.delivery_coverage,
          high_value_threshold = EXCLUDED.high_value_threshold,
          special_instructions = EXCLUDED.special_instructions,
          updated_at = CURRENT_TIMESTAMP
        RETURNING *
      `;

      return row as TenantCommerceSettings;
    });
  }
}

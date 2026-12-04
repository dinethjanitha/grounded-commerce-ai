import {
  withTenantContext,
  type CommerceOrder,
  type CheckoutSlotState,
  type TenantCommerceSettings,
} from '@ai-saas/shared';
import { CommerceOrderService, type ParsedAddress } from './commerce-order.service.js';

export interface FinalizeOrderInput {
  tenantId: string;
  conversationId: string;
  productId: string;
  quantity?: number;
  shippingName?: string | null;
  shippingAddress?: string | null;
  shippingCity?: string | null;
  shippingDistrict?: string | null;
  shippingPhone?: string | null;
  paymentMethod?: 'bank_transfer' | 'cod';
  customValues?: Record<string, unknown>;
  customerId?: string | null;
  idempotencyKey?: string;
}

export interface FinalizeOrderResult {
  order: CommerceOrder;
  messageToCustomer: string;
  bankDetails?: Array<{ bank_name: string; account_number: string; account_name: string; branch_name?: string | null }>;
}

export class ConversationalCheckoutService {
  /**
   * Finalizes an order deterministically with authoritative database catalog prices
   */
  static async finalizeOrder(input: FinalizeOrderInput): Promise<FinalizeOrderResult> {
    const {
      tenantId,
      conversationId,
      productId,
      quantity = 1,
      shippingName,
      shippingAddress,
      shippingCity,
      shippingDistrict,
      shippingPhone,
      paymentMethod = 'bank_transfer',
      customValues = {},
      customerId,
      idempotencyKey,
    } = input;

    return withTenantContext(tenantId, async (sql: any) => {
      if (idempotencyKey) {
        const [existingOrder] = await sql`
          SELECT * FROM commerce_orders
          WHERE tenant_id = ${tenantId} AND metadata->>'idempotency_key' = ${idempotencyKey}
          LIMIT 1
        `;
        if (existingOrder) {
          return {
            order: existingOrder as CommerceOrder,
            messageToCustomer: `Your order ${existingOrder.order_number} has already been created.`,
            bankDetails: [],
          };
        }
      }
      // 1. Authoritative price lookup directly from knowledge_items (ANTI-HALLUCINATION)
      const [item] = await sql`
        SELECT id, title, metadata FROM knowledge_items
        WHERE tenant_id = ${tenantId} AND id = ${productId} AND kind = 'product'
        FOR UPDATE
      `;

      if (!item) {
        throw new Error(`PRODUCT_NOT_FOUND: Product ID ${productId} does not exist in catalog.`);
      }

      const meta = item.metadata || {};
      const unitPrice = Number(meta.sale_price ?? meta.price ?? 0);
      const currency = (meta.currency || 'LKR').toUpperCase();
      const sku = meta.sku || 'SKU-GEN';
      const productName = item.title;
      const requestedQuantity = Math.max(1, Math.floor(quantity));

      // Reserve catalog stock atomically when the catalog exposes a quantity.
      // Legacy products without stock metadata remain compatible and are not
      // treated as out of stock.
      const hasStock = Object.prototype.hasOwnProperty.call(meta, 'stock_quantity');
      const availableStock = hasStock ? Math.max(0, Number(meta.stock_quantity) || 0) : null;
      if (availableStock !== null && availableStock < requestedQuantity) {
        throw new Error(`INSUFFICIENT_STOCK: Only ${availableStock} unit(s) of ${productName} are available.`);
      }

      if (unitPrice <= 0) {
        throw new Error(`INVALID_CATALOG_PRICE: Product ${productName} does not have an active verified price.`);
      }

      // 2. Fetch tenant commerce settings inside the same transaction
      const settings: TenantCommerceSettings = await CommerceOrderService.getCommerceSettings(tenantId, sql);

      // Validate payment method is enabled by merchant
      if (!settings.enabled_payment_methods.includes(paymentMethod)) {
        throw new Error(`PAYMENT_METHOD_NOT_ENABLED: ${paymentMethod} is not enabled by store policy.`);
      }

      // 3. Compute delivery fee & total
      const subtotal = Math.round(unitPrice * requestedQuantity * 100) / 100;
      const deliveryFee = CommerceOrderService.calculateDeliveryFee(shippingCity || shippingAddress || null, subtotal, settings);
      const totalAmount = Math.round((subtotal + deliveryFee) * 100) / 100;

      // 4. Create the Commerce Order inside the same transaction so stock reservation is atomic
      const order = await CommerceOrderService.createOrder(tenantId, {
        conversation_id: conversationId,
        customer_id: customerId || null,
        payment_method: paymentMethod,
        subtotal,
        delivery_fee: deliveryFee,
        total_amount: totalAmount,
        currency,
        shipping_name: shippingName || null,
        shipping_phone: shippingPhone || null,
        shipping_address: shippingAddress || null,
        shipping_city: shippingCity || null,
        shipping_district: shippingDistrict || null,
        items: [
          {
            product_id: productId,
            sku,
            name: productName,
            price: unitPrice,
            quantity: requestedQuantity,
            total: subtotal,
          },
        ],
        metadata: {
          custom_values: customValues,
          created_via: 'conversational_checkout',
          idempotency_key: idempotencyKey || null,
          inventory_reserved: availableStock !== null,
        },
        idempotency_key: idempotencyKey,
      }, sql);

      if (availableStock !== null) {
        const nextStock = availableStock - requestedQuantity;
        const nextAvailability = nextStock === 0 ? 'out_of_stock' : nextStock <= 5 ? 'low_stock' : 'in_stock';
        await sql`
          UPDATE knowledge_items
          SET metadata = ${sql.json({ ...meta, stock_quantity: nextStock, availability: nextAvailability })},
              updated_at = CURRENT_TIMESTAMP
          WHERE tenant_id = ${tenantId} AND id = ${productId}
        `;
      }

      // 5. If Bank Transfer, retrieve active tenant bank accounts
      let bankAccounts: any[] = [];
      if (paymentMethod === 'bank_transfer') {
        bankAccounts = await CommerceOrderService.listBankAccounts(tenantId, sql);
      }

      // 6. Generate rich customer message
      let message = `🛒 **Order Confirmed: ${order.order_number}**\n\n`;
      message += `• Item: ${productName} (x${quantity})\n`;
      message += `• Subtotal: ${currency} ${subtotal.toLocaleString()}\n`;
      message += `• Delivery: ${deliveryFee > 0 ? `${currency} ${deliveryFee.toLocaleString()}` : 'FREE'}\n`;
      message += `• **Total Amount: ${currency} ${totalAmount.toLocaleString()}**\n\n`;
      message += `📦 **Shipping To:**\n${shippingName ? `${shippingName}\n` : ''}${shippingAddress || ''}${shippingCity ? `, ${shippingCity}` : ''}\nContact: ${shippingPhone || ''}\n\n`;

      if (paymentMethod === 'bank_transfer') {
        if (bankAccounts.length > 0) {
          message += `🏦 **Please transfer to our store bank account:**\n`;
          for (const acc of bankAccounts) {
            message += `• **${acc.bank_name}**\n  Acc No: **${acc.account_number}**\n  Name: ${acc.account_name}${acc.branch_name ? `\n  Branch: ${acc.branch_name}` : ''}\n`;
          }
          message += `\n📸 **Once transferred, please take a photo or screenshot of your bank transfer slip and send it right here!** Our AI will automatically verify your payment and confirm dispatch.`;
        } else {
          message += `📸 **Please send your payment slip receipt here to verify your order.**`;
        }
      } else {
        message += `✅ **Your Cash on Delivery order is placed!** Please prepare exact cash upon courier arrival.`;
      }

      return {
        order,
        messageToCustomer: message,
        bankDetails: bankAccounts,
      };
    });
  }

  /**
   * Helper to check what details are missing from a conversational checkout
   */
  static evaluateMissingSlots(
    settings: TenantCommerceSettings,
    slots: Partial<CheckoutSlotState>
  ): string[] {
    const missing: string[] = [];

    const required = settings.required_checkout_fields || [];
    if (required.includes('customer_name') && !slots.customer_name?.trim()) {
      missing.push('customer_name');
    }
    if (required.includes('shipping_address') && !slots.shipping_address?.trim()) {
      missing.push('shipping_address');
    }
    if (required.includes('shipping_city') && !slots.shipping_city?.trim()) {
      missing.push('shipping_city');
    }
    if (required.includes('shipping_phone') && !slots.shipping_phone?.trim()) {
      missing.push('shipping_phone');
    }

    // Check custom required fields
    if (settings.custom_checkout_fields && Array.isArray(settings.custom_checkout_fields)) {
      for (const cf of settings.custom_checkout_fields) {
        if (cf.required) {
          const val = (slots.custom_values as any)?.[cf.id];
          if (val === undefined || val === null || val === '') {
            missing.push(cf.id);
          }
        }
      }
    }

    return missing;
  }
}

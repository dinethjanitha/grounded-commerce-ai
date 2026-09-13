const assert = require('node:assert');
const crypto = require('node:crypto');
require('dotenv').config({ path: 'd:/01 TrpleWLabs/chatbot/.env' });

const {
  withTenantContext,
  assertValidOrderStateTransition,
  isValidOrderStateTransition,
} = require('d:/01 TrpleWLabs/chatbot/packages/shared/dist/index.js');

const { CommerceOrderService } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/commerce/commerce-order.service.js');
const { BankSlipVerificationService } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/commerce/bank-slip-verification.service.js');
const { MediaQueueService } = require('d:/01 TrpleWLabs/chatbot/apps/api/dist/modules/integrations/whatsapp/media-queue.service.js');

const TENANT_ID = 'ca785d0f-cab4-413d-a7d4-345aba3250af';

async function runSuite() {
  console.log('================================================================');
  console.log('🧪 RUNNING MULTIMODAL CONVERSATIONAL COMMERCE VERIFICATION SUITE');
  console.log('================================================================\n');

  let passed = 0;
  let total = 0;

  function check(desc, fn) {
    total++;
    try {
      fn();
      console.log(`  ✅ [PASS] ${desc}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ [FAIL] ${desc}`);
      console.error(err);
      process.exit(1);
    }
  }

  async function checkAsync(desc, fn) {
    total++;
    try {
      await fn();
      console.log(`  ✅ [PASS] ${desc}`);
      passed++;
    } catch (err) {
      console.error(`  ❌ [FAIL] ${desc}`);
      console.error(err);
      process.exit(1);
    }
  }

  // --- SUITE 1: Conversational Address & Delivery Fee Engine ---
  console.log('📦 Suite 1: Address Parsing & Delivery Fee Rules');
  check('Parses Colombo address with phone number', () => {
    const text = 'Deliver to Kasun Perera, 45/2 Galle Road, Colombo 03, 0771234567';
    const parsed = CommerceOrderService.parseAddressFromText(text);
    assert(parsed !== null, 'Address should parse');
    assert.strictEqual(parsed.name, 'Kasun Perera');
    assert.strictEqual(parsed.phone, '0771234567');
    assert.strictEqual(parsed.city, 'Colombo 03');
    const fee = CommerceOrderService.calculateDeliveryFee(parsed.city);
    assert.strictEqual(fee, 250, 'Colombo delivery fee should be Rs. 250');
  });

  check('Parses Outstation address with international prefix phone', () => {
    const text = 'Nimal Silva, Kandy Road, Kurunegala, +94719876543';
    const parsed = CommerceOrderService.parseAddressFromText(text);
    assert(parsed !== null, 'Address should parse');
    assert.strictEqual(parsed.phone, '0719876543');
    assert.strictEqual(parsed.city, 'Kurunegala');
    const fee = CommerceOrderService.calculateDeliveryFee(parsed.city);
    assert.strictEqual(fee, 350, 'Outstation delivery fee should be Rs. 350');
  });

  // --- SUITE 2: Deterministic Order State Machine Transitions ---
  console.log('\n🔒 Suite 2: Deterministic Order State Machine Guards');
  check('Allows legitimate linear order lifecycle', () => {
    assert(isValidOrderStateTransition('draft', 'pending_payment'));
    assert(isValidOrderStateTransition('pending_payment', 'payment_review'));
    assert(isValidOrderStateTransition('payment_review', 'payment_verified'));
    assert(isValidOrderStateTransition('payment_verified', 'confirmed'));
    assert(isValidOrderStateTransition('confirmed', 'dispatched'));
    assert(isValidOrderStateTransition('dispatched', 'delivered'));
  });

  check('Blocks invalid skip-transitions (e.g. draft directly to dispatched)', () => {
    assert.strictEqual(isValidOrderStateTransition('draft', 'dispatched'), false);
    assert.throws(() => {
      assertValidOrderStateTransition('draft', 'dispatched');
    }, /INVALID_ORDER_STATE_TRANSITION/);
  });

  check('Blocks reverse transitions (e.g. delivered back to confirmed)', () => {
    assert.strictEqual(isValidOrderStateTransition('delivered', 'confirmed'), false);
    assert.throws(() => {
      assertValidOrderStateTransition('delivered', 'confirmed');
    }, /INVALID_ORDER_STATE_TRANSITION/);
  });

  // --- SUITE 3: Database & RLS Multi-Tenant Operations ---
  console.log('\n🏦 Suite 3: Database Operations, Whitelisting & Fraud Prevention');

  let conversationId;
  const officialAccNumber = '1000' + Date.now().toString().slice(-8);

  // Setup committed test conversation
  await withTenantContext(TENANT_ID, async (sql) => {
    const [conversation] = await sql`
      INSERT INTO conversations (
        tenant_id, channel, customer_identifier, customer_name, status
      ) VALUES (
        ${TENANT_ID}, 'whatsapp', ${'9477' + Date.now().toString().slice(-7)}, 'Multimodal Test Customer', 'bot_active'
      ) RETURNING id
    `;
    conversationId = conversation.id;
  });

  // 1. Setup Official Store Bank Account
  await checkAsync('Register store bank account for beneficiary verification', async () => {
    const acc = await CommerceOrderService.createBankAccount(TENANT_ID, {
      bank_name: 'Commercial Bank',
      account_number: officialAccNumber,
      account_name: 'TRIPLE W LABS (PVT) LTD',
      branch_name: 'Kollupitiya',
    });
    assert(acc.id, 'Bank account created');
    assert.strictEqual(acc.account_number, officialAccNumber);
  });

  // 2. Test Media Queue Enqueue (Idempotency)
  const testMediaId = 'wam_test_' + crypto.randomBytes(6).toString('hex');
  let attachmentId;

  await checkAsync('Enqueue media job with idempotency guarantees', async () => {
    const job1 = await MediaQueueService.enqueue({
      tenantId: TENANT_ID,
      conversationId: conversationId,
      whatsappMediaId: testMediaId,
      mediaType: 'image',
      mimeType: 'image/jpeg',
      caption: 'Paid for my order',
    });
    assert.strictEqual(job1.duplicate, false);
    assert(job1.mediaAttachmentId);
    attachmentId = job1.mediaAttachmentId;

    // Duplicate submission of same whatsappMediaId
    const job2 = await MediaQueueService.enqueue({
      tenantId: TENANT_ID,
      conversationId: conversationId,
      whatsappMediaId: testMediaId,
      mediaType: 'image',
      mimeType: 'image/jpeg',
    });
    assert.strictEqual(job2.duplicate, true);
    assert.strictEqual(job2.mediaAttachmentId, job1.mediaAttachmentId);

    // Remove queued background worker job so background worker does not process mock test job
    await withTenantContext(TENANT_ID, async (sql) => {
      await sql`DELETE FROM media_processing_jobs WHERE tenant_id = ${TENANT_ID} AND media_attachment_id = ${attachmentId}`;
    });
  });

  // 3. Create a Commerce Order for Testing
  let testOrder;
  await checkAsync('Create commerce order in pending_payment', async () => {
    testOrder = await CommerceOrderService.createOrder(TENANT_ID, {
      conversation_id: conversationId,
      payment_method: 'bank_transfer',
      subtotal: 10000,
      delivery_fee: 350,
      total_amount: 10350,
      currency: 'LKR',
      shipping_name: 'Dineth Janitha',
      shipping_phone: '0771234567',
      shipping_address: '123 Test Road',
      shipping_city: 'Colombo 03',
      items: [
        { sku: 'SKU-SHIRT-01', name: 'Premium Cotton Shirt', quantity: 2, unit_price: 5000, total_price: 10000 },
      ],
    });
    assert(testOrder.id);
    assert.strictEqual(testOrder.status, 'pending_payment');
    assert.strictEqual(Number(testOrder.total_amount), 10350);
  });

  // 4. Test Fraud Check 1: Beneficiary Whitelist Rejection
  await checkAsync('Rejects slip paid to unknown/unauthorized 3rd-party bank account', async () => {
    const fraudRef = 'TX-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const result = await BankSlipVerificationService.verifySlip(
      TENANT_ID,
      conversationId,
      attachmentId,
      {
        bank_name: 'Commercial Bank',
        transaction_reference: fraudRef,
        recipient_account_number: '999988887777', // SCAM ACCOUNT - Not in whitelist!
        amount: 10350,
        currency: 'LKR',
        transferred_at: new Date().toISOString(),
        confidence: 0.98,
      }
    );
    assert.strictEqual(result.status, 'unmatched_beneficiary');
    assert.strictEqual(result.autoVerified, false);
    assert(result.messageToCustomer.includes('does not match our official store bank account'));
  });

  // 5. Test Fraud Check 2: Underpayment Math Shortfall
  await checkAsync('Detects underpayment shortfall and refuses confirmation', async () => {
    const underpayRef = 'TX-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const result = await BankSlipVerificationService.verifySlip(
      TENANT_ID,
      conversationId,
      attachmentId,
      {
        bank_name: 'Commercial Bank',
        transaction_reference: underpayRef,
        recipient_account_number: officialAccNumber, // genuine store account
        amount: 6000, // Shortfall! Order is 10,350
        currency: 'LKR',
        transferred_at: new Date().toISOString(),
        confidence: 0.99,
      }
    );
    assert.strictEqual(result.status, 'mismatched_amount');
    assert.strictEqual(result.autoVerified, false);
    assert.strictEqual(result.balanceRemaining, 4350);
    assert(result.messageToCustomer.includes('remaining balance of Rs. 4,350'));

    // Check order transitioned to payment_review
    await withTenantContext(TENANT_ID, async (sql) => {
      const [orderAfterUnderpay] = await sql`
        SELECT status FROM commerce_orders WHERE tenant_id = ${TENANT_ID} AND id = ${testOrder.id}
      `;
      assert.strictEqual(orderAfterUnderpay.status, 'payment_review');
    });
  });

  // 6. Test Valid Standard Order Confirmation
  const genuineRef = 'TX-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  await checkAsync('Auto-verifies genuine payment matching store account & exact amount', async () => {
    const result = await BankSlipVerificationService.verifySlip(
      TENANT_ID,
      conversationId,
      attachmentId,
      {
        bank_name: 'Commercial Bank',
        transaction_reference: genuineRef,
        recipient_account_number: officialAccNumber,
        amount: 10350,
        currency: 'LKR',
        transferred_at: new Date().toISOString(),
        confidence: 0.99,
      }
    );
    assert.strictEqual(result.status, 'verified');
    assert.strictEqual(result.autoVerified, true);
    assert(result.messageToCustomer.includes('Payment verified!'));

    // Check order transitioned to confirmed
    await withTenantContext(TENANT_ID, async (sql) => {
      const [orderAfterConfirm] = await sql`
        SELECT status FROM commerce_orders WHERE tenant_id = ${TENANT_ID} AND id = ${testOrder.id}
      `;
      assert.strictEqual(orderAfterConfirm.status, 'confirmed');
    });
  });

  // 7. Test Anti-Fraud Check 3: Global Anti-Replay Protection
  await checkAsync('Blocks replay fraud when same reference is submitted again', async () => {
    const result = await BankSlipVerificationService.verifySlip(
      TENANT_ID,
      conversationId,
      attachmentId,
      {
        bank_name: 'Commercial Bank',
        transaction_reference: genuineRef, // Replaying the verified slip!
        recipient_account_number: officialAccNumber,
        amount: 10350,
        currency: 'LKR',
        transferred_at: new Date().toISOString(),
        confidence: 0.99,
      }
    );
    assert.strictEqual(result.status, 'duplicate_reference');
    assert.strictEqual(result.autoVerified, false);
    assert(result.messageToCustomer.includes('already been claimed for another order'));
  });

  // 8. Test High-Value Threshold Rule (> Rs. 25,000)
  await checkAsync('Requires merchant review for high-value orders (> Rs. 25,000)', async () => {
    const highValueOrder = await CommerceOrderService.createOrder(TENANT_ID, {
      conversation_id: conversationId,
      payment_method: 'bank_transfer',
      subtotal: 35000,
      delivery_fee: 250,
      total_amount: 35250,
      currency: 'LKR',
      shipping_name: 'VIP Merchant Customer',
      shipping_phone: '0770001111',
      shipping_city: 'Colombo 07',
      items: [
        { sku: 'SKU-GOLD-RING', name: '18k Gold Ring', quantity: 1, unit_price: 35000, total_price: 35000 },
      ],
    });

    const highValueRef = 'TX-HV-' + crypto.randomBytes(4).toString('hex').toUpperCase();
    const result = await BankSlipVerificationService.verifySlip(
      TENANT_ID,
      conversationId,
      attachmentId,
      {
        bank_name: 'Commercial Bank',
        transaction_reference: highValueRef,
        recipient_account_number: officialAccNumber,
        amount: 35250,
        currency: 'LKR',
        transferred_at: new Date().toISOString(),
        confidence: 0.99,
      }
    );

    // Must be needs_review, NOT blindly autoVerified!
    assert.strictEqual(result.status, 'needs_review');
    assert.strictEqual(result.autoVerified, false);
    assert(result.messageToCustomer.includes('Because this is a high-value order'));

    // Check order status is payment_review
    await withTenantContext(TENANT_ID, async (sql) => {
      const [hvOrder] = await sql`
        SELECT status FROM commerce_orders WHERE tenant_id = ${TENANT_ID} AND id = ${highValueOrder.id}
      `;
      assert.strictEqual(hvOrder.status, 'payment_review');
    });

    // Now simulate Merchant manual approval
    await CommerceOrderService.transitionStatus(TENANT_ID, highValueOrder.id, 'payment_verified', {
      approved_by_merchant: true,
    });
    const finalConfirmed = await CommerceOrderService.transitionStatus(TENANT_ID, highValueOrder.id, 'confirmed');
    assert.strictEqual(finalConfirmed.status, 'confirmed');

    // Merchant dispatches order
    const dispatched = await CommerceOrderService.transitionStatus(TENANT_ID, highValueOrder.id, 'dispatched', {
      courier: 'PromptX',
      waybill: 'PX-9847291',
    });
    assert.strictEqual(dispatched.status, 'dispatched');
  });

  // 9. Clean up test bank account, test jobs, media attachments, and mark test conversation resolved
  await withTenantContext(TENANT_ID, async (sql) => {
    if (attachmentId) {
      await sql`DELETE FROM bank_slip_verifications WHERE tenant_id = ${TENANT_ID} AND media_attachment_id = ${attachmentId}`;
      await sql`DELETE FROM media_processing_jobs WHERE tenant_id = ${TENANT_ID} AND media_attachment_id = ${attachmentId}`;
      await sql`DELETE FROM conversation_media_attachments WHERE tenant_id = ${TENANT_ID} AND id = ${attachmentId}`;
    }
    await sql`UPDATE conversations SET lifecycle_status = 'resolved' WHERE tenant_id = ${TENANT_ID} AND id = ${conversationId}`;
    await sql`DELETE FROM tenant_bank_accounts WHERE tenant_id = ${TENANT_ID} AND account_number = ${officialAccNumber}`;
  });

  console.log(`\n🎉 ALL ${passed}/${total} TEST SUITES PASSED CLEANLY!`);
  console.log('Zero blind auto-confirmations. Zero payment hallucinations. Enterprise anti-fraud active.');
  process.exit(0);
}

runSuite().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});

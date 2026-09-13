const path = require('node:path');
const url = require('node:url');
require('d:/01 TrpleWLabs/chatbot/node_modules/dotenv').config({ path: 'd:/01 TrpleWLabs/chatbot/.env' });
const assert = require('node:assert');
const fs = require('node:fs');

async function runTests() {
  console.log('🚀 Starting End-to-End Product Image & Conversational Order-Taking Tests...\n');

  // Dynamic imports for ESM modules using file URLs
  const { withTenantContext } = require('d:/01 TrpleWLabs/chatbot/packages/shared/dist/index.js');
  const { MediaStorageService } = await import(url.pathToFileURL('d:/01 TrpleWLabs/chatbot/apps/api/src/modules/tenant/media-storage.service.ts').href);
  const { ProductManagementService } = await import(url.pathToFileURL('d:/01 TrpleWLabs/chatbot/apps/api/src/modules/commerce/product-management.service.ts').href);
  const { CommerceOrderService } = await import(url.pathToFileURL('d:/01 TrpleWLabs/chatbot/apps/api/src/modules/commerce/commerce-order.service.ts').href);
  const { ConversationalCheckoutService } = await import(url.pathToFileURL('d:/01 TrpleWLabs/chatbot/apps/api/src/modules/commerce/conversational-checkout.service.ts').href);

  // Use test tenant
  const tenantId = 'ca785d0f-cab4-413d-a7d4-345aba3250af';

  // -------------------------------------------------------------
  // Test 1: Media Upload & Magic-Byte Validation
  // -------------------------------------------------------------
  console.log('--- Test 1: Direct Media Upload & Security Validation ---');
  
  // Create a minimal 1x1 valid PNG buffer (magic bytes: 89 50 4E 47 0D 0A 1A 0A)
  const validPngBuffer = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
    0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
    0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
    0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
    0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
    0x42, 0x60, 0x82
  ]);

  const mediaAsset = await MediaStorageService.uploadMedia({
    tenantId,
    originalFileName: 'product-photo.png',
    buffer: validPngBuffer,
    mimeType: 'image/png',
    assetKind: 'product',
  });

  console.log('✔ Media uploaded successfully:', {
    id: mediaAsset.id,
    fileName: mediaAsset.file_name,
    publicUrl: mediaAsset.public_url,
    fileSize: mediaAsset.file_size_bytes,
  });

  assert(mediaAsset.id, 'Asset should have a generated UUID');
  assert(mediaAsset.public_url.includes('/api/v1/public/media/'), 'Public URL must match streamer endpoint');
  assert(fs.existsSync(mediaAsset.storage_path), 'File must exist on disk at storage_path');

  // Test Magic-byte Rejection on Spoofed File
  const maliciousBuffer = Buffer.from('<!DOCTYPE html><html><script>alert("hack")</script></html>');
  let rejected = false;
  try {
    await MediaStorageService.uploadMedia({
      tenantId,
      originalFileName: 'spoofed.png',
      buffer: maliciousBuffer,
      mimeType: 'image/png',
      assetKind: 'product',
    });
  } catch (err) {
    rejected = true;
    console.log('✔ Malicious spoofed file correctly rejected:', err.message);
  }
  assert(rejected, 'Spoofed file without valid image magic bytes must be rejected!');

  // -------------------------------------------------------------
  // Test 2: Product Catalog Management
  // -------------------------------------------------------------
  console.log('\n--- Test 2: Product Catalog Creation & Management ---');

  const testSku = `TEST-BATIK-${Date.now()}`;
  const createdProduct = await ProductManagementService.createProduct(tenantId, {
    name: 'Handcrafted Ceylon Batik Shirt',
    sku: testSku,
    brand: 'Island Crafts',
    price: 5500,
    sale_price: 4900,
    currency: 'LKR',
    stock_quantity: 25,
    availability: 'in_stock',
    category: 'Fashion & Apparel',
    description: '100% pure cotton handcrafted batik shirt made in Sri Lanka.',
    image_url: mediaAsset.public_url,
    media_asset_id: mediaAsset.id,
    tags: ['batik', 'shirt', 'clothing', 'menswear'],
  });

  console.log('✔ Product created in database & synced to knowledge items:', {
    id: createdProduct.id,
    name: createdProduct.name,
    sku: createdProduct.sku,
    price: createdProduct.price,
    salePrice: createdProduct.sale_price,
    imageUrl: createdProduct.image_url,
  });

  assert.strictEqual(createdProduct.name, 'Handcrafted Ceylon Batik Shirt');
  assert.strictEqual(createdProduct.sku, testSku);
  assert.strictEqual(createdProduct.price, 5500);
  assert.strictEqual(createdProduct.sale_price, 4900);
  assert.strictEqual(createdProduct.image_url, mediaAsset.public_url);

  // List products
  const productList = await ProductManagementService.listProducts(tenantId, { search: testSku });
  assert.strictEqual(productList.products.length, 1, 'Search by SKU should find exactly 1 product');
  console.log('✔ Product successfully listed with pagination & search filter');

  // -------------------------------------------------------------
  // Test 3: Tenant Commerce & Checkout Settings
  // -------------------------------------------------------------
  console.log('\n--- Test 3: Tenant Checkout Policy & Delivery Fees ---');

  const updatedSettings = await CommerceOrderService.updateCommerceSettings(tenantId, {
    currency: 'LKR',
    enabled_payment_methods: ['bank_transfer', 'cod'],
    required_checkout_fields: ['customer_name', 'shipping_address', 'shipping_city', 'shipping_phone'],
    custom_checkout_fields: [
      { id: 'shirt_size', label: 'Shirt Size', type: 'select', options: ['S', 'M', 'L', 'XL'], required: true },
      { id: 'gift_note', label: 'Gift Note', type: 'text', required: false },
    ],
    delivery_fee_colombo: 250,
    delivery_fee_outstation: 400,
    free_delivery_threshold: 12000,
    delivery_coverage: 'islandwide',
    special_instructions: 'Notify customer that orders before 2 PM are shipped same-day.',
  });

  console.log('✔ Commerce settings updated:', {
    currency: updatedSettings.currency,
    colomboFee: updatedSettings.delivery_fee_colombo,
    outstationFee: updatedSettings.delivery_fee_outstation,
    customFields: updatedSettings.custom_checkout_fields.map(f => f.label),
    requiredFields: updatedSettings.required_checkout_fields,
  });

  assert.strictEqual(Number(updatedSettings.delivery_fee_colombo), 250);
  assert.strictEqual(Number(updatedSettings.delivery_fee_outstation), 400);
  assert.strictEqual(Number(updatedSettings.free_delivery_threshold), 12000);

  // Ensure bank account exists for the tenant
  await withTenantContext(tenantId, async (sql) => {
    const existing = await sql`SELECT id FROM tenant_bank_accounts WHERE tenant_id = ${tenantId} LIMIT 1`;
    if (existing.length === 0) {
      await sql`
        INSERT INTO tenant_bank_accounts (tenant_id, bank_name, account_number, account_name, branch_name)
        VALUES (${tenantId}, 'Commercial Bank', '8001234567', 'Ceylon Crafts Ltd', 'Colombo 03')
      `;
      console.log('✔ Seeded test bank account');
    }
  });

  // -------------------------------------------------------------
  // Test 4: Conversational Checkout & Anti-Hallucination Pricing
  // -------------------------------------------------------------
  console.log('\n--- Test 4: Conversational Checkout Flow & Anti-Hallucination Engine ---');

  // Customer conversation mock
  let conversationId;
  await withTenantContext(tenantId, async (sql) => {
    const [conv] = await sql`
      INSERT INTO conversations (tenant_id, channel, customer_identifier, locale, title)
      VALUES (${tenantId}, 'whatsapp', '+94771234567', 'en', 'Test Order Flow')
      RETURNING id
    `;
    conversationId = conv.id;
  });

  // Step 4a: Check slot validation with missing fields
  const missingFields = ConversationalCheckoutService.evaluateMissingSlots(
    updatedSettings,
    {
      stage: 'collecting_details',
      active_product: {
        knowledge_item_id: createdProduct.id,
        name: createdProduct.name,
        sku: createdProduct.sku,
        price: createdProduct.price,
        currency: 'LKR',
      },
      quantity: 2,
      customer_name: 'Dinesh Wickramasinghe',
      shipping_address: null, // MISSING
      shipping_city: 'Nugegoda',
      shipping_phone: null, // MISSING
      custom_values: {}, // MISSING shirt_size
    }
  );

  console.log('✔ Slot evaluation accurately identified missing fields:', missingFields);
  assert(missingFields.includes('shipping_address'), 'Should identify missing address');
  assert(missingFields.includes('shipping_phone'), 'Should identify missing phone');
  assert(missingFields.includes('shirt_size'), 'Should identify missing custom required field');

  // Step 4b: Finalize Order with Authoritative DB Pricing
  // Note: Even if an attacker attempts to pass fake pricing,
  // finalizeOrder retrieves the catalog item from DB and computes truth!
  const orderResult = await ConversationalCheckoutService.finalizeOrder({
    tenantId,
    conversationId,
    productId: createdProduct.id,
    quantity: 2,
    shippingName: 'Dinesh Wickramasinghe',
    shippingAddress: 'No 45, Stanley Thilakarathne Mawatha',
    shippingCity: 'Nugegoda', // Colombo district => Rs. 250 delivery
    shippingPhone: '0771234567',
    customValues: { shirt_size: 'L', gift_note: 'Happy Birthday' },
    paymentMethod: 'bank_transfer',
  });

  console.log('✔ Conversational Order finalized with Authoritative Verification:');
  console.log({
    orderId: orderResult.order.id,
    orderNumber: orderResult.order.order_number,
    status: orderResult.order.status,
    subtotal: orderResult.order.subtotal,
    deliveryFee: orderResult.order.delivery_fee,
    totalAmount: orderResult.order.total_amount,
  });

  // Verify Anti-Hallucination pricing:
  // Unit price must be 4900 (authoritative sale price in DB)
  // Subtotal must be 4900 * 2 = 9800
  // Delivery fee for Nugegoda (Colombo district) = 250
  // Total amount = 9800 + 250 = 10050
  assert.strictEqual(Number(orderResult.order.subtotal), 9800, 'Subtotal must strictly be DB sale_price * quantity (4900 * 2)');
  assert.strictEqual(Number(orderResult.order.delivery_fee), 250, 'Delivery fee must strictly be Colombo rate (250)');
  assert.strictEqual(Number(orderResult.order.total_amount), 10050, 'Total amount must be 9800 + 250 = 10050');
  assert.strictEqual(orderResult.order.status, 'pending_payment', 'Bank transfer orders must start in pending_payment');

  // Verify customer reply message has order number and bank details
  console.log('\n✔ Customer Notification Generated by Autonomous Checkout:');
  console.log('---------------------------------------------------------');
  console.log(orderResult.messageToCustomer);
  console.log('---------------------------------------------------------');
  assert(orderResult.messageToCustomer.includes(orderResult.order.order_number), 'Message must contain order number');
  assert(orderResult.messageToCustomer.includes('Commercial Bank') || orderResult.messageToCustomer.includes('Bank Transfer'), 'Message must guide customer to make bank transfer');

  // Clean up test product
  await ProductManagementService.deleteProduct(tenantId, createdProduct.id);
  console.log('\n✔ Test product cleaned up successfully.');

  console.log('\n🎉 ALL TESTS PASSED! Media Upload, Product Catalog, Settings, and Conversational Checkout are 100% verified.');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('\n❌ Test failed with error:', err);
  process.exit(1);
});

'use client';

import { useState, useRef } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Camera,
  Check,
  ImageIcon,
  LoaderCircle,
  Package,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  createCommerceProduct,
  updateCommerceProduct,
  uploadCommerceMedia,
  type TenantProductItem,
} from '@/lib/tenant/client';

interface ProductModalProps {
  product?: TenantProductItem | null;
  onClose: () => void;
  onSuccess?: () => void;
}

export function ProductCreateModal({ product, onClose, onSuccess }: ProductModalProps) {
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Form State
  const [name, setName] = useState(product?.name ?? '');
  const [sku, setSku] = useState(product?.sku ?? '');
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [price, setPrice] = useState<string>(product?.price !== undefined ? String(product.price) : '');
  const [salePrice, setSalePrice] = useState<string>(product?.sale_price !== null && product?.sale_price !== undefined ? String(product.sale_price) : '');
  const [stockQuantity, setStockQuantity] = useState<string>(product?.stock_quantity !== undefined ? String(product.stock_quantity) : '10');
  const [availability, setAvailability] = useState<'in_stock' | 'out_of_stock' | 'low_stock' | 'preorder'>(product?.availability ?? 'in_stock');
  const [category, setCategory] = useState(product?.category ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [imageUrl, setImageUrl] = useState(product?.image_url ?? '');
  const [mediaAssetId, setMediaAssetId] = useState<string | null>(product?.media_asset_id ?? null);
  const [tagsInput, setTagsInput] = useState(product?.tags ? product.tags.join(', ') : '');
  const [productUrl, setProductUrl] = useState(product?.product_url ?? '');

  // Upload state
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Mutation: Upload Media
  async function handleFileSelect(file: File) {
    setUploadError(null);
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setUploadError('Only JPG, PNG, WebP, and GIF images are supported.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Image size must be less than 5MB.');
      return;
    }

    try {
      setIsUploadingImage(true);
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = (err) => reject(err);
        reader.readAsDataURL(file);
      });

      const asset = await uploadCommerceMedia({
        fileName: file.name,
        base64Data,
        mimeType: file.type,
        assetKind: 'product',
      });

      setImageUrl(asset.public_url);
      setMediaAssetId(asset.id);
    } catch (err: any) {
      setUploadError(err?.response?.data?.error || err.message || 'Failed to upload image.');
    } finally {
      setIsUploadingImage(false);
    }
  }

  // Mutation: Save Product
  const saveMutation = useMutation({
    mutationFn: async () => {
      setFormError(null);
      if (!name.trim()) throw new Error('Product name is required.');
      if (!sku.trim()) throw new Error('SKU is required.');
      const parsedPrice = parseFloat(price);
      if (isNaN(parsedPrice) || parsedPrice < 0) throw new Error('Valid price is required.');

      const parsedSalePrice = salePrice ? parseFloat(salePrice) : null;
      const parsedStock = stockQuantity ? parseInt(stockQuantity, 10) : 0;
      const tags = tagsInput
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);

      const payload = {
        name: name.trim(),
        sku: sku.trim(),
        brand: brand.trim() || null,
        price: parsedPrice,
        sale_price: parsedSalePrice,
        currency: 'LKR',
        stock_quantity: isNaN(parsedStock) ? 0 : parsedStock,
        availability,
        category: category.trim() || null,
        description: description.trim() || null,
        image_url: imageUrl.trim() || null,
        media_asset_id: mediaAssetId,
        product_url: productUrl.trim() || null,
        tags,
      };

      if (product) {
        return updateCommerceProduct(product.id, payload);
      } else {
        return createCommerceProduct(payload);
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['commerce-products'] });
      qc.invalidateQueries({ queryKey: ['tenant-knowledge'] });
      onSuccess?.();
      onClose();
    },
    onError: (err: any) => {
      setFormError(err?.response?.data?.error || err.message || 'Failed to save product.');
    },
  });

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-modal-title"
    >
      <div className="relative my-8 w-full max-w-2xl rounded-xl border border-border bg-card text-card-foreground shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-border p-5">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-lg bg-primary/10 text-primary">
              <Package className="size-5" />
            </div>
            <div>
              <h2 id="product-modal-title" className="text-base font-semibold text-foreground">
                {product ? 'Edit Product' : 'Add New Product'}
              </h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Merchants without websites can directly upload photos and manage catalog items.
              </p>
            </div>
          </div>
          <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label="Close dialog">
            <X className="size-4" />
          </Button>
        </div>

        {/* Form Body */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="max-h-[75vh] overflow-y-auto p-6 space-y-5"
        >
          {formError && (
            <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20">
              <AlertCircle className="size-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Section 1: Product Photo Direct Upload */}
          <div className="space-y-2">
            <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              Product Photo
            </Label>
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              {/* Image Preview Box */}
              <div className="relative size-32 shrink-0 rounded-lg border-2 border-dashed border-border bg-muted/30 overflow-hidden flex items-center justify-center group">
                {imageUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={imageUrl}
                      alt="Product preview"
                      className="size-full object-cover rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setImageUrl('');
                        setMediaAssetId(null);
                      }}
                      className="absolute top-1 right-1 rounded-full bg-black/60 p-1 text-white opacity-0 group-hover:opacity-100 transition-opacity"
                      title="Remove image"
                    >
                      <X className="size-3" />
                    </button>
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center p-2 text-center text-muted-foreground">
                    <ImageIcon className="size-8 opacity-40 mb-1" />
                    <span className="text-[10px]">No image</span>
                  </div>
                )}
              </div>

              {/* Upload Dropzone / Button */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  if (e.dataTransfer.files?.[0]) {
                    handleFileSelect(e.dataTransfer.files[0]);
                  }
                }}
                className={`flex-1 flex flex-col justify-center items-center border-2 border-dashed rounded-lg p-4 transition-colors ${
                  dragOver
                    ? 'border-primary bg-primary/5'
                    : 'border-border hover:border-muted-foreground/50 bg-background/50'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.[0]) {
                      handleFileSelect(e.target.files[0]);
                    }
                  }}
                />

                {isUploadingImage ? (
                  <div className="flex flex-col items-center py-2 text-xs text-muted-foreground">
                    <LoaderCircle className="size-6 animate-spin text-primary mb-1" />
                    <span>Uploading & verifying photo...</span>
                  </div>
                ) : (
                  <div className="flex flex-col items-center text-center">
                    <UploadCloud className="size-7 text-primary mb-1 opacity-80" />
                    <p className="text-xs font-medium text-foreground">
                      Drag and drop product photo here, or{' '}
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="text-primary hover:underline font-semibold"
                      >
                        browse
                      </button>
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      JPG, PNG, WebP or GIF up to 5MB. Stored directly on your cloud instance.
                    </p>
                  </div>
                )}

                {uploadError && (
                  <div className="mt-2 text-[11px] text-destructive flex items-center gap-1">
                    <AlertCircle className="size-3" /> {uploadError}
                  </div>
                )}
              </div>
            </div>

            {/* Optional manual URL input fallback */}
            <div className="pt-1">
              <Input
                placeholder="Or paste external image URL (e.g. https://...)"
                value={imageUrl}
                onChange={(e) => {
                  setImageUrl(e.target.value);
                  setMediaAssetId(null);
                }}
                className="text-xs h-8"
              />
            </div>
          </div>

          {/* Section 2: Core Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="prod-name" className="text-xs font-medium">
                Product Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="prod-name"
                required
                placeholder="e.g. Vintage Leather Messenger Bag"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prod-sku" className="text-xs font-medium">
                SKU / Item Code <span className="text-destructive">*</span>
              </Label>
              <Input
                id="prod-sku"
                required
                placeholder="e.g. BAG-LTHR-001"
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                className="text-xs uppercase font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prod-brand" className="text-xs font-medium">
                Brand / Maker
              </Label>
              <Input
                id="prod-brand"
                placeholder="e.g. CraftLanka"
                value={brand}
                onChange={(e) => setBrand(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prod-price" className="text-xs font-medium">
                Regular Price (LKR) <span className="text-destructive">*</span>
              </Label>
              <Input
                id="prod-price"
                type="number"
                min="0"
                step="0.01"
                required
                placeholder="e.g. 4500"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prod-sale-price" className="text-xs font-medium">
                Discount / Sale Price (LKR)
              </Label>
              <Input
                id="prod-sale-price"
                type="number"
                min="0"
                step="0.01"
                placeholder="Optional promotional price"
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                className="text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prod-stock" className="text-xs font-medium">
                Stock Quantity
              </Label>
              <Input
                id="prod-stock"
                type="number"
                min="0"
                placeholder="e.g. 25"
                value={stockQuantity}
                onChange={(e) => setStockQuantity(e.target.value)}
                className="text-xs font-mono"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prod-avail" className="text-xs font-medium">
                Availability Status
              </Label>
              <select
                id="prod-avail"
                value={availability}
                onChange={(e: any) => setAvailability(e.target.value)}
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-xs font-medium"
              >
                <option value="in_stock">In Stock</option>
                <option value="low_stock">Low Stock</option>
                <option value="out_of_stock">Out of Stock</option>
                <option value="preorder">Pre-order</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prod-category" className="text-xs font-medium">
                Category
              </Label>
              <Input
                id="prod-category"
                placeholder="e.g. Accessories, Electronics, Fashion"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="prod-tags" className="text-xs font-medium">
                Tags (Comma separated)
              </Label>
              <Input
                id="prod-tags"
                placeholder="e.g. leather, handmade, gift"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="prod-desc" className="text-xs font-medium">
                Description & Product Notes
              </Label>
              <textarea
                id="prod-desc"
                rows={3}
                placeholder="Key features, dimensions, material, or care instructions for the AI assistant and customer."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-md border border-input bg-background p-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={saveMutation.isPending}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={saveMutation.isPending || isUploadingImage}>
              {saveMutation.isPending && <LoaderCircle className="size-4 animate-spin mr-1" />}
              {product ? 'Save Changes' : 'Create Product'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

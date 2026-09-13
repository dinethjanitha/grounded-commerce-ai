'use client';

import { useState, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  Bot,
  Check,
  CreditCard,
  HelpCircle,
  ListPlus,
  LoaderCircle,
  Plus,
  Save,
  Settings2,
  Trash2,
  Truck,
  UserCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import {
  getCommerceSettings,
  updateCommerceSettings,
  type CustomCheckoutFieldItem,
  type TenantCommerceSettingsData,
} from '@/lib/tenant/client';

export function CommerceSettingsTab({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: ['commerce-settings'],
    queryFn: getCommerceSettings,
  });

  // Form State
  const [currency, setCurrency] = useState('LKR');
  const [paymentMethods, setPaymentMethods] = useState<string[]>(['bank_transfer', 'cod']);
  const [requiredFields, setRequiredFields] = useState<string[]>([
    'customer_name',
    'shipping_address',
    'shipping_city',
    'shipping_phone',
  ]);
  const [customFields, setCustomFields] = useState<CustomCheckoutFieldItem[]>([]);
  const [feeColombo, setFeeColombo] = useState('250');
  const [feeOutstation, setFeeOutstation] = useState('350');
  const [freeThreshold, setFreeThreshold] = useState('');
  const [coverage, setCoverage] = useState<'islandwide' | 'colombo_only' | 'custom'>('islandwide');
  const [highValueThreshold, setHighValueThreshold] = useState('25000');
  const [specialInstructions, setSpecialInstructions] = useState('');

  // New Custom Field Inputs
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<'text' | 'number' | 'select' | 'date'>('text');
  const [newFieldOptions, setNewFieldOptions] = useState('');
  const [newFieldRequired, setNewFieldRequired] = useState(false);
  const [newFieldPlaceholder, setNewFieldPlaceholder] = useState('');
  const [showAddCustom, setShowAddCustom] = useState(false);

  // Status feedback
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Sync state from query data
  useEffect(() => {
    if (settingsQuery.data) {
      const s = settingsQuery.data;
      setCurrency(s.currency || 'LKR');
      setPaymentMethods(s.enabled_payment_methods || ['bank_transfer', 'cod']);
      setRequiredFields(s.required_checkout_fields || ['customer_name', 'shipping_address', 'shipping_city', 'shipping_phone']);
      setCustomFields(s.custom_checkout_fields || []);
      setFeeColombo(String(s.delivery_fee_colombo ?? 250));
      setFeeOutstation(String(s.delivery_fee_outstation ?? 350));
      setFreeThreshold(s.free_delivery_threshold !== null && s.free_delivery_threshold !== undefined ? String(s.free_delivery_threshold) : '');
      setCoverage(s.delivery_coverage || 'islandwide');
      setHighValueThreshold(String(s.high_value_threshold ?? 25000));
      setSpecialInstructions(s.special_instructions || '');
    }
  }, [settingsQuery.data]);

  const updateMutation = useMutation({
    mutationFn: async () => {
      setErrorMessage(null);
      setSaveSuccess(false);

      const parsedColombo = parseFloat(feeColombo) || 0;
      const parsedOutstation = parseFloat(feeOutstation) || 0;
      const parsedFree = freeThreshold.trim() ? parseFloat(freeThreshold) : null;
      const parsedHighVal = parseFloat(highValueThreshold) || 25000;

      const payload: Partial<TenantCommerceSettingsData> = {
        currency,
        enabled_payment_methods: paymentMethods as any,
        required_checkout_fields: requiredFields,
        custom_checkout_fields: customFields,
        delivery_fee_colombo: parsedColombo,
        delivery_fee_outstation: parsedOutstation,
        free_delivery_threshold: parsedFree,
        delivery_coverage: coverage,
        high_value_threshold: parsedHighVal,
        special_instructions: specialInstructions.trim() || null,
      };

      return updateCommerceSettings(payload);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['commerce-settings'] });
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3500);
    },
    onError: (err: any) => {
      setErrorMessage(err?.response?.data?.error || err.message || 'Failed to update commerce settings.');
    },
  });

  function togglePaymentMethod(method: string) {
    if (paymentMethods.includes(method)) {
      if (paymentMethods.length === 1) return; // Must keep at least one
      setPaymentMethods(paymentMethods.filter((m) => m !== method));
    } else {
      setPaymentMethods([...paymentMethods, method]);
    }
  }

  function toggleRequiredField(field: string) {
    if (requiredFields.includes(field)) {
      setRequiredFields(requiredFields.filter((f) => f !== field));
    } else {
      setRequiredFields([...requiredFields, field]);
    }
  }

  function handleAddCustomField() {
    if (!newFieldLabel.trim()) return;
    const slug = newFieldLabel
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .replace(/_+/g, '_')
      .slice(0, 32);

    const options =
      newFieldType === 'select' && newFieldOptions.trim()
        ? newFieldOptions.split(',').map((s) => s.trim()).filter(Boolean)
        : undefined;

    const newField: CustomCheckoutFieldItem = {
      id: slug || `field_${Date.now()}`,
      label: newFieldLabel.trim(),
      type: newFieldType,
      options,
      required: newFieldRequired,
      placeholder: newFieldPlaceholder.trim() || undefined,
    };

    setCustomFields([...customFields, newField]);
    setNewFieldLabel('');
    setNewFieldOptions('');
    setNewFieldRequired(false);
    setNewFieldPlaceholder('');
    setShowAddCustom(false);
  }

  function handleDeleteCustomField(id: string) {
    setCustomFields(customFields.filter((f) => f.id !== id));
  }

  if (settingsQuery.isLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <LoaderCircle className="size-8 animate-spin text-primary" />
        <span className="ml-2 text-sm text-muted-foreground">Loading checkout rules...</span>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Header Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border pb-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Settings2 className="size-5 text-primary" /> Checkout & Order-Taking Policy
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Configure how your AI assistant collects customer details, calculates shipping, and takes orders autonomously.
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            {saveSuccess && (
              <span className="text-xs text-success flex items-center gap-1">
                <Check className="size-4" /> Saved!
              </span>
            )}
            <Button
              size="sm"
              onClick={() => updateMutation.mutate()}
              disabled={updateMutation.isPending}
            >
              {updateMutation.isPending ? (
                <LoaderCircle className="size-4 animate-spin mr-1" />
              ) : (
                <Save className="size-4 mr-1" />
              )}
              Save Policy
            </Button>
          </div>
        )}
      </div>

      {errorMessage && (
        <div className="flex items-center gap-2 rounded-lg bg-destructive/10 p-3 text-xs text-destructive border border-destructive/20">
          <AlertCircle className="size-4 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Section 1: Payment Methods */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <CreditCard className="size-4 text-primary" /> Accepted Payment Methods
          </CardTitle>
          <CardDescription className="text-xs">
            Payment rails the chatbot will offer to buyers during order placement.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 pt-0">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label
              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                paymentMethods.includes('bank_transfer')
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-card'
              }`}
            >
              <input
                type="checkbox"
                checked={paymentMethods.includes('bank_transfer')}
                onChange={() => togglePaymentMethod('bank_transfer')}
                disabled={!canManage}
                className="mt-0.5 size-4 accent-primary"
              />
              <div className="space-y-0.5">
                <span className="text-xs font-semibold text-foreground">Bank Transfer</span>
                <p className="text-[11px] text-muted-foreground">
                  AI provides store bank accounts & audits customer transfer slips via OCR.
                </p>
              </div>
            </label>

            <label
              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                paymentMethods.includes('cod')
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-card'
              }`}
            >
              <input
                type="checkbox"
                checked={paymentMethods.includes('cod')}
                onChange={() => togglePaymentMethod('cod')}
                disabled={!canManage}
                className="mt-0.5 size-4 accent-primary"
              />
              <div className="space-y-0.5">
                <span className="text-xs font-semibold text-foreground">Cash on Delivery (COD)</span>
                <p className="text-[11px] text-muted-foreground">
                  Orders marked as confirmed instantly; paid on courier handover.
                </p>
              </div>
            </label>

            <label
              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                paymentMethods.includes('online')
                  ? 'border-primary bg-primary/5'
                  : 'border-border bg-card'
              }`}
            >
              <input
                type="checkbox"
                checked={paymentMethods.includes('online')}
                onChange={() => togglePaymentMethod('online')}
                disabled={!canManage}
                className="mt-0.5 size-4 accent-primary"
              />
              <div className="space-y-0.5">
                <span className="text-xs font-semibold text-foreground">Online Payment</span>
                <p className="text-[11px] text-muted-foreground">
                  PayHere / Web payment link shared directly in chat.
                </p>
              </div>
            </label>
          </div>
        </CardContent>
      </Card>

      {/* Section 2: Required Standard Customer Details */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <UserCheck className="size-4 text-primary" /> Customer Checkout Information
          </CardTitle>
          <CardDescription className="text-xs">
            Select the mandatory fields the chatbot must collect before confirming any order.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 pt-0">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {[
              { id: 'customer_name', label: 'Full Name' },
              { id: 'shipping_address', label: 'Street Address' },
              { id: 'shipping_city', label: 'City / Town' },
              { id: 'shipping_phone', label: 'Phone Number' },
              { id: 'shipping_district', label: 'District' },
            ].map((f) => (
              <label
                key={f.id}
                className={`flex items-center gap-2.5 p-2.5 rounded-md border text-xs cursor-pointer ${
                  requiredFields.includes(f.id)
                    ? 'border-primary/50 bg-primary/5 font-medium'
                    : 'border-border text-muted-foreground'
                }`}
              >
                <input
                  type="checkbox"
                  checked={requiredFields.includes(f.id)}
                  onChange={() => toggleRequiredField(f.id)}
                  disabled={!canManage}
                  className="size-3.5 accent-primary"
                />
                <span>{f.label}</span>
              </label>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Section 3: Custom Checkout Fields */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="text-sm font-semibold flex items-center gap-2">
                <ListPlus className="size-4 text-primary" /> Custom Order Fields
              </CardTitle>
              <CardDescription className="text-xs">
                Ask customers for specific order parameters (e.g., Size, Color, Delivery Date, Gift Note).
              </CardDescription>
            </div>
            {canManage && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowAddCustom(!showAddCustom)}
              >
                <Plus className="size-3.5 mr-1" /> Add Custom Field
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-0">
          {/* Add Custom Field Form */}
          {showAddCustom && (
            <div className="p-4 rounded-lg border border-primary/30 bg-primary/5 space-y-3">
              <h4 className="text-xs font-semibold text-foreground">New Custom Checkout Field</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-[11px]">Field Label</Label>
                  <Input
                    placeholder="e.g. Shoe Size or Color"
                    value={newFieldLabel}
                    onChange={(e) => setNewFieldLabel(e.target.value)}
                    className="text-xs h-8"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Input Type</Label>
                  <select
                    value={newFieldType}
                    onChange={(e: any) => setNewFieldType(e.target.value)}
                    className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-medium h-8"
                  >
                    <option value="text">Text / String</option>
                    <option value="number">Number</option>
                    <option value="select">Dropdown Options</option>
                    <option value="date">Date</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Placeholder</Label>
                  <Input
                    placeholder="e.g. e.g. 42 EU or Navy Blue"
                    value={newFieldPlaceholder}
                    onChange={(e) => setNewFieldPlaceholder(e.target.value)}
                    className="text-xs h-8"
                  />
                </div>
              </div>

              {newFieldType === 'select' && (
                <div className="space-y-1">
                  <Label className="text-[11px]">Options (Comma separated)</Label>
                  <Input
                    placeholder="Small, Medium, Large, XL"
                    value={newFieldOptions}
                    onChange={(e) => setNewFieldOptions(e.target.value)}
                    className="text-xs h-8"
                  />
                </div>
              )}

              <div className="flex items-center justify-between pt-1">
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newFieldRequired}
                    onChange={(e) => setNewFieldRequired(e.target.checked)}
                    className="size-3.5 accent-primary"
                  />
                  <span>Required field (Chatbot will insist on this detail)</span>
                </label>
                <div className="flex items-center gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setShowAddCustom(false)}>
                    Cancel
                  </Button>
                  <Button size="sm" onClick={handleAddCustomField} disabled={!newFieldLabel.trim()}>
                    Add Field
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* List of Custom Fields */}
          {customFields.length === 0 ? (
            <div className="text-center py-4 text-xs text-muted-foreground">
              No custom fields configured. The chatbot will only ask for standard delivery information.
            </div>
          ) : (
            <div className="space-y-2">
              {customFields.map((cf) => (
                <div
                  key={cf.id}
                  className="flex items-center justify-between p-3 rounded-lg border border-border bg-card hover:bg-muted/30 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-semibold text-xs text-foreground">{cf.label}</span>
                    <Badge variant="outline" className="text-[10px] uppercase font-mono">
                      {cf.type}
                    </Badge>
                    {cf.required ? (
                      <Badge variant="danger" className="text-[10px]">
                        Required
                      </Badge>
                    ) : (
                      <Badge variant="neutral" className="text-[10px]">
                        Optional
                      </Badge>
                    )}
                    {cf.options && cf.options.length > 0 && (
                      <span className="text-[11px] text-muted-foreground">
                        Options: {cf.options.join(', ')}
                      </span>
                    )}
                  </div>
                  {canManage && (
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => handleDeleteCustomField(cf.id)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Section 4: Delivery Fees & Free Shipping Rules */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Truck className="size-4 text-primary" /> Delivery Fees & Shipping Rules
          </CardTitle>
          <CardDescription className="text-xs">
            Authoritative delivery rates added to customer orders based on destination city.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 pt-0">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="fee-colombo" className="text-xs font-medium">
                Colombo Delivery Fee (LKR)
              </Label>
              <Input
                id="fee-colombo"
                type="number"
                min="0"
                value={feeColombo}
                onChange={(e) => setFeeColombo(e.target.value)}
                disabled={!canManage}
                className="text-xs font-mono"
              />
              <p className="text-[10px] text-muted-foreground">
                Applies to Colombo 1-15, Dehiwala, Nugegoda, Rajagiriya, etc.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="fee-outstation" className="text-xs font-medium">
                Outstation Delivery Fee (LKR)
              </Label>
              <Input
                id="fee-outstation"
                type="number"
                min="0"
                value={feeOutstation}
                onChange={(e) => setFeeOutstation(e.target.value)}
                disabled={!canManage}
                className="text-xs font-mono"
              />
              <p className="text-[10px] text-muted-foreground">
                Applies to Kandy, Galle, Gampaha, and all other cities.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="free-threshold" className="text-xs font-medium">
                Free Delivery Threshold (LKR)
              </Label>
              <Input
                id="free-threshold"
                type="number"
                min="0"
                placeholder="Leave blank if no free delivery"
                value={freeThreshold}
                onChange={(e) => setFreeThreshold(e.target.value)}
                disabled={!canManage}
                className="text-xs font-mono"
              />
              <p className="text-[10px] text-muted-foreground">
                Orders with subtotal above this get Rs. 0 delivery.
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Section 5: AI Order-Taking Custom Instructions */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-semibold flex items-center gap-2">
            <Bot className="size-4 text-primary" /> AI Checkout & Handling Instructions
          </CardTitle>
          <CardDescription className="text-xs">
            Direct prompt guidance for how the conversational assistant guides customers during checkout.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 pt-0">
          <textarea
            rows={4}
            placeholder="e.g. Always remind buyers that ceramic items are packaged in double bubble-wrap and take 3 days for dispatch. Offer matching accessories when the customer orders a dress."
            value={specialInstructions}
            onChange={(e) => setSpecialInstructions(e.target.value)}
            disabled={!canManage}
            className="w-full rounded-md border border-input bg-background p-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <p className="text-[11px] text-muted-foreground">
            These instructions are injected into the chatbot's system prompt during order discussions.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

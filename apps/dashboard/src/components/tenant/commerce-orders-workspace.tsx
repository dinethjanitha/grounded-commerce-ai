'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Building,
  CheckCircle,
  Clock,
  CreditCard,
  FileCheck,
  Package,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShoppingBag,
  SlidersHorizontal,
  Trash2,
  Truck,
  XCircle,
  ImageIcon,
  Edit2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  getCommerceOrders,
  getCommerceOrder,
  approveCommercePayment,
  rejectCommercePayment,
  dispatchCommerceOrder,
  deliverCommerceOrder,
  cancelCommerceOrder,
  getTenantBankAccounts,
  createTenantBankAccount,
  deleteTenantBankAccount,
  getBankSlips,
  retryCommerceMedia,
  getCommerceProducts,
  deleteCommerceProduct,
  type CommerceOrderDetail,
  type TenantProductItem,
} from '@/lib/tenant/client';
import { ProductCreateModal } from './product-create-modal';
import { CommerceSettingsTab } from './commerce-settings-tab';

export function CommerceOrdersWorkspace({ canManage }: { canManage: boolean }) {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<'orders' | 'products' | 'slips' | 'bank_accounts' | 'settings'>('orders');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  // Product Catalog State
  const [productSearch, setProductSearch] = useState('');
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<TenantProductItem | null>(null);

  // Queries
  const ordersQuery = useQuery({
    queryKey: ['commerce-orders', statusFilter],
    queryFn: () => getCommerceOrders({ status: statusFilter || undefined, limit: 50 }),
  });

  const selectedOrderQuery = useQuery({
    queryKey: ['commerce-order', selectedOrderId],
    queryFn: () => (selectedOrderId ? getCommerceOrder(selectedOrderId) : null),
    enabled: Boolean(selectedOrderId),
  });

  const productsQuery = useQuery({
    queryKey: ['commerce-products', productSearch],
    queryFn: () => getCommerceProducts({ search: productSearch || undefined, limit: 100 }),
    enabled: activeTab === 'products',
  });

  const deleteProductMutation = useMutation({
    mutationFn: (id: string) => deleteCommerceProduct(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['commerce-products'] }),
  });

  const bankAccountsQuery = useQuery({
    queryKey: ['tenant-bank-accounts'],
    queryFn: getTenantBankAccounts,
  });

  const slipsQuery = useQuery({
    queryKey: ['commerce-slips'],
    queryFn: () => getBankSlips(50),
    enabled: activeTab === 'slips',
  });

  // Mutations
  const approveMutation = useMutation({
    mutationFn: ({ orderId, notes }: { orderId: string; notes?: string }) =>
      approveCommercePayment(orderId, { notes }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['commerce-orders'] });
      qc.invalidateQueries({ queryKey: ['commerce-order', selectedOrderId] });
    },
  });

  const rejectMutation = useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) =>
      rejectCommercePayment(orderId, { reason }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['commerce-orders'] });
      qc.invalidateQueries({ queryKey: ['commerce-order', selectedOrderId] });
    },
  });

  const retryMediaMutation = useMutation({
    mutationFn: retryCommerceMedia,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['commerce-order', selectedOrderId] });
      qc.invalidateQueries({ queryKey: ['commerce-slips'] });
    },
  });

  const dispatchMutation = useMutation({
    mutationFn: ({ orderId, courierName, trackingNumber }: { orderId: string; courierName?: string; trackingNumber?: string }) =>
      dispatchCommerceOrder(orderId, { courierName, trackingNumber }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['commerce-orders'] });
      qc.invalidateQueries({ queryKey: ['commerce-order', selectedOrderId] });
    },
  });

  const deliverMutation = useMutation({
    mutationFn: (orderId: string) => deliverCommerceOrder(orderId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['commerce-orders'] });
      qc.invalidateQueries({ queryKey: ['commerce-order', selectedOrderId] });
    },
  });

  const cancelMutation = useMutation({
    mutationFn: ({ orderId, reason }: { orderId: string; reason: string }) =>
      cancelCommerceOrder(orderId, { reason }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['commerce-orders'] });
      qc.invalidateQueries({ queryKey: ['commerce-order', selectedOrderId] });
    },
  });

  // Bank Account Form
  const [newAccForm, setNewAccForm] = useState({
    bank_name: '',
    account_number: '',
    account_name: '',
    branch_name: '',
  });
  const [showAddAcc, setShowAddAcc] = useState(false);

  const createAccMutation = useMutation({
    mutationFn: () => createTenantBankAccount(newAccForm),
    onSuccess: () => {
      setNewAccForm({ bank_name: '', account_number: '', account_name: '', branch_name: '' });
      setShowAddAcc(false);
      qc.invalidateQueries({ queryKey: ['tenant-bank-accounts'] });
    },
  });

  const deleteAccMutation = useMutation({
    mutationFn: (id: string) => deleteTenantBankAccount(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tenant-bank-accounts'] }),
  });

  const orders = ordersQuery.data?.orders || [];
  const selectedOrder = selectedOrderQuery.data;

  function getStatusBadge(status: string) {
    switch (status) {
      case 'payment_verified':
      case 'confirmed':
        return <Badge variant="success"><CheckCircle className="size-3" /> {status.replace('_', ' ')}</Badge>;
      case 'dispatched':
        return <Badge variant="default"><Truck className="size-3" /> dispatched</Badge>;
      case 'delivered':
        return <Badge variant="success"><Package className="size-3" /> delivered</Badge>;
      case 'payment_review':
        return <Badge variant="warning"><Clock className="size-3" /> review needed</Badge>;
      case 'pending_payment':
        return <Badge variant="warning"><CreditCard className="size-3" /> pending payment</Badge>;
      case 'rejected':
      case 'cancelled':
        return <Badge variant="danger"><XCircle className="size-3" /> {status}</Badge>;
      default:
        return <Badge variant="neutral">{status}</Badge>;
    }
  }

  function getSlipStatusBadge(status: string) {
    switch (status) {
      case 'verified':
        return <Badge variant="success"><CheckCircle className="size-3" /> Verified</Badge>;
      case 'needs_review':
        return <Badge variant="warning"><AlertTriangle className="size-3" /> High Value Review</Badge>;
      case 'mismatched_amount':
        return <Badge variant="danger"><AlertTriangle className="size-3" /> Underpaid</Badge>;
      case 'unmatched_beneficiary':
        return <Badge variant="danger"><XCircle className="size-3" /> Wrong Bank Account</Badge>;
      case 'duplicate_reference':
        return <Badge variant="danger"><XCircle className="size-3" /> Replay / Duplicate</Badge>;
      default:
        return <Badge variant="neutral">{status}</Badge>;
    }
  }

  return (
    <div className="space-y-6">
      {/* Top Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={activeTab === 'orders' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('orders')}
          >
            <ShoppingBag className="size-4 mr-1.5" /> Orders & Deliveries
          </Button>
          <Button
            variant={activeTab === 'products' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('products')}
          >
            <Package className="size-4 mr-1.5" /> Product Catalog
          </Button>
          <Button
            variant={activeTab === 'slips' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('slips')}
          >
            <FileCheck className="size-4 mr-1.5" /> Bank Slip Audits
          </Button>
          <Button
            variant={activeTab === 'bank_accounts' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('bank_accounts')}
          >
            <Building className="size-4 mr-1.5" /> Store Bank Accounts
          </Button>
          <Button
            variant={activeTab === 'settings' ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveTab('settings')}
          >
            <SlidersHorizontal className="size-4 mr-1.5" /> Checkout Settings
          </Button>
        </div>

        {activeTab === 'orders' && (
          <div className="flex items-center gap-2">
            <select
              className="rounded-md border bg-background px-3 py-1.5 text-xs font-medium"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="">All Statuses</option>
              <option value="payment_review">Needs Review (High Value)</option>
              <option value="pending_payment">Pending Payment</option>
              <option value="confirmed">Confirmed (Ready to Pack)</option>
              <option value="dispatched">Dispatched</option>
              <option value="delivered">Delivered</option>
              <option value="cancelled">Cancelled</option>
            </select>
            <Button
              variant="outline"
              size="icon-sm"
              onClick={() => ordersQuery.refetch()}
              disabled={ordersQuery.isFetching}
            >
              <RefreshCw className={`size-3.5 ${ordersQuery.isFetching ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        )}
      </div>

      {/* 1. ORDERS TAB */}
      {activeTab === 'orders' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Order List */}
          <div className="lg:col-span-5 space-y-3">
            <Card>
              <CardHeader className="py-3 px-4">
                <CardTitle className="text-sm font-semibold">Orders ({orders.length})</CardTitle>
                <CardDescription className="text-xs">
                  Click an order to view customer details and verified slip.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {ordersQuery.isLoading ? (
                  <div className="p-6 text-center text-xs text-muted-foreground">Loading orders...</div>
                ) : orders.length === 0 ? (
                  <div className="p-6 text-center text-xs text-muted-foreground">
                    No orders found matching filter.
                  </div>
                ) : (
                  <div className="divide-y max-h-150 overflow-y-auto">
                    {orders.map((order) => {
                      const isSelected = order.id === selectedOrderId;
                      return (
                        <div
                          key={order.id}
                          onClick={() => setSelectedOrderId(order.id)}
                          className={`flex cursor-pointer items-start justify-between gap-3 p-3.5 transition-colors hover:bg-muted/50 ${
                            isSelected ? 'bg-primary/5 border-l-4 border-l-primary' : ''
                          }`}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-xs text-foreground">
                                {order.order_number}
                              </span>
                              {getStatusBadge(order.status)}
                            </div>
                            <p className="text-xs text-muted-foreground truncate">
                              {order.shipping_name || 'Customer'} · {order.shipping_city || 'Islandwide'}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {new Date(order.created_at).toLocaleDateString()} {new Date(order.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </p>
                          </div>
                          <div className="text-right whitespace-nowrap">
                            <p className="text-xs font-bold text-foreground">
                              Rs. {Number(order.total_amount).toLocaleString()}
                            </p>
                            <span className="text-[10px] text-muted-foreground uppercase">
                              {order.payment_method}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right Column: Selected Order Details & Side-by-Side Slip Viewer */}
          <div className="lg:col-span-7 space-y-4">
            {!selectedOrderId ? (
              <Card className="flex flex-col items-center justify-center p-12 text-center text-muted-foreground">
                <ShoppingBag className="size-10 mb-2 stroke-1" />
                <p className="text-sm font-medium">Select an order from the list</p>
                <p className="text-xs">You can verify payment slips, approve high-value orders, and dispatch parcels.</p>
              </Card>
            ) : selectedOrderQuery.isLoading ? (
              <Card className="p-8 text-center text-xs text-muted-foreground">
                Loading order details...
              </Card>
            ) : selectedOrder ? (
              <div className="space-y-4">
                {/* Order Details Card */}
                <Card>
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <CardTitle className="text-base flex items-center gap-2">
                          {selectedOrder.order_number}
                          {getStatusBadge(selectedOrder.status)}
                        </CardTitle>
                        <CardDescription className="text-xs mt-0.5">
                          Placed on {new Date(selectedOrder.created_at).toLocaleString()}
                        </CardDescription>
                      </div>
                      <div className="text-right">
                        <span className="text-lg font-bold text-primary">
                          Rs. {Number(selectedOrder.total_amount).toLocaleString()}
                        </span>
                        <p className="text-[11px] text-muted-foreground uppercase">{selectedOrder.payment_method}</p>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4 text-xs">
                    {/* Customer & Shipping */}
                    <div className="grid grid-cols-2 gap-4 rounded-lg bg-muted/40 p-3">
                      <div>
                        <span className="font-semibold text-muted-foreground text-[10px] uppercase">Recipient</span>
                        <p className="font-medium text-foreground mt-0.5">{selectedOrder.shipping_name || 'Anonymous'}</p>
                        <p className="text-muted-foreground">{selectedOrder.shipping_phone || 'No phone'}</p>
                      </div>
                      <div>
                        <span className="font-semibold text-muted-foreground text-[10px] uppercase">Delivery Address</span>
                        <p className="text-foreground mt-0.5">{selectedOrder.shipping_address || 'No street specified'}</p>
                        <p className="text-muted-foreground">{selectedOrder.shipping_city || ''} {selectedOrder.shipping_district ? `(${selectedOrder.shipping_district})` : ''}</p>
                      </div>
                    </div>

                    {/* Order Items Table */}
                    <div className="space-y-2">
                      <span className="font-semibold text-muted-foreground text-[10px] uppercase">Order Items</span>
                      <div className="rounded-md border divide-y">
                        {(selectedOrder.items || []).map((item, idx) => (
                          <div key={idx} className="flex justify-between items-center p-2.5">
                            <div>
                              <p className="font-medium text-foreground">{item.name}</p>
                              <p className="text-[10px] text-muted-foreground">SKU: {item.sku} × {item.quantity}</p>
                            </div>
                            <span className="font-semibold text-foreground">
                              Rs. {Number(item.total_price).toLocaleString()}
                            </span>
                          </div>
                        ))}
                        <div className="flex justify-between items-center p-2 text-muted-foreground bg-muted/20">
                          <span>Subtotal</span>
                          <span>Rs. {Number(selectedOrder.subtotal).toLocaleString()}</span>
                        </div>
                        <div className="flex justify-between items-center p-2 text-muted-foreground bg-muted/20">
                          <span>Delivery Fee ({selectedOrder.shipping_city || 'Standard'})</span>
                          <span>Rs. {Number(selectedOrder.delivery_fee).toLocaleString()}</span>
                        </div>
                      </div>
                    </div>

                    {/* Bank Slip Verification Section */}
                    {selectedOrder.bank_slips && selectedOrder.bank_slips.length > 0 && (
                      <div className="space-y-2">
                        <span className="font-semibold text-muted-foreground text-[10px] uppercase">Bank Transfer Slip OCR Verification</span>
                        {selectedOrder.bank_slips.map((slip) => (
                          <div key={slip.id} className="rounded-lg border bg-card p-3 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <Building className="size-4 text-primary" />
                                <span className="font-semibold text-sm">{slip.bank_name}</span>
                              </div>
                              {getSlipStatusBadge(slip.verification_status)}
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] bg-muted/30 p-2.5 rounded">
                              <div>
                                <span className="text-muted-foreground block text-[10px]">Reference No.</span>
                                <span className="font-mono font-bold text-foreground">{slip.transaction_reference}</span>
                              </div>
                              <div>
                                <span className="text-muted-foreground block text-[10px]">Transferred Amount</span>
                                <span className="font-bold text-foreground">Rs. {Number(slip.amount).toLocaleString()}</span>
                              </div>
                              <div>
                                <span className="text-muted-foreground block text-[10px]">Recipient Account</span>
                                <span className="font-mono text-foreground">{slip.recipient_account_masked || 'Whitelisted'}</span>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <a
                                href={`/api/bff/tenant/commerce/media/${encodeURIComponent(slip.media_attachment_id)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                              >
                                <ImageIcon className="size-3.5" /> View attachment
                              </a>
                              {slip.media_processing_status === 'failed' && slip.media_attachment_id && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => retryMediaMutation.mutate(slip.media_attachment_id)}
                                  disabled={retryMediaMutation.isPending}
                                >
                                  <RefreshCw className="size-3.5" />
                                  {retryMediaMutation.isPending ? 'Retrying...' : 'Retry processing'}
                                </Button>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Action Bar */}
                    {canManage && (
                      <div className="flex flex-wrap gap-2 pt-2 border-t">
                        {(selectedOrder.status === 'payment_review' || selectedOrder.status === 'pending_payment') && (
                          <>
                            <Button
                              size="sm"
                              onClick={() => approveMutation.mutate({ orderId: selectedOrder.id, notes: 'Merchant approved via dashboard' })}
                              disabled={approveMutation.isPending}
                            >
                              <CheckCircle className="size-3.5" />
                              {approveMutation.isPending ? 'Approving...' : 'Approve & Confirm Order'}
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={() => {
                                const reason = prompt('Enter payment rejection reason:') || 'Invalid or fraudulent payment receipt';
                                rejectMutation.mutate({ orderId: selectedOrder.id, reason });
                              }}
                              disabled={rejectMutation.isPending}
                            >
                              <XCircle className="size-3.5" /> Reject Slip
                            </Button>
                          </>
                        )}

                        {selectedOrder.status === 'confirmed' && (
                          <Button
                            size="sm"
                            onClick={() => {
                              const courier = prompt('Enter Courier Name (e.g. PromptX, Domex, Koombiyo):') || 'Courier Partner';
                              const tracking = prompt('Enter Tracking / Waybill Number:') || '';
                              dispatchMutation.mutate({ orderId: selectedOrder.id, courierName: courier, trackingNumber: tracking });
                            }}
                            disabled={dispatchMutation.isPending}
                          >
                            <Truck className="size-3.5" /> Mark Dispatched
                          </Button>
                        )}

                        {selectedOrder.status === 'dispatched' && (
                          <Button
                            size="sm"
                            variant="default"
                            onClick={() => deliverMutation.mutate(selectedOrder.id)}
                            disabled={deliverMutation.isPending}
                          >
                            <Package className="size-3.5" /> Mark Delivered
                          </Button>
                        )}

                        {selectedOrder.status !== 'cancelled' && selectedOrder.status !== 'delivered' && selectedOrder.status !== 'rejected' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              if (confirm('Are you sure you want to cancel this order?')) {
                                cancelMutation.mutate({ orderId: selectedOrder.id, reason: 'Merchant cancelled' });
                              }
                            }}
                            disabled={cancelMutation.isPending}
                          >
                            Cancel Order
                          </Button>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>
            ) : null}
          </div>
        </div>
      )}

      {/* 2. BANK SLIP AUDITS TAB */}
      {activeTab === 'slips' && (
        <Card>
          <CardHeader>
            <CardTitle>Bank Transfer Slip OCR Audit Ledger</CardTitle>
            <CardDescription>
              Platform-wide anti-replay tracking. Scanned receipts are verified against your official store bank accounts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {slipsQuery.isLoading ? (
              <div className="py-8 text-center text-xs text-muted-foreground">Loading audit records...</div>
            ) : (slipsQuery.data || []).length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">No bank transfer slips processed yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-muted/40 text-muted-foreground uppercase text-[10px]">
                    <tr>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Bank</th>
                      <th className="py-2.5 px-3">Transaction Ref</th>
                      <th className="py-2.5 px-3">Slip Amount</th>
                      <th className="py-2.5 px-3">Target Account</th>
                      <th className="py-2.5 px-3">Order</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(slipsQuery.data || []).map((slip) => (
                      <tr key={slip.id} className="hover:bg-muted/30">
                        <td className="py-2.5 px-3 whitespace-nowrap text-muted-foreground">
                          {new Date(slip.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                        </td>
                        <td className="py-2.5 px-3 font-medium">{slip.bank_name}</td>
                        <td className="py-2.5 px-3 font-mono font-semibold">{slip.transaction_reference}</td>
                        <td className="py-2.5 px-3 font-bold">Rs. {Number(slip.amount).toLocaleString()}</td>
                        <td className="py-2.5 px-3 font-mono text-muted-foreground">{slip.recipient_account_masked || 'N/A'}</td>
                        <td className="py-2.5 px-3">
                          {slip.order_number ? (
                            <span className="font-semibold text-primary">{slip.order_number}</span>
                          ) : (
                            <span className="text-muted-foreground italic">No matching order</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">{getSlipStatusBadge(slip.verification_status)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* 3. STORE BANK ACCOUNTS TAB */}
      {activeTab === 'bank_accounts' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <div>
              <h3 className="text-sm font-bold text-foreground">Official Store Bank Accounts</h3>
              <p className="text-xs text-muted-foreground">
                The AI only verifies customer transfer slips if the beneficiary account matches one of these accounts.
              </p>
            </div>
            {canManage && (
              <Button size="sm" onClick={() => setShowAddAcc((v) => !v)}>
                <Plus className="size-4" /> Add Store Bank Account
              </Button>
            )}
          </div>

          {showAddAcc && (
            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Register Official Store Account</CardTitle>
                <CardDescription className="text-xs">
                  Provide your business account number for anti-fraud beneficiary whitelisting.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  className="grid gap-3 sm:grid-cols-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    createAccMutation.mutate();
                  }}
                >
                  <label className="space-y-1 text-xs font-medium">
                    <span>Bank Name *</span>
                    <Input
                      placeholder="e.g. Commercial Bank, Sampath Bank"
                      required
                      value={newAccForm.bank_name}
                      onChange={(e) => setNewAccForm((f) => ({ ...f, bank_name: e.target.value }))}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium">
                    <span>Account Number *</span>
                    <Input
                      placeholder="e.g. 100028471920"
                      required
                      value={newAccForm.account_number}
                      onChange={(e) => setNewAccForm((f) => ({ ...f, account_number: e.target.value }))}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium">
                    <span>Account Name / Business Name *</span>
                    <Input
                      placeholder="e.g. TRIPLE W LABS (PVT) LTD"
                      required
                      value={newAccForm.account_name}
                      onChange={(e) => setNewAccForm((f) => ({ ...f, account_name: e.target.value }))}
                    />
                  </label>
                  <label className="space-y-1 text-xs font-medium">
                    <span>Branch Name (Optional)</span>
                    <Input
                      placeholder="e.g. Kollupitiya Branch"
                      value={newAccForm.branch_name}
                      onChange={(e) => setNewAccForm((f) => ({ ...f, branch_name: e.target.value }))}
                    />
                  </label>

                  <div className="flex gap-2 sm:col-span-2 pt-2">
                    <Button type="submit" size="sm" disabled={createAccMutation.isPending}>
                      {createAccMutation.isPending ? 'Saving...' : 'Save Bank Account'}
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setShowAddAcc(false)}>
                      Cancel
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="p-0">
              {bankAccountsQuery.isLoading ? (
                <div className="p-6 text-center text-xs text-muted-foreground">Loading accounts...</div>
              ) : (bankAccountsQuery.data || []).length === 0 ? (
                <div className="p-8 text-center text-xs text-muted-foreground">
                  No bank accounts registered yet. Add your bank details so customer slips can be verified!
                </div>
              ) : (
                <div className="divide-y">
                  {(bankAccountsQuery.data || []).map((acc) => (
                    <div key={acc.id} className="flex items-center justify-between p-4">
                      <div className="flex items-center gap-3">
                        <span className="grid size-9 place-items-center rounded-lg bg-primary/10 text-primary">
                          <Building className="size-4" />
                        </span>
                        <div>
                          <p className="font-semibold text-sm text-foreground">{acc.bank_name}</p>
                          <p className="font-mono text-xs text-foreground mt-0.5">
                            Account: {acc.account_number} · <span className="font-sans text-muted-foreground">{acc.account_name}</span>
                          </p>
                          {acc.branch_name && (
                            <p className="text-[11px] text-muted-foreground">Branch: {acc.branch_name}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Badge variant="success">Active</Badge>
                        {canManage && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label="Delete Bank Account"
                            onClick={() => {
                              if (confirm(`Remove ${acc.bank_name} account?`)) {
                                deleteAccMutation.mutate(acc.id);
                              }
                            }}
                          >
                            <Trash2 className="size-4 text-muted-foreground hover:text-destructive" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* 4. PRODUCTS CATALOG TAB */}
      {activeTab === 'products' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search className="absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
              <Input
                placeholder="Search products by name or SKU..."
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                className="pl-8 text-xs"
              />
            </div>
            {canManage && (
              <Button
                size="sm"
                onClick={() => {
                  setSelectedProduct(null);
                  setIsProductModalOpen(true);
                }}
              >
                <Plus className="size-4 mr-1.5" /> Add Product
              </Button>
            )}
          </div>

          {productsQuery.isLoading ? (
            <div className="p-12 text-center text-xs text-muted-foreground">Loading product catalog...</div>
          ) : (productsQuery.data?.products || []).length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center space-y-3">
                <div className="mx-auto grid size-12 place-items-center rounded-full bg-muted">
                  <Package className="size-6 text-muted-foreground" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-foreground">No products in catalog</h3>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    Directly upload product photos and configure inventory without requiring an external website or CDN.
                  </p>
                </div>
                {canManage && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setSelectedProduct(null);
                      setIsProductModalOpen(true);
                    }}
                  >
                    <Plus className="size-4 mr-1.5" /> Add First Product
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(productsQuery.data?.products || []).map((p) => (
                <Card key={p.id} className="overflow-hidden flex flex-col justify-between hover:border-primary/50 transition-colors">
                  <div>
                    <div className="relative h-44 w-full bg-muted/40 border-b flex items-center justify-center overflow-hidden">
                      {p.image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.image_url}
                          alt={p.name}
                          className="size-full object-cover"
                        />
                      ) : (
                        <div className="flex flex-col items-center text-muted-foreground/50">
                          <ImageIcon className="size-10 mb-1" />
                          <span className="text-[10px]">No photo</span>
                        </div>
                      )}
                      <div className="absolute top-2 right-2">
                        <Badge
                          variant={
                            p.availability === 'in_stock'
                              ? 'success'
                              : p.availability === 'low_stock'
                              ? 'warning'
                              : 'neutral'
                          }
                          className="text-[10px] capitalize shadow-sm"
                        >
                          {p.availability.replace('_', ' ')}
                        </Badge>
                      </div>
                      {p.category && (
                        <div className="absolute bottom-2 left-2">
                          <Badge variant="outline" className="bg-background/80 backdrop-blur-sm text-[10px]">
                            {p.category}
                          </Badge>
                        </div>
                      )}
                    </div>

                    <CardContent className="p-4 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <h4 className="font-semibold text-sm line-clamp-1">{p.name}</h4>
                          <span className="text-[11px] font-mono text-muted-foreground">SKU: {p.sku}</span>
                        </div>
                      </div>

                      {p.description && (
                        <p className="text-xs text-muted-foreground line-clamp-2">{p.description}</p>
                      )}

                      <div className="flex items-baseline gap-2 pt-1">
                        {p.sale_price !== null && p.sale_price !== undefined ? (
                          <>
                            <span className="text-base font-bold text-foreground font-mono">
                              Rs. {Number(p.sale_price).toLocaleString()}
                            </span>
                            <span className="text-xs text-muted-foreground line-through font-mono">
                              Rs. {Number(p.price).toLocaleString()}
                            </span>
                          </>
                        ) : (
                          <span className="text-base font-bold text-foreground font-mono">
                            Rs. {Number(p.price).toLocaleString()}
                          </span>
                        )}
                        <span className="text-[11px] text-muted-foreground ml-auto">
                          Stock: <strong className="font-mono">{p.stock_quantity}</strong>
                        </span>
                      </div>
                    </CardContent>
                  </div>

                  {canManage && (
                    <div className="flex items-center justify-end gap-2 border-t px-4 py-2.5 bg-muted/20">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          setSelectedProduct(p);
                          setIsProductModalOpen(true);
                        }}
                      >
                        <Edit2 className="size-3.5 mr-1" /> Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="Delete product"
                        onClick={() => {
                          if (confirm(`Are you sure you want to delete ${p.name}?`)) {
                            deleteProductMutation.mutate(p.id);
                          }
                        }}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. CHECKOUT SETTINGS TAB */}
      {activeTab === 'settings' && (
        <CommerceSettingsTab canManage={canManage} />
      )}

      {/* Product Add/Edit Modal */}
      {isProductModalOpen && (
        <ProductCreateModal
          product={selectedProduct}
          onClose={() => {
            setIsProductModalOpen(false);
            setSelectedProduct(null);
          }}
          onSuccess={() => {
            productsQuery.refetch();
          }}
        />
      )}
    </div>
  );
}

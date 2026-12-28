import FilterBar from '../components/FilterBar.jsx';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CampaignManagerPanel from '../components/CampaignManagerPanel.jsx';
import CheckoutSettlementSelector, { getSettlementSummaryText } from '../components/CheckoutSettlementSelector.jsx';
import CustomerCrmPanel from '../components/CustomerCrmPanel.jsx';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import Pagination from '../components/Pagination.jsx';
import PersianDatePicker from '../components/PersianDatePicker.jsx';
import SelectMenu from '../components/SelectMenu.jsx';
import { asset, formatPriceEN, formatTomanEN, normalize } from '../services/content.js';

const MENU_PAGE_SIZE = 12;
const HISTORY_PAGE_SIZE = 8;

const STATUS_LABELS = {
  unpaid: 'پرداخت‌نشده',
  partially_paid: 'پرداخت جزئی',
  paid: 'تسویه‌شده',
  partially_refunded: 'استرداد جزئی',
  refunded: 'مستردشده',
  voided: 'باطل‌شده',
};

const PAYMENT_LABELS = {
  unpaid: 'بدون پرداخت',
  cash: 'نقدی',
  pos_terminal: 'کارت‌خوان',
  card_to_card: 'کارت‌به‌کارت',
  mixed: 'ترکیبی',
  complementary: 'تخفیف ۱۰۰٪',
};

const PAYMENT_OPTIONS = [
  { value: 'pos_terminal', label: 'کارت‌خوان (پوز)' },
  { value: 'cash', label: 'نقدی' },
  { value: 'card_to_card', label: 'کارت‌به‌کارت' },
];

function makeIdemKey(prefix = 'sale') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function parseTomanInput(raw) {
  const cleaned = String(raw ?? '').replace(/[^\d]/g, '');
  if (!cleaned) return 0;
  return Number.parseInt(cleaned, 10) || 0;
}

function calcPercent(amount, pct) {
  if (amount <= 0 || pct <= 0) return 0;
  return Math.floor((amount * pct + 50) / 100);
}

function getManualLineDiscountPercent(item) {
  const source = String(item?.discount_source || '').trim();
  if (source.startsWith('کمپین:')) return 0;
  return Number.parseInt(item?.discount_percent, 10) || 0;
}

function ItemThumb({ src, size = 'md' }) {
  if (src) {
    return <img src={asset(src)} alt="" className={`sales-item-thumb thumb-${size}`} loading="lazy" />;
  }
  return (
    <span className={`sales-item-thumb sales-item-thumb-fallback thumb-${size}`} aria-hidden="true">
      <Icon name="coffee" size={size === 'sm' ? 14 : 18} />
    </span>
  );
}

export default function SalesRegister({
  menu = [],
  categories = [],
  apiClient,
  liveMode,
  currentUser,
  onNotify,
}) {
  const isManager = Boolean(currentUser?.is_manager || currentUser?.is_superuser);
  const [activeTab, setActiveTab] = useState('register');

  // Purchases & CRM state
  const [purchases, setPurchases] = useState([]);
  const [summary, setSummary] = useState({ successful_purchase_count: 0, net_sales_toman: 0, average_purchase_toman: 0 });
  const [loyaltySettings, setLoyaltySettings] = useState({
    threshold_purchases: 5,
    inactive_customer_days: 60,
    reward_title: 'یک نوشیدنی رایگان',
  });
  const [crmData, setCrmData] = useState({ summary: null, customers: [], pagination: null });
  const [crmFilter, setCrmFilter] = useState('all');
  const [crmQuery, setCrmQuery] = useState('');
  const [crmPage, setCrmPage] = useState(1);
  const [crmLoading, setCrmLoading] = useState(false);
  const [crmError, setCrmError] = useState('');
  const [campaigns, setCampaigns] = useState([]);
  const [selectedCampaignId, setSelectedCampaignId] = useState('');
  const [loading, setLoading] = useState(false);

  // New purchase draft state
  const [cart, setCart] = useState([]);
  const [purchaseDiscountPct, setPurchaseDiscountPct] = useState('0');
  const [settlementMode, setSettlementMode] = useState('pos_terminal');
  const [paymentRows, setPaymentRows] = useState([{ id: 'p1', method: 'pos_terminal', amount: '' }]);
  const [note, setNote] = useState('');
  const [allowUnavailableOverride, setAllowUnavailableOverride] = useState(false);
  const [draftKey, setDraftKey] = useState(() => makeIdemKey('buy'));
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [lastReceipt, setLastReceipt] = useState(null);

  // Menu picker filter & pagination
  const [selectedCat, setSelectedCat] = useState('all');
  const [menuQuery, setMenuQuery] = useState('');
  const [menuPage, setMenuPage] = useState(1);

  // History filter & server-side pagination (DATA-01)
  const historyStatuses = [
    { value: 'all', label: 'همه' },
    { value: 'paid', label: 'تسویه‌شده' },
    { value: 'partially_paid', label: 'پرداخت جزئی' },
    { value: 'unpaid', label: 'پرداخت‌نشده' },
    { value: 'partially_refunded', label: 'استرداد جزئی' },
    { value: 'refunded', label: 'مستردشده' },
    { value: 'voided', label: 'باطل‌شده' },
  ];
  const [statusFilter, setStatusFilter] = useState('all');
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyDateFrom, setHistoryDateFrom] = useState('');
  const [historyDateTo, setHistoryDateTo] = useState('');
  const [historyPage, setHistoryPage] = useState(1);
  const [purchasePagination, setPurchasePagination] = useState({
    page: 1,
    page_size: HISTORY_PAGE_SIZE,
    total_filtered: 0,
    total_pages: 1,
  });

  // Optional customer lookup state
  const [phoneSearch, setPhoneSearch] = useState('');
  const [customerResults, setCustomerResults] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');

  // Modals: purchase details (with settle / correct / refund) & customer history
  const [detailsPurchase, setDetailsPurchase] = useState(null);
  const [settleMethod, setSettleMethod] = useState('pos_terminal');
  const [settleAmount, setSettleAmount] = useState('');
  const [modalAction, setModalAction] = useState(null); // 'correct' | 'refund' | null
  const [actionReason, setActionReason] = useState('');
  const [refundAmount, setRefundAmount] = useState('');
  const [fullRefund, setFullRefund] = useState(true);
  const [correctNote, setCorrectNote] = useState('');
  const [correctItems, setCorrectItems] = useState([]);
  const [correctPurchaseDiscountPct, setCorrectPurchaseDiscountPct] = useState('0');
  const [correctAddItemId, setCorrectAddItemId] = useState('');
  const [correctItemsDirty, setCorrectItemsDirty] = useState(false);
  const [correctDiscountDirty, setCorrectDiscountDirty] = useState(false);
  const [correctHasDeletedItems, setCorrectHasDeletedItems] = useState(false);
  const [modalBusy, setModalBusy] = useState(false);
  const [modalErr, setModalErr] = useState('');

  const [customerModal, setCustomerModal] = useState(null);

  const crmRequest = useRef(0);
  const loadCrmData = useCallback(
    async (opts = {}) => {
      if (!liveMode || !apiClient) return;
      const statusParam = opts.status ?? crmFilter;
      const queryParam = opts.q ?? crmQuery;
      const pageParam = opts.page ?? crmPage;
      const ticket = ++crmRequest.current;
      setCrmLoading(true);
      setCrmError('');
      try {
        const mRes = await apiClient.getSalesCustomerMetrics({
          status: statusParam,
          q: queryParam,
          page: pageParam,
          page_size: 20,
        });
        if (ticket !== crmRequest.current) return;
        if (mRes) {
          setCrmData({
            summary: mRes.summary || null,
            customers: mRes.customers || [],
            pagination: mRes.pagination || null,
          });
          if (mRes.loyalty_settings) setLoyaltySettings(mRes.loyalty_settings);
        }
      } catch (err) {
        if (ticket !== crmRequest.current) return;
        setCrmError(err?.message || 'بارگذاری اطلاعات مشتریان با خطا مواجه شد.');
      } finally {
        if (ticket === crmRequest.current) setCrmLoading(false);
      }
    },
    [liveMode, apiClient, crmFilter, crmQuery, crmPage]
  );

  const [historyError, setHistoryError] = useState('');
  const historyRequest = useRef(0);
  const loadHistory = useCallback(async () => {
    if (!liveMode || !apiClient) return;
    const ticket = ++historyRequest.current;
    setLoading(true);
    setHistoryError('');
    try {
      const purchaseParams = {
        filtered_summary: 1,
        page: historyPage,
        page_size: HISTORY_PAGE_SIZE,
      };
      if (statusFilter !== 'all') purchaseParams.status = statusFilter;
      if (historyQuery.trim()) purchaseParams.q = historyQuery.trim();
      if (historyDateFrom.trim()) purchaseParams.date_from = historyDateFrom.trim();
      if (historyDateTo.trim()) purchaseParams.date_to = historyDateTo.trim();

      const pRes = await apiClient.listSalesPurchases(purchaseParams);
      if (ticket !== historyRequest.current) return;
      const rows = Array.isArray(pRes?.purchases) ? pRes.purchases : [];
      setPurchases(rows);
      if (pRes?.pagination) {
        setPurchasePagination(pRes.pagination);
      } else {
        setPurchasePagination({
          page: historyPage,
          page_size: HISTORY_PAGE_SIZE,
          total_filtered: rows.length,
          total_pages: Math.max(1, Math.ceil(rows.length / HISTORY_PAGE_SIZE)),
        });
      }
      if (pRes?.summary) setSummary(pRes.summary);
      if (pRes?.loyalty_settings) setLoyaltySettings(pRes.loyalty_settings);
    } catch {
      if (ticket === historyRequest.current) setHistoryError('دریافت تاریخچه خریدها انجام نشد.');
    } finally {
      if (ticket === historyRequest.current) setLoading(false);
    }
  }, [liveMode, apiClient, historyPage, statusFilter, historyQuery, historyDateFrom, historyDateTo]);

  const loadCampaigns = useCallback(async () => {
    if (!liveMode || !apiClient) return;
    const result = await apiClient.listDiscountCampaigns().catch(() => ({ campaigns: [] }));
    setCampaigns(result?.campaigns || []);
  }, [liveMode, apiClient]);

  const loadSalesData = useCallback(() => Promise.all([loadHistory(), loadCrmData(), loadCampaigns()]),
    [loadHistory, loadCrmData, loadCampaigns]);
  useEffect(() => { loadHistory(); }, [loadHistory]);
  useEffect(() => { loadCrmData(); }, [loadCrmData]);
  useEffect(() => { loadCampaigns(); }, [loadCampaigns]);

  async function handleSaveLoyaltySettings(payload) {
    if (!apiClient) return;
    const res = await apiClient.updateLoyaltySettings(payload);
    if (res?.loyalty_settings) {
      setLoyaltySettings(res.loyalty_settings);
    }
    await loadCrmData();
    onNotify?.('تنظیمات وفاداری و آستانه مشتریان غیرفعال ذخیره شد.');
  }

  useEffect(() => {
    setMenuPage(1);
  }, [selectedCat, menuQuery]);

  const changeHistory = setter => value => { setHistoryPage(1); setter(value); };

  useEffect(() => {
    const q = phoneSearch.trim();
    if (!q || !liveMode || !apiClient) {
      setCustomerResults([]);
      return;
    }
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await apiClient.searchSalesCustomers({ phone: q });
        if (active) setCustomerResults(Array.isArray(res?.customers) ? res.customers : []);
      } catch {
        if (active) setCustomerResults([]);
      }
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [phoneSearch, liveMode, apiClient]);

  const menuImageLookup = useMemo(() => {
    const byId = {};
    const byName = {};
    for (const m of menu) {
      if (m.image) {
        byId[String(m.id)] = m.image;
        if (m.name) byName[m.name] = m.image;
      }
    }
    return { byId, byName };
  }, [menu]);

  const getItemImage = (id, name) => menuImageLookup.byId[String(id)] || menuImageLookup.byName[name] || '';

  const filteredMenu = useMemo(
    () =>
      menu.filter((item) => {
        if (selectedCat !== 'all' && String(item.category) !== String(selectedCat)) return false;
        if (menuQuery.trim() && !normalize(item.name).includes(normalize(menuQuery))) return false;
        return true;
      }),
    [menu, selectedCat, menuQuery]
  );

  const pagedMenu = useMemo(() => {
    const totalPages = Math.max(1, Math.ceil(filteredMenu.length / MENU_PAGE_SIZE));
    const safe = Math.min(menuPage, totalPages);
    return filteredMenu.slice((safe - 1) * MENU_PAGE_SIZE, safe * MENU_PAGE_SIZE);
  }, [filteredMenu, menuPage]);

  const cartQtyById = useMemo(() => {
    const map = {};
    for (const r of cart) map[String(r.menu_item_id)] = r.quantity;
    return map;
  }, [cart]);

  // Client-side preview matching server non-stackable discount rules
  const pricing = useMemo(() => {
    let subtotal = 0;
    let itemDiscount = 0;
    let eligibleBase = 0;
    for (const row of cart) {
      const lineSub = row.price * row.quantity;
      const disc = calcPercent(lineSub, row.discount_percent || 0);
      subtotal += lineSub;
      itemDiscount += disc;
      if (disc === 0) eligibleBase += lineSub;
    }
    const pPct = Math.min(100, Math.max(0, Number.parseInt(purchaseDiscountPct, 10) || 0));
    const purchaseDiscount = calcPercent(eligibleBase, pPct);
    const totalDiscount = itemDiscount + purchaseDiscount;
    const finalPayable = Math.max(0, subtotal - totalDiscount);
    return { subtotal, itemDiscount, purchaseDiscount, totalDiscount, finalPayable, pPct };
  }, [cart, purchaseDiscountPct]);

  const enteredPaymentTotal = useMemo(
    () => paymentRows.reduce((acc, r) => acc + parseTomanInput(r.amount), 0),
    [paymentRows]
  );

  const unavailableCartItems = useMemo(() => {
    const map = new Map(menu.map((m) => [Number(m.id), m]));
    return cart.filter((r) => {
      const m = map.get(Number(r.menu_item_id));
      return m && m.available === false;
    });
  }, [cart, menu]);

  useEffect(() => {
    if (unavailableCartItems.length === 0 && allowUnavailableOverride) {
      setAllowUnavailableOverride(false);
    }
  }, [unavailableCartItems.length, allowUnavailableOverride]);

  const totalHistoryItems = purchasePagination.total_filtered ?? purchases.length;
  const pagedPurchases = useMemo(() => {
    if (liveMode) return purchases;
    const q = normalize(historyQuery);
    if (!q) return purchases;
    return purchases.filter(
      (p) =>
        normalize(p.receipt_code).includes(q) ||
        normalize(p.customer_name_snapshot).includes(q) ||
        normalize(p.customer_phone_snapshot).includes(q)
    );
  }, [liveMode, purchases, historyQuery]);

  function addToCart(item) {
    if (item.available === false && !isManager) {
      setFormError(`محصول «${item.name}» در حال حاضر ناموجود است و امکان ثبت فروش عادی آن وجود ندارد.`);
      return;
    }
    setFormError('');
    setCart((prev) => {
      const idx = prev.findIndex((r) => r.menu_item_id === Number(item.id));
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        { menu_item_id: Number(item.id), name: item.name, price: Number(item.price || 0), quantity: 1, discount_percent: 0 },
      ];
    });
  }

  function updateQty(id, delta) {
    setCart((prev) =>
      prev.map((r) => (r.menu_item_id === id ? { ...r, quantity: r.quantity + delta } : r)).filter((r) => r.quantity > 0)
    );
  }

  function removeFromCart(id) {
    setCart((prev) => prev.filter((r) => r.menu_item_id !== id));
  }

  function updateLineDiscount(id, rawPct) {
    const pct = Math.min(100, Math.max(0, Number.parseInt(rawPct, 10) || 0));
    setCart((prev) => prev.map((r) => (r.menu_item_id === id ? { ...r, discount_percent: pct } : r)));
  }

  function addPaymentRow() {
    const rem = Math.max(0, pricing.finalPayable - enteredPaymentTotal);
    setPaymentRows((prev) => [
      ...prev,
      { id: `p-${Date.now()}`, method: 'cash', amount: rem > 0 ? formatPriceEN(rem) : '' },
    ]);
  }

  function clearCustomer() {
    setSelectedCustomer(null);
    setCustomerName('');
    setCustomerPhone('');
    setPhoneSearch('');
    setCustomerResults([]);
  }

  async function handleCompletePurchase(e) {
    e.preventDefault();
    setFormError('');
    if (!cart.length) {
      setFormError('حداقل یک محصول از منو انتخاب کنید.');
      return;
    }

    const hasCampaign = Boolean(selectedCampaignId);
    const validPayments = paymentRows
      .map((r) => ({ method: r.method, amount_toman: parseTomanInput(r.amount) }))
      .filter((r) => r.amount_toman > 0);

    const isExplicitFullMode =
      settlementMode === 'cash' || settlementMode === 'pos_terminal' || settlementMode === 'card_to_card';
    const isExplicitUnpaid = settlementMode === 'unpaid';

    if (settlementMode === 'custom' && validPayments.length === 0) {
      setFormError('در حالت پرداخت جزئی یا ترکیبی، وارد کردن حداقل یک مبلغ پرداختی الزامی است.');
      return;
    }

    const totalPaying = isExplicitFullMode
      ? pricing.finalPayable
      : isExplicitUnpaid
        ? 0
        : validPayments.reduce((acc, r) => acc + r.amount_toman, 0);

    if (settlementMode === 'custom' && !hasCampaign && totalPaying > pricing.finalPayable) {
      setFormError('مجموع مبالغ پرداختی نمی‌تواند بیشتر از مبلغ قابل پرداخت باشد.');
      return;
    }

    if (unavailableCartItems.length > 0) {
      if (!isManager) {
        setFormError('سبد شامل محصول ناموجود است. فقط مدیر می‌تواند با تأیید صریح آن را ثبت کند.');
        return;
      }
      if (!allowUnavailableOverride) {
        setFormError('سبد شامل محصول ناموجود است. برای ثبت استثنایی، تیک تأیید مدیر را فعال کنید.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = {
        items: cart.map((r) => ({
          menu_item_id: r.menu_item_id,
          quantity: r.quantity,
          discount_percent: r.discount_percent || 0,
        })),
        purchase_discount_percent: pricing.pPct,
        note: note.trim(),
        ...(unavailableCartItems.length > 0 && isManager && allowUnavailableOverride
          ? { allow_unavailable_override: true }
          : {}),
      };
      if (isExplicitFullMode || isExplicitUnpaid) {
        payload.settlement_mode = settlementMode;
      } else {
        payload.payments = validPayments;
      }
      if (hasCampaign) {
        payload.campaign_id = Number(selectedCampaignId);
      }
      if (selectedCustomer) {
        payload.customer_id = selectedCustomer.id;
      } else {
        if (customerName.trim()) payload.customer_name = customerName.trim();
        if (customerPhone.trim()) payload.customer_phone = customerPhone.trim();
      }

      const demoPayments = isExplicitFullMode
        ? pricing.finalPayable > 0
          ? [{ method: settlementMode, amount_toman: pricing.finalPayable }]
          : []
        : isExplicitUnpaid
          ? []
          : validPayments;

      let created;
      if (liveMode && apiClient) {
        const res = await apiClient.createSalesPurchase(payload, { idempotencyKey: draftKey });
        created = res?.purchase;
        await loadSalesData();
      } else {
        created = {
          id: Date.now(),
          purchase_number: purchases.length + 1,
          receipt_code: `SIN-${String(purchases.length + 1).padStart(6, '0')}`,
          is_anonymous: !selectedCustomer && !customerName.trim() && !customerPhone.trim(),
          customer_name_snapshot: selectedCustomer?.name || customerName.trim(),
          customer_phone_snapshot: selectedCustomer?.phone || customerPhone.trim(),
          financial_status: totalPaying >= pricing.finalPayable ? 'paid' : totalPaying > 0 ? 'partially_paid' : 'unpaid',
          payment_method_summary:
            new Set(demoPayments.map((p) => p.method)).size > 1
              ? 'mixed'
              : demoPayments[0]?.method || 'unpaid',
          subtotal_toman: pricing.subtotal,
          total_discount_toman: pricing.totalDiscount,
          final_payable_toman: pricing.finalPayable,
          paid_amount_toman: totalPaying,
          refunded_amount_toman: 0,
          remaining_balance_toman: Math.max(0, pricing.finalPayable - totalPaying),
          note: note.trim(),
          items: cart.map((r, i) => ({
            id: i + 1,
            menu_item_id: r.menu_item_id,
            product_name_snapshot: r.name,
            unit_price_toman_snapshot: r.price,
            quantity: r.quantity,
            final_line_toman: r.price * r.quantity,
          })),
          payments: demoPayments.map((p, i) => ({ id: i + 1, ...p })),
          audit_logs: [],
        };
        setPurchases((prev) => [created, ...prev]);
      }

      setLastReceipt(created);
      setCart([]);
      setPurchaseDiscountPct('0');
      setSelectedCampaignId('');
      setSettlementMode('pos_terminal');
      setPaymentRows([{ id: 'p1', method: 'pos_terminal', amount: '' }]);
      setNote('');
      setAllowUnavailableOverride(false);
      clearCustomer();
      setDraftKey(makeIdemKey('buy'));
      onNotify?.(`فاکتور خرید ${created?.receipt_code || ''} با موفقیت ثبت شد.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'ثبت خرید ناموفق بود.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddSettlementPayment(e) {
    e.preventDefault();
    if (!detailsPurchase || !apiClient) return;
    const amt = parseTomanInput(settleAmount);
    if (amt <= 0) {
      setModalErr('مبلغ پرداخت معتبر وارد کنید.');
      return;
    }
    setModalBusy(true);
    setModalErr('');
    try {
      const res = await apiClient.addSalesPayment(
        detailsPurchase.id,
        { method: settleMethod, amount_toman: amt },
        { idempotencyKey: makeIdemKey('pay') }
      );
      setDetailsPurchase(res.purchase);
      setSettleAmount('');
      await loadSalesData();
      onNotify?.(`پرداخت ${formatTomanEN(amt)} تومان ثبت شد.`);
    } catch (err) {
      setModalErr(err instanceof Error ? err.message : 'ثبت پرداخت ناموفق بود.');
    } finally {
      setModalBusy(false);
    }
  }

  function openCorrectionForm(purchase) {
    const allItems = purchase.items || [];
    const hasDeleted = allItems.some((it) => it.menu_item_id == null);
    const editableItems = allItems
      .filter((it) => it.menu_item_id != null)
      .map((it) => ({
        menu_item_id: Number(it.menu_item_id),
        name: it.product_name_snapshot,
        unit_price_toman: Number(it.unit_price_toman_snapshot || 0),
        quantity: Number(it.quantity || 1),
        discount_percent: getManualLineDiscountPercent(it),
      }));
    setCorrectItems(editableItems);
    const manualPct =
      purchase.discount_details?.manual_purchase_discount_percent ??
      purchase.purchase_discount_percent ??
      0;
    setCorrectPurchaseDiscountPct(String(manualPct));
    setCorrectAddItemId('');
    setCorrectItemsDirty(false);
    setCorrectDiscountDirty(false);
    setCorrectHasDeletedItems(hasDeleted);
    setCorrectNote(purchase.note || '');
    setActionReason('');
    setModalErr('');
    setModalAction('correct');
  }

  function updateCorrectItem(menuItemId, patch) {
    setCorrectItemsDirty(true);
    setCorrectItems((prev) =>
      prev.map((it) => (it.menu_item_id === menuItemId ? { ...it, ...patch } : it))
    );
  }

  function removeCorrectItem(menuItemId) {
    setCorrectItems((prev) => {
      if (prev.length <= 1) return prev;
      setCorrectItemsDirty(true);
      return prev.filter((it) => it.menu_item_id !== menuItemId);
    });
  }

  function addCorrectMenuItem() {
    const idNum = Number(correctAddItemId);
    if (!idNum) return;
    const found = menu.find((m) => Number(m.id) === idNum);
    if (!found) return;
    setCorrectItemsDirty(true);
    setCorrectItems((prev) => {
      const exists = prev.find((it) => it.menu_item_id === idNum);
      if (exists) {
        return prev.map((it) =>
          it.menu_item_id === idNum ? { ...it, quantity: Math.min(200, it.quantity + 1) } : it
        );
      }
      return [
        ...prev,
        {
          menu_item_id: idNum,
          name: found.name,
          unit_price_toman: parseTomanInput(found.price),
          quantity: 1,
          discount_percent: 0,
        },
      ];
    });
    setCorrectAddItemId('');
  }

  async function handleManagerCorrection(e) {
    e.preventDefault();
    if (!detailsPurchase || !apiClient) return;
    if (actionReason.trim().length < 3) {
      setModalErr('ثبت دلیل اصلاح فاکتور الزامی است (حداقل ۳ کاراکتر).');
      return;
    }
    setModalBusy(true);
    setModalErr('');
    try {
      const payload = {
        reason: actionReason.trim(),
        note: correctNote.trim(),
      };
      if (!correctHasDeletedItems && correctItemsDirty && correctItems.length > 0) {
        payload.items = correctItems.map((it) => ({
          menu_item_id: Number(it.menu_item_id),
          quantity: Math.max(1, Number.parseInt(it.quantity, 10) || 1),
          discount_percent: Math.min(100, Math.max(0, Number.parseInt(it.discount_percent, 10) || 0)),
        }));
      }
      if (!correctHasDeletedItems && correctDiscountDirty) {
        payload.purchase_discount_percent = Math.min(
          100,
          Math.max(0, Number.parseInt(correctPurchaseDiscountPct, 10) || 0)
        );
      }
      const res = await apiClient.correctSalesPurchase(detailsPurchase.id, payload);
      setDetailsPurchase(res.purchase);
      setModalAction(null);
      setActionReason('');
      await loadSalesData();
      onNotify?.(`اصلاح فاکتور ${res.purchase.receipt_code} با موفقیت ثبت شد.`);
    } catch (err) {
      setModalErr(err instanceof Error ? err.message : 'اصلاح فاکتور ناموفق بود.');
    } finally {
      setModalBusy(false);
    }
  }

  async function handleManagerRefund(e) {
    e.preventDefault();
    if (!detailsPurchase || !apiClient) return;
    setModalBusy(true);
    setModalErr('');
    try {
      const payload = {
        reason: actionReason.trim(),
        full_refund: fullRefund,
        ...(fullRefund ? {} : { amount_toman: parseTomanInput(refundAmount) }),
      };
      const res = await apiClient.refundSalesPurchase(detailsPurchase.id, payload);
      setDetailsPurchase(res.purchase);
      setModalAction(null);
      setActionReason('');
      setRefundAmount('');
      await loadSalesData();
      onNotify?.(
        res.loyalty_stamp_reversed
          ? 'استرداد کامل ثبت و امتیاز وفاداری برگشت داده شد.'
          : 'استرداد با موفقیت ثبت شد.'
      );
    } catch (err) {
      setModalErr(err instanceof Error ? err.message : 'ثبت استرداد ناموفق بود.');
    } finally {
      setModalBusy(false);
    }
  }

  async function handleManagerVoid(e) {
    e.preventDefault();
    if (!detailsPurchase || !apiClient) return;
    setModalBusy(true);
    setModalErr('');
    try {
      const res = await apiClient.voidSalesPurchase(detailsPurchase.id, {
        reason: actionReason.trim(),
      });
      setDetailsPurchase(res.purchase);
      setModalAction(null);
      setActionReason('');
      await loadSalesData();
      onNotify?.(`فاکتور ${res.purchase.receipt_code} با موفقیت باطل شد.`);
    } catch (err) {
      setModalErr(err instanceof Error ? err.message : 'ابطال فاکتور ناموفق بود.');
    } finally {
      setModalBusy(false);
    }
  }

  async function openCustomerHistory(cust) {
    if (!liveMode || !apiClient) {
      setCustomerModal({ customer: cust, purchases: [], loyalty_history: [] });
      return;
    }
    try {
      const res = await apiClient.getSalesCustomer(cust.id);
      setCustomerModal(res);
    } catch {
      onNotify?.('بارگذاری تاریخچه مشتری ناموفق بود.');
    }
  }

  return (
    <section aria-label="ثبت خرید و تاریخچه فروش">
      <div className="sales-top-bar">
        <div className="sales-tabs" role="tablist" aria-label="بخش‌های فروش">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'register'}
            className={`sales-tab-btn ${activeTab === 'register' ? 'active' : ''}`}
            onClick={() => setActiveTab('register')}
            data-testid="sales-tab-register"
          >
            ثبت خرید و فاکتورها
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'customers'}
            className={`sales-tab-btn ${activeTab === 'customers' ? 'active' : ''}`}
            onClick={() => setActiveTab('customers')}
            data-testid="sales-tab-customers"
          >
            مشتریان و وفاداری ({formatTomanEN(crmData.summary?.total_customers ?? crmData.customers.length)})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'campaigns'}
            className={`sales-tab-btn ${activeTab === 'campaigns' ? 'active' : ''}`}
            onClick={() => setActiveTab('campaigns')}
            data-testid="sales-tab-campaigns"
          >
            کمپین‌های تخفیف ({formatTomanEN(campaigns.length)})
          </button>
        </div>
        {liveMode && (
          <button type="button" className="secondary-button" onClick={loadSalesData} disabled={loading}>
            {loading ? 'در حال به‌روزرسانی…' : 'به‌روزرسانی آمار'}
          </button>
        )}
      </div>

      {/* Live Financial Metrics Strip */}
      {loading || historyError ? (
        <p role="status" className="empty-inline">
          {loading ? 'در حال دریافت جمع فیلترشده…' : 'جمع فیلترشده در دسترس نیست. از فهرست دوباره تلاش کنید.'}
        </p>
      ) : <div className="sales-kpi-strip" data-testid="sales-kpi-strip">
        <div className="sales-kpi-card">
          <small>خریدهای موفق</small>
          <strong className="ltr-num" data-testid="kpi-purchase-count">{formatTomanEN(summary.successful_purchase_count)}</strong>
        </div>
        <div className="sales-kpi-card">
          <small>فروش خالص</small>
          <strong data-testid="kpi-net-sales"><span className="ltr-num">{formatTomanEN(summary.net_sales_toman)}</span> تومان</strong>
        </div>
        <div className="sales-kpi-card">
          <small>میانگین هر خرید</small>
          <strong><span className="ltr-num">{formatTomanEN(summary.average_purchase_toman)}</span> تومان</strong>
        </div>
      </div>}

      {activeTab === 'register' ? (
        <div className="sales-grid">
          {/* Left: Simple Sales Registration */}
          <div className="sales-panel">
            <div className="sales-panel-head">
              <h2>ثبت خرید جدید</h2>
              <span className="sales-badge">آستانه وفاداری: {formatTomanEN(loyaltySettings.threshold_purchases)} خرید</span>
            </div>

            {lastReceipt && (
              <div className="sales-receipt-banner" data-testid="sales-receipt-confirmation">
                <div>
                  <strong>فاکتور {lastReceipt.receipt_code} ثبت شد</strong>
                  <div>
                    <small>
                      مبلغ قابل پرداخت: <span className="ltr-num">{formatTomanEN(lastReceipt.final_payable_toman)}</span> تومان
                      {lastReceipt.total_discount_toman > 0 && (
                        <> · تخفیف: <span className="ltr-num">{formatTomanEN(lastReceipt.total_discount_toman)}</span> تومان</>
                      )}
                      {lastReceipt.discount_details?.campaign_name && (
                        <> · کمپین: {lastReceipt.discount_details.campaign_name}</>
                      )}
                      {' · '}وضعیت: {STATUS_LABELS[lastReceipt.financial_status]}
                    </small>
                  </div>
                </div>
                <button type="button" className="secondary-button" onClick={() => setDetailsPurchase(lastReceipt)}>
                  مشاهده رسید
                </button>
              </div>
            )}

            <form onSubmit={handleCompletePurchase} data-testid="sales-purchase-form">
              {/* Optional Customer Selection */}
              <div className="sales-customer-box" data-testid="sales-customer-section">
                <div className="sales-customer-top">
                  <strong>مشتری (اختیاری — خالی = خرید ناشناس)</strong>
                  {(selectedCustomer || customerName || customerPhone) && (
                    <button type="button" className="text-button" onClick={clearCustomer}>
                      پاک کردن
                    </button>
                  )}
                </div>

                {liveMode && (
                  <div className="sales-field">
                    <label htmlFor="sales-phone-lookup">جست‌وجوی مشتری با شماره تلفن</label>
                    <input
                      id="sales-phone-lookup"
                      type="tel"
                      inputMode="tel"
                      dir="ltr"
                      value={phoneSearch}
                      onChange={(e) => setPhoneSearch(e.target.value)}
                      placeholder="0915..."
                    />
                    {customerResults.length > 0 && (
                      <div className="sales-customer-results" data-testid="sales-customer-results">
                        {customerResults.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            className="sales-customer-result-btn"
                            onClick={() => {
                              setSelectedCustomer(c);
                              setCustomerName(c.name || '');
                              setCustomerPhone(c.phone || '');
                              setPhoneSearch('');
                              setCustomerResults([]);
                            }}
                            data-testid={`sales-customer-opt-${c.id}`}
                          >
                            <span><strong>{c.name || 'بدون نام'}</strong></span>
                            <span dir="ltr">{c.phone}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {selectedCustomer ? (
                  <div data-testid="sales-selected-customer">
                    <div className="sales-customer-top" style={{ marginBottom: 0 }}>
                      <div>
                        <strong>{selectedCustomer.name || 'مشتری ثبت‌شده'}</strong>{' '}
                        {selectedCustomer.phone && <span dir="ltr">({selectedCustomer.phone})</span>}
                      </div>
                      {selectedCustomer.metrics && (
                        <span className="sales-badge status-paid">
                          امتیاز وفاداری: {formatTomanEN(selectedCustomer.metrics.loyalty_stamps)} / {formatTomanEN(selectedCustomer.metrics.loyalty_threshold)}
                        </span>
                      )}
                    </div>
                    {selectedCustomer.note && (
                      <div className="sales-customer-note">یادداشت مشتری: {selectedCustomer.note}</div>
                    )}
                  </div>
                ) : (
                  <div className="sales-form-row" style={{ marginBottom: 0 }}>
                    <div className="sales-field" style={{ marginBottom: 0 }}>
                      <label htmlFor="sales-cust-name">نام مشتری (اختیاری)</label>
                      <input id="sales-cust-name" value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="خالی = ناشناس" />
                    </div>
                    <div className="sales-field" style={{ marginBottom: 0 }}>
                      <label htmlFor="sales-cust-phone">شماره تلفن (اختیاری)</label>
                      <input id="sales-cust-phone" type="tel" inputMode="tel" dir="ltr" value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="0915..." />
                    </div>
                  </div>
                )}
              </div>

              {/* Product Picker */}
              <div className="sales-form-row">
                <div className="sales-field">
                  <label htmlFor="sales-cat-filter">دسته‌بندی منو</label>
                  <SelectMenu
                    id="sales-cat-filter"
                    ariaLabel="دسته‌بندی منو"
                    value={selectedCat}
                    onChange={setSelectedCat}
                    options={[
                      { value: 'all', label: `همهٔ دسته‌ها (${formatTomanEN(menu.length)})` },
                      ...categories.map((c) => ({ value: String(c.id), label: c.name })),
                    ]}
                  />
                </div>
                <div className="sales-field">
                  <label htmlFor="sales-menu-search">جست‌وجوی محصول</label>
                  <input
                    id="sales-menu-search"
                    value={menuQuery}
                    onChange={(e) => setMenuQuery(e.target.value)}
                    placeholder="نام محصول…"
                  />
                </div>
              </div>

              {pagedMenu.length === 0 ? (
                <div className="sn-state" role="status" data-testid="sales-menu-empty">
                  <p>{menu.length === 0 ? 'هیچ محصولی در منو ثبت نشده است. ابتدا از بخش منو آیتم‌ها را اضافه کنید.' : 'محصولی با این جست‌وجو یا دسته‌بندی پیدا نشد.'}</p>
                </div>
              ) : (
              <div className="sales-menu-grid" data-testid="sales-menu-grid">
                {pagedMenu.map((item) => {
                  const qty = cartQtyById[String(item.id)] || 0;
                  const isUnavailable = item.available === false;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`sales-menu-card ${qty > 0 ? 'is-selected' : ''} ${isUnavailable ? 'is-unavailable' : ''}`}
                      onClick={() => addToCart(item)}
                      aria-label={isUnavailable ? `${item.name} (ناموجود)` : `افزودن ${item.name}`}
                      data-testid={`sales-menu-item-${item.id}`}
                    >
                      <span className="sales-thumb-wrap">
                        <ItemThumb src={item.image} size="md" />
                        {qty > 0 && <span className="sales-thumb-qty" dir="ltr">×{qty}</span>}
                      </span>
                      <span className="sales-menu-card-body">
                        <strong>
                          {item.name}
                          {isUnavailable && (
                            <span className="sales-unavailable-tag" data-testid={`sales-unavailable-badge-${item.id}`}>
                              ناموجود
                            </span>
                          )}
                        </strong>
                        <small><span className="ltr-num">{formatTomanEN(item.price)}</span> تومان</small>
                      </span>
                      <span className="sales-plus-btn" aria-hidden="true">
                        <Icon name="plus" size={16} />
                      </span>
                    </button>
                  );
                })}
              </div>
              )}

              <Pagination
                page={menuPage}
                totalItems={filteredMenu.length}
                pageSize={MENU_PAGE_SIZE}
                onPageChange={setMenuPage}
                label="صفحه‌بندی محصولات منو"
              />

              {/* Selected Items Cart */}
              {cart.length > 0 && (
                <div className="sales-cart-grid" data-testid="sales-cart-list">
                  {cart.map((row) => (
                    <div key={row.menu_item_id} className="sales-cart-item">
                      <div className="sales-cart-top">
                        <span className="sales-item-with-thumb">
                          <ItemThumb src={getItemImage(row.menu_item_id, row.name)} size="sm" />
                          <strong>{row.name}</strong>
                        </span>
                        <div className="sales-qty-controls">
                          <button type="button" className="sales-qty-btn" onClick={() => updateQty(row.menu_item_id, -1)} aria-label="کاهش">−</button>
                          <span dir="ltr">{row.quantity}</span>
                          <button type="button" className="sales-qty-btn" onClick={() => updateQty(row.menu_item_id, 1)} aria-label="افزایش">+</button>
                          <button
                            type="button"
                            className="sales-qty-btn"
                            style={{ color: '#991b1b' }}
                            onClick={() => removeFromCart(row.menu_item_id)}
                            aria-label={`حذف ${row.name} از سبد`}
                            title="حذف از سبد"
                            data-testid={`sales-cart-remove-${row.menu_item_id}`}
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      </div>
                      <div className="sales-cart-meta">
                        <span><span className="ltr-num">{formatTomanEN(row.price * row.quantity)}</span> تومان</span>
                        <label className="sales-disc-inline">
                          <span>تخفیف٪</span>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            dir="ltr"
                            value={row.discount_percent || 0}
                            onChange={(e) => updateLineDiscount(row.menu_item_id, e.target.value)}
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Active Campaign Selector (backend-authoritative pricing) */}
              {liveMode && campaigns.some((c) => c.is_currently_valid) && (
                <div className="sales-field" data-testid="sales-campaign-selector">
                  <label>اعمال کمپین تخفیف فعال (محاسبه توسط سرور)</label>
                  <SelectMenu
                    ariaLabel="انتخاب کمپین تخفیف فعال"
                    value={selectedCampaignId}
                    onChange={setSelectedCampaignId}
                    options={[
                      { value: '', label: 'بدون کمپین تخفیف' },
                      ...campaigns
                        .filter((c) => c.is_currently_valid)
                        .map((c) => ({
                          value: String(c.id),
                          label:
                            c.discount_type === 'fixed_toman'
                              ? `${c.name} (${formatTomanEN(c.fixed_amount_toman)} تومان)`
                              : `${c.name} (${formatTomanEN(c.percentage)}%)`,
                        })),
                    ]}
                  />
                  {selectedCampaignId && (
                    <small style={{ color: '#566451' }}>
                      تخفیف و مبلغ نهایی کمپین هنگام ثبت توسط موتور قیمت‌گذاری سرور محاسبه می‌شود.
                    </small>
                  )}
                </div>
              )}

              {unavailableCartItems.length > 0 && (
                <div className="sales-override-warning" role="alert" data-testid="sales-unavailable-override-box">
                  <strong>هشدار محصول ناموجود در سبد: {unavailableCartItems.map((i) => i.name).join('، ')}</strong>
                  {isManager ? (
                    <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={allowUnavailableOverride}
                        onChange={(e) => setAllowUnavailableOverride(e.target.checked)}
                        data-testid="sales-unavailable-override-checkbox"
                      />
                      <span>تأیید صریح مدیر برای ثبت فروش استثنایی محصول ناموجود (با ثبت در تاریخچه ممیزی)</span>
                    </label>
                  ) : (
                    <span>فقط مدیر مجاز به ثبت فروش استثنایی برای محصولات ناموجود است.</span>
                  )}
                </div>
              )}

              {/* Explicit Settlement Mode & Split/Partial Payments */}
              <CheckoutSettlementSelector
                settlementMode={settlementMode}
                onSelectMode={setSettlementMode}
                paymentRows={paymentRows}
                onChangePaymentRows={setPaymentRows}
                onAddPaymentRow={addPaymentRow}
                paymentOptions={PAYMENT_OPTIONS}
                pricingFinalPayable={pricing.finalPayable}
                hasCampaign={Boolean(selectedCampaignId)}
              />

              <div className="sales-form-row" style={{ marginBottom: '0.65rem' }}>
                <div className="sales-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="sales-purchase-discount">تخفیف کل فاکتور (درصد)</label>
                  <input
                    id="sales-purchase-discount"
                    type="number"
                    min={0}
                    max={100}
                    dir="ltr"
                    value={purchaseDiscountPct}
                    onChange={(e) => setPurchaseDiscountPct(e.target.value)}
                  />
                </div>
                <div className="sales-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="sales-note">توضیح فاکتور (اختیاری)</label>
                  <input id="sales-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="توضیح مالی یا رسید…" />
                </div>
              </div>

              {/* Authoritative Summary Preview */}
              <div className="sales-totals-box">
                <div className="sales-total-line">
                  <span>جمع کل محصولات:</span>
                  <span><span className="ltr-num">{formatTomanEN(pricing.subtotal)}</span> تومان</span>
                </div>
                {pricing.totalDiscount > 0 && (
                  <div className="sales-total-line">
                    <span>مجموع تخفیف (غیرقابل تجمیع):</span>
                    <span>−<span className="ltr-num">{formatTomanEN(pricing.totalDiscount)}</span> تومان</span>
                  </div>
                )}
                <div className="sales-total-line is-grand">
                  <span>مبلغ قابل پرداخت:</span>
                  <span data-testid="sales-final-payable"><span className="ltr-num">{formatTomanEN(pricing.finalPayable)}</span> تومان</span>
                </div>
              </div>

              {formError && <p className="field-error" role="alert" style={{ marginTop: '0.6rem' }}>{formError}</p>}

              <div className="sales-card-footer" style={{ marginTop: '0.85rem' }}>
                <small style={{ color: settlementMode === 'unpaid' ? '#8b3023' : '#6b6358' }} data-testid="sales-settlement-summary">
                  {getSettlementSummaryText(settlementMode, {
                    hasCampaign: Boolean(selectedCampaignId),
                    finalPayable: pricing.finalPayable,
                    enteredPaymentTotal,
                  })}
                </small>
                <button type="submit" className="primary-button" disabled={submitting} data-testid="sales-submit-purchase">
                  {submitting ? 'در حال ثبت…' : 'ثبت و نهایی‌سازی خرید'}
                </button>
              </div>
            </form>
          </div>

          {/* Right: Purchase History */}
          <div className="sales-panel">
            <div className="sales-panel-head">
              <h2>تاریخچه خریدها ({formatTomanEN(totalHistoryItems)})</h2>
            </div>
            <FilterBar name="فیلتر تاریخچه خرید" query={historyQuery} onQuery={changeHistory(setHistoryQuery)}
              dates={[historyDateFrom, historyDateTo, (from, to) => { setHistoryPage(1); setHistoryDateFrom(from); setHistoryDateTo(to); }]}
              items={[{ label: 'وضعیت', value: historyStatuses.find(option => option.value === statusFilter && option.value !== 'all')?.label,
                remove: () => changeHistory(setStatusFilter)('all') }]}
              onReset={() => setStatusFilter('all')} search={<input
                type="search"
                value={historyQuery}
                onChange={(e) => changeHistory(setHistoryQuery)(e.target.value)}
                placeholder="جست‌وجوی رسید (SIN-...)، نام یا شماره تلفن مشتری…"
                aria-label="جست‌وجو در تاریخچه فروش"
                data-testid="sales-history-search"
              />
              }>
              <SelectMenu
                compact
                ariaLabel="فیلتر وضعیت مالی"
                value={statusFilter}
                onChange={changeHistory(setStatusFilter)}
                options={historyStatuses}
              />
              <PersianDatePicker
                id="sales-history-date-from"
                value={historyDateFrom}
                onChange={changeHistory(setHistoryDateFrom)}
                placeholder="از تاریخ"
                ariaLabel="فیلتر تاریخ شروع خریدها"
                testId="sales-history-date-from"
              />
              <PersianDatePicker
                id="sales-history-date-to"
                value={historyDateTo}
                onChange={changeHistory(setHistoryDateTo)}
                placeholder="تا تاریخ"
                ariaLabel="فیلتر تاریخ پایان خریدها"
                testId="sales-history-date-to"
              />
            </FilterBar>

            {historyError ? <p role="alert">{historyError} <button type="button" onClick={loadHistory}>تلاش مجدد</button></p> :
              loading ? <p role="status">در حال دریافت خریدها…</p> : pagedPurchases.length === 0 ? (
              <p className="empty-inline">خریدی برای نمایش پیدا نشد.</p>
            ) : (
              <>
                <div className="sales-history-list" data-testid="sales-purchase-history">
                  {pagedPurchases.map((p) => {
                    const pItems = p.items || [];
                    const totalQty = pItems.reduce((s, it) => s + Number(it.quantity || 0), 0);
                    return (
                      <article key={p.id} className="sales-purchase-card" data-testid={`sales-purchase-card-${p.id}`}>
                        <div className="sales-purchase-head">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0 }}>
                            <span className="sales-receipt-num" dir="ltr">{p.receipt_code}</span>
                            <strong>{p.is_anonymous ? 'خرید ناشناس' : (p.customer_name_snapshot || p.customer_phone_snapshot)}</strong>
                          </div>
                          <span className={`sales-badge status-${p.financial_status}`}>
                            {STATUS_LABELS[p.financial_status] || p.financial_status}
                          </span>
                        </div>

                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', fontSize: '0.8rem', color: '#5d554a' }}>
                          <span className="sales-badge">{PAYMENT_LABELS[p.payment_method_summary] || p.payment_method_summary}</span>
                          {p.total_discount_toman > 0 && (
                            <span className="sales-badge">تخفیف: <span className="ltr-num">{formatTomanEN(p.total_discount_toman)}</span></span>
                          )}
                          {p.remaining_balance_toman > 0 && (
                            <span className="sales-badge status-partially_paid">مانده: <span className="ltr-num">{formatTomanEN(p.remaining_balance_toman)}</span></span>
                          )}
                        </div>

                        <button type="button" className="sales-summary-bar" onClick={() => setDetailsPurchase(p)}>
                          <span className="sales-thumb-stack">
                            {pItems.slice(0, 3).map((it) => (
                              <ItemThumb key={it.id} src={getItemImage(it.menu_item_id, it.product_name_snapshot)} size="sm" />
                            ))}
                            {pItems.length > 3 && <span className="sales-thumb-more" dir="ltr">+{pItems.length - 3}</span>}
                          </span>
                          <span className="sales-summary-copy">
                            <strong>{formatTomanEN(totalQty)} عدد ({formatTomanEN(pItems.length)} محصول)</strong>
                            <small>{pItems.map((it) => `${it.quantity}× ${it.product_name_snapshot}`).join('، ')}</small>
                          </span>
                        </button>

                        <div className="sales-card-footer">
                          <strong><span className="ltr-num">{formatTomanEN(p.final_payable_toman)}</span> تومان</strong>
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => {
                              setDetailsPurchase(p);
                              setModalAction(null);
                              setModalErr('');
                            }}
                            data-testid={`sales-details-btn-${p.id}`}
                          >
                            جزئیات فاکتور
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
                <Pagination
                  page={historyPage}
                  totalItems={totalHistoryItems}
                  pageSize={HISTORY_PAGE_SIZE}
                  onPageChange={setHistoryPage}
                  label="صفحه‌بندی تاریخچه خریدها"
                />
              </>
            )}
          </div>
        </div>
      ) : activeTab === 'customers' ? (
        /* Tab 2: Customers CRM, Inactive Customers & Loyalty Settings */
        <CustomerCrmPanel
          crmData={crmData}
          loyaltySettings={loyaltySettings}
          isManager={isManager}
          liveMode={liveMode}
          crmFilter={crmFilter}
          crmQuery={crmQuery}
          crmPage={crmPage}
          crmLoading={crmLoading}
          crmError={crmError}
          onFilterChange={(nextFilter) => {
            setCrmFilter(nextFilter);
            setCrmPage(1);
          }}
          onQueryChange={(nextQ) => {
            setCrmQuery(nextQ);
            setCrmPage(1);
          }}
          onPageChange={(nextPage) => setCrmPage(nextPage)}
          onSaveSettings={handleSaveLoyaltySettings}
          onOpenHistory={openCustomerHistory}
        />
      ) : (
        /* Tab 3: Discount Campaigns Management & Mandatory Backend Preview */
        <CampaignManagerPanel
          campaigns={campaigns}
          menu={menu}
          categories={categories}
          isManager={isManager}
          liveMode={liveMode}
          apiClient={apiClient}
          onReload={loadSalesData}
          onNotify={onNotify}
        />
      )}

      {/* Purchase Details, Settlement, Manager Correction & Refund Modal */}
      {detailsPurchase && (
        <Modal title={`فاکتور ${detailsPurchase.receipt_code}`} onClose={() => { setDetailsPurchase(null); setModalAction(null); setModalErr(''); }}>
          <div className="sales-modal-body" data-testid="sales-details-modal">
            <div className="sales-details-grid">
              <div><small>وضعیت مالی</small><span className={`sales-badge status-${detailsPurchase.financial_status}`}>{STATUS_LABELS[detailsPurchase.financial_status]}</span></div>
              <div><small>مشتری</small><strong>{detailsPurchase.is_anonymous ? 'خرید ناشناس' : (detailsPurchase.customer_name_snapshot || detailsPurchase.customer_phone_snapshot)}</strong></div>
              <div><small>مبلغ قابل پرداخت</small><strong><span className="ltr-num">{formatTomanEN(detailsPurchase.final_payable_toman)}</span> تومان</strong></div>
              <div><small>پرداخت‌شده / مانده</small><strong><span className="ltr-num">{formatTomanEN(detailsPurchase.paid_amount_toman)}</span> / <span className="ltr-num">{formatTomanEN(detailsPurchase.remaining_balance_toman)}</span></strong></div>
            </div>

            {detailsPurchase.note && <div className="sales-audit-entry"><strong>توضیح فاکتور:</strong> {detailsPurchase.note}</div>}

            <div>
              <strong>اقلام فاکتور</strong>
              <div style={{ display: 'grid', gap: '0.4rem', marginTop: '0.4rem' }}>
                {(detailsPurchase.items || []).map((it) => (
                  <div key={it.id} className="sales-cart-item" style={{ padding: '0.5rem 0.65rem' }}>
                    <div className="sales-cart-top">
                      <span className="sales-item-with-thumb">
                        <ItemThumb src={getItemImage(it.menu_item_id, it.product_name_snapshot)} size="sm" />
                        <strong>{it.quantity}× {it.product_name_snapshot}</strong>
                      </span>
                      <span><span className="ltr-num">{formatTomanEN(it.final_line_toman)}</span> تومان</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <strong>پرداخت‌ها ({formatTomanEN((detailsPurchase.payments || []).length)})</strong>
              <div style={{ display: 'grid', gap: '0.35rem', marginTop: '0.35rem' }}>
                {(detailsPurchase.payments || []).map((pay) => (
                  <div key={pay.id} className="sales-audit-entry" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>{PAYMENT_LABELS[pay.method] || pay.method}</span>
                    <strong><span className="ltr-num">{formatTomanEN(pay.amount_toman)}</span> تومان</strong>
                  </div>
                ))}
              </div>
            </div>

            {liveMode && detailsPurchase.remaining_balance_toman > 0 && detailsPurchase.financial_status !== 'refunded' && detailsPurchase.financial_status !== 'voided' && (
              <form onSubmit={handleAddSettlementPayment} className="sales-payment-box" style={{ margin: 0 }}>
                <strong>ثبت پرداخت مانده (<span className="ltr-num">{formatTomanEN(detailsPurchase.remaining_balance_toman)}</span> تومان)</strong>
                <div className="sales-payment-row">
                  <SelectMenu ariaLabel="روش پرداخت مانده" value={settleMethod} onChange={setSettleMethod} options={PAYMENT_OPTIONS} />
                  <input
                    type="text"
                    inputMode="numeric"
                    dir="ltr"
                    placeholder={formatTomanEN(detailsPurchase.remaining_balance_toman)}
                    value={settleAmount}
                    onChange={(e) => setSettleAmount(formatPriceEN(e.target.value))}
                  />
                  <button type="submit" className="primary-button" disabled={modalBusy}>ثبت</button>
                </div>
              </form>
            )}

            {liveMode && isManager && detailsPurchase.financial_status !== 'refunded' && detailsPurchase.financial_status !== 'voided' && !modalAction && (
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => openCorrectionForm(detailsPurchase)}
                  data-testid="sales-open-correct-btn"
                >
                  اصلاح فاکتور (مدیر)
                </button>
                {detailsPurchase.financial_status === 'unpaid' &&
                  detailsPurchase.paid_amount_toman === 0 &&
                  (detailsPurchase.payments || []).length === 0 && (
                    <button
                      type="button"
                      className="danger-button"
                      onClick={() => { setModalAction('void'); setActionReason(''); setModalErr(''); }}
                      data-testid="sales-open-void-btn"
                    >
                      ابطال فاکتور (مدیر)
                    </button>
                  )}
                {detailsPurchase.paid_amount_toman - detailsPurchase.refunded_amount_toman > 0 && (
                  <button
                    type="button"
                    className="danger-button"
                    onClick={() => { setModalAction('refund'); setFullRefund(true); setRefundAmount(''); setActionReason(''); setModalErr(''); }}
                    data-testid="sales-open-refund-btn"
                  >
                    استرداد وجه (مدیر)
                  </button>
                )}
              </div>
            )}

            {modalAction === 'correct' && (
              <form onSubmit={handleManagerCorrection} className="sales-payment-box" style={{ margin: 0 }} data-testid="sales-correct-form">
                <strong>اصلاح فاکتور با ثبت لاگ مالی</strong>
                <div className="sales-audit-entry" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                  <span>مبلغ فعلی فاکتور: <strong className="ltr-num">{formatTomanEN(detailsPurchase.final_payable_toman)}</strong> تومان</span>
                  <span>پرداخت‌شده: <strong className="ltr-num">{formatTomanEN(detailsPurchase.paid_amount_toman)}</strong> تومان</span>
                </div>

                {correctHasDeletedItems ? (
                  <p className="sales-audit-entry" style={{ margin: 0, color: '#78350f' }} data-testid="sales-correct-deleted-items-notice">
                    این فاکتور شامل محصول حذف‌شده از منو است؛ برای حفظ سوابق و قیمت‌های تاریخی، فقط اصلاح توضیح فاکتور مجاز است.
                  </p>
                ) : correctItems.length > 0 && (
                  <div style={{ display: 'grid', gap: '0.45rem' }} data-testid="sales-correct-items-list">
                    <small style={{ color: '#5d554a' }}>ویرایش اقلام، تعداد و تخفیف سطر (محاسبه نهایی توسط سرور انجام می‌شود)</small>
                    {correctItems.map((it) => (
                      <div key={it.menu_item_id} className="sales-cart-item" style={{ padding: '0.45rem 0.6rem' }} data-testid={`sales-correct-item-${it.menu_item_id}`}>
                        <div className="sales-cart-top" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                          <strong>{it.name}</strong>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                            <button
                              type="button"
                              className="secondary-button"
                              style={{ minWidth: '34px', minHeight: '34px', padding: '0 0.45rem' }}
                              aria-label={`کاهش تعداد ${it.name}`}
                              onClick={() => updateCorrectItem(it.menu_item_id, { quantity: Math.max(1, it.quantity - 1) })}
                              data-testid={`sales-correct-dec-${it.menu_item_id}`}
                            >
                              −
                            </button>
                            <span className="ltr-num" style={{ minWidth: '1.5rem', textAlign: 'center', fontWeight: 700 }} data-testid={`sales-correct-qty-${it.menu_item_id}`}>
                              {it.quantity}
                            </span>
                            <button
                              type="button"
                              className="secondary-button"
                              style={{ minWidth: '34px', minHeight: '34px', padding: '0 0.45rem' }}
                              aria-label={`افزایش تعداد ${it.name}`}
                              onClick={() => updateCorrectItem(it.menu_item_id, { quantity: Math.min(200, it.quantity + 1) })}
                              data-testid={`sales-correct-inc-${it.menu_item_id}`}
                            >
                              +
                            </button>
                            <label style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', fontSize: '0.8rem' }}>
                              <span>تخفیف٪</span>
                              <input
                                type="number"
                                min="0"
                                max="100"
                                dir="ltr"
                                style={{ width: '3.6rem' }}
                                value={it.discount_percent}
                                onChange={(e) => updateCorrectItem(it.menu_item_id, { discount_percent: Math.min(100, Math.max(0, Number.parseInt(e.target.value, 10) || 0)) })}
                                data-testid={`sales-correct-disc-${it.menu_item_id}`}
                              />
                            </label>
                            <button
                              type="button"
                              className="danger-button"
                              style={{ minWidth: '34px', minHeight: '34px', padding: '0 0.45rem' }}
                              aria-label={`حذف ${it.name}`}
                              disabled={correctItems.length <= 1}
                              onClick={() => removeCorrectItem(it.menu_item_id)}
                              data-testid={`sales-correct-rm-${it.menu_item_id}`}
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}

                    {menu.length > 0 && (
                      <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                        <SelectMenu
                          compact
                          ariaLabel="افزودن محصول به فاکتور"
                          value={correctAddItemId}
                          onChange={setCorrectAddItemId}
                          options={[
                            { value: '', label: 'افزودن محصول دیگر…' },
                            ...menu.map((m) => ({ value: String(m.id), label: `${m.name} (${formatTomanEN(parseTomanInput(m.price))} ت)` })),
                          ]}
                        />
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={addCorrectMenuItem}
                          disabled={!correctAddItemId}
                          data-testid="sales-correct-add-item"
                        >
                          افزودن
                        </button>
                      </div>
                    )}

                    <div className="sales-field" style={{ marginBottom: 0 }}>
                      <label htmlFor="correct-purchase-discount">تخفیف کلی فاکتور (درصد ۰ تا ۱۰۰)</label>
                      <input
                        id="correct-purchase-discount"
                        type="number"
                        min="0"
                        max="100"
                        dir="ltr"
                        value={correctPurchaseDiscountPct}
                        onChange={(e) => {
                          setCorrectDiscountDirty(true);
                          setCorrectPurchaseDiscountPct(e.target.value);
                        }}
                      />
                    </div>
                  </div>
                )}

                <div className="sales-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="correct-reason">دلیل اصلاح *</label>
                  <input id="correct-reason" value={actionReason} onChange={(e) => setActionReason(e.target.value)} required placeholder="دلیل دقیق اصلاح را بنویسید…" />
                </div>
                <div className="sales-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="correct-note">توضیح جدید فاکتور</label>
                  <input id="correct-note" value={correctNote} onChange={(e) => setCorrectNote(e.target.value)} />
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                  <button type="button" className="secondary-button" onClick={() => { setModalAction(null); setModalErr(''); }}>انصراف</button>
                  <button type="submit" className="primary-button" disabled={modalBusy} data-testid="sales-confirm-correct">ثبت اصلاح</button>
                </div>
              </form>
            )}

            {modalAction === 'void' && (
              <form onSubmit={handleManagerVoid} className="sales-payment-box" style={{ margin: 0 }} data-testid="sales-void-form">
                <strong>ابطال فاکتور پرداخت‌نشده (با ثبت در تاریخچه حسابرسی)</strong>
                <p style={{ margin: 0, fontSize: '0.84rem', color: '#6b5e50' }}>
                  پس از ابطال، امکان ثبت پرداخت، اصلاح یا استرداد برای این فاکتور وجود نخواهد داشت و از گزارش‌های فروش حذف می‌شود.
                </p>
                <div className="sales-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="void-reason">دلیل ابطال *</label>
                  <input id="void-reason" value={actionReason} onChange={(e) => setActionReason(e.target.value)} required placeholder="دلیل دقیق ابطال فاکتور…" />
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                  <button type="button" className="secondary-button" onClick={() => { setModalAction(null); setModalErr(''); }}>انصراف</button>
                  <button type="submit" className="danger-button" disabled={modalBusy} data-testid="sales-confirm-void">تأیید ابطال</button>
                </div>
              </form>
            )}

            {modalAction === 'refund' && (
              <form onSubmit={handleManagerRefund} className="sales-payment-box" style={{ margin: 0 }} data-testid="sales-refund-form">
                <strong>ثبت استرداد وجه</strong>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.88rem' }}>
                  <input type="checkbox" checked={fullRefund} onChange={(e) => setFullRefund(e.target.checked)} />
                  استرداد کامل (برگشت امتیاز وفاداری در صورت تعلق)
                </label>
                {!fullRefund && (
                  <div className="sales-field" style={{ marginBottom: 0 }}>
                    <label htmlFor="refund-amt">مبلغ استرداد (تومان)</label>
                    <input id="refund-amt" dir="ltr" value={refundAmount} onChange={(e) => setRefundAmount(formatPriceEN(e.target.value))} required />
                  </div>
                )}
                <div className="sales-field" style={{ marginBottom: 0 }}>
                  <label htmlFor="refund-reason">دلیل استرداد *</label>
                  <input id="refund-reason" value={actionReason} onChange={(e) => setActionReason(e.target.value)} required placeholder="دلیل دقیق استرداد…" />
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                  <button type="button" className="secondary-button" onClick={() => { setModalAction(null); setModalErr(''); }}>انصراف</button>
                  <button type="submit" className="danger-button" disabled={modalBusy} data-testid="sales-confirm-refund">تأیید استرداد</button>
                </div>
              </form>
            )}

            {modalErr && <p className="field-error" role="alert">{modalErr}</p>}

            {(detailsPurchase.audit_logs || []).length > 0 && (
              <div>
                <strong>تاریخچه حسابرسی ({formatTomanEN(detailsPurchase.audit_logs.length)})</strong>
                <div style={{ display: 'grid', gap: '0.35rem', marginTop: '0.35rem' }} data-testid="sales-audit-logs">
                  {detailsPurchase.audit_logs.map((log) => (
                    <div key={log.id} className="sales-audit-entry">
                      <strong>نسخه {formatTomanEN(log.revision_number)}</strong> — {log.reason}
                      <div><small>توسط: {log.actor_username} · تغییر مبلغ: <span className="ltr-num">{log.amount_delta_toman > 0 ? '+' : ''}{formatTomanEN(log.amount_delta_toman)}</span> تومان</small></div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Customer Purchase History Modal */}
      {customerModal && (
        <Modal title={`تاریخچه خریدهای ${customerModal.customer?.name || 'مشتری'}`} onClose={() => setCustomerModal(null)}>
          <div className="sales-modal-body" data-testid="sales-customer-history-modal">
            <div className="sales-details-grid">
              <div><small>شماره تلفن</small><strong dir="ltr">{customerModal.customer?.phone || '—'}</strong></div>
              <div><small>امتیاز وفاداری</small><strong>{formatTomanEN(customerModal.customer?.metrics?.loyalty_stamps || 0)} / {formatTomanEN(customerModal.customer?.metrics?.loyalty_threshold || 5)}</strong></div>
            </div>
            {(customerModal.purchases || []).length === 0 ? (
              <p className="empty-inline">خریدی برای این مشتری ثبت نشده است.</p>
            ) : (
              <div style={{ display: 'grid', gap: '0.45rem' }}>
                {customerModal.purchases.map((p) => (
                  <div key={p.id} className="sales-audit-entry" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <strong>{p.receipt_code}</strong> · {STATUS_LABELS[p.financial_status]}
                      <div><small>{(p.items || []).map((i) => `${i.quantity}× ${i.product_name_snapshot}`).join('، ')}</small></div>
                    </div>
                    <strong><span className="ltr-num">{formatTomanEN(p.final_payable_toman)}</span> تومان</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}

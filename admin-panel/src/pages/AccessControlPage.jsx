import FilterBar from '../components/FilterBar.jsx';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import PersianDatePicker from '../components/PersianDatePicker.jsx';
import SelectMenu from '../components/SelectMenu.jsx';
import { formatTomanEN } from '../services/content.js';

const DEMO_PERMISSIONS = [
  {
    id: 1,
    key: 'sales.manage_sales_financials',
    category: 'sales',
    category_label: 'فروش و مشتریان',
    label: 'مدیریت مالی فروش، تخفیف‌ها و مشتریان',
    description: 'اصلاح فاکتور، استرداد کامل/جزئی، تغییر شماره تماس مشتری، تنظیمات وفاداری و کمپین‌های تخفیف.',
    risk: 'sensitive',
  },
  {
    id: 2,
    key: 'expenses.manage_expenses',
    category: 'expenses',
    category_label: 'هزینه‌های کافه و رویداد',
    label: 'مدیریت هزینه‌ها و دسته‌بندی هزینه‌ها',
    description: 'ثبت، ویرایش با دلیل و ابطال هزینه‌های کافه و رویداد بدون دسترسی به مدیریت مالی فروش.',
    risk: 'sensitive',
  },
  {
    id: 3,
    key: 'reports.view_management_reports',
    category: 'reports',
    category_label: 'گزارش‌های مدیریتی',
    label: 'مشاهده گزارش‌های مالی و خروجی PDF',
    description: 'مشاهده داشبورد فروش/هزینه‌ها، تراز عملیاتی تقریبی و دریافت فایل PDF گزارش.',
    risk: 'standard',
  },
  {
    id: 4,
    key: 'accounts.manage_rbac',
    category: 'access',
    category_label: 'امنیت، نقش‌ها و ممیزی',
    label: 'مدیریت نقش‌ها، مجوزها و گزارش ممیزی',
    description: 'ایجاد و ویرایش نقش‌ها، تخصیص نقش به کارکنان و مشاهده تاریخچه تغییرناپذیر ممیزی.',
    risk: 'critical',
  },
];

const DEMO_ROLES = [
  { id: 1, name: 'sales_manager', permissions: ['sales.manage_sales_financials', 'expenses.manage_expenses'], member_count: 1, is_protected: true },
  { id: 2, name: 'expense_operator', permissions: ['expenses.manage_expenses'], member_count: 1, is_protected: false },
];

const DEMO_USERS = [
  { id: 1, username: 'owner_admin', first_name: 'مدیر', last_name: 'اصلی', is_active: true, is_staff: true, is_superuser: true, is_manager: true, is_expense_manager: true, can_manage_rbac: true, roles: [{ id: 1, name: 'sales_manager' }] },
  { id: 2, username: 'barista_staff', first_name: 'کارمند', last_name: 'کافه', is_active: true, is_staff: true, is_superuser: false, is_manager: false, is_expense_manager: false, can_manage_rbac: false, roles: [] },
];

const DEMO_AUDIT = [
  {
    id: 'sec-1',
    source: 'security',
    source_label: 'امنیت و دسترسی',
    action: 'role_created',
    action_label: 'ایجاد نقش',
    target_label: 'expense_operator',
    reason: 'ایجاد نقش تفکیک‌شده مدیریت هزینه‌ها',
    amount_delta_toman: null,
    before_snapshot: {},
    after_snapshot: { name: 'expense_operator', permissions: ['expenses.manage_expenses'] },
    actor: 'owner_admin',
    created_at: '2026-12-22T10:15:00+03:30',
    created_at_jalali: '۱۴۰۵-۱۰-۰۱',
  },
];

function permissionAccessType(permKey) {
  if (String(permKey || '').includes('view_')) {
    return { label: 'مشاهده (View)', tone: 'neutral' };
  }
  return { label: 'مدیریت (Manage)', tone: 'gold' };
}

const SNAPSHOT_KEY_LABELS = {
  id: 'شناسه',
  name: 'نام نقش',
  permissions: 'مجوزها',
  is_protected: 'نقش سیستمی',
  member_count: 'تعداد اعضا',
  roles: 'نقش‌ها',
  amount_toman: 'مبلغ (تومان)',
  status: 'وضعیت',
  title: 'عنوان',
};

function formatSnapshotPairs(snapshot, permissionsCatalog = []) {
  if (!snapshot || typeof snapshot !== 'object' || Object.keys(snapshot).length === 0) {
    return [{ k: 'وضعیت', v: 'مقدار قبلی ثبت نشده' }];
  }
  const permMap = new Map((permissionsCatalog || []).map((p) => [p.key, p.label]));
  return Object.entries(snapshot).map(([k, v]) => {
    const label = SNAPSHOT_KEY_LABELS[k] || k;
    let display = '';
    if (typeof v === 'boolean') {
      display = v ? 'بله' : 'خیر';
    } else if (Array.isArray(v)) {
      display =
        v.length === 0
          ? 'بدون مورد'
          : v
              .map((item) => {
                if (typeof item === 'object' && item?.name) return item.name;
                return permMap.get(String(item)) || String(item);
              })
              .join('، ');
    } else if (typeof v === 'object' && v !== null) {
      display = Object.entries(v)
        .map(([sk, sv]) => `${SNAPSHOT_KEY_LABELS[sk] || sk}: ${sv}`)
        .join(' · ');
    } else {
      display = String(v);
    }
    return { k: label, v: display };
  });
}

export default function AccessControlPage({ apiClient, liveMode, currentUser, onNotify }) {
  // Two focused views: 'roles' (Roles, Categorized Permission Matrix & Users) | 'audit' (Searchable Security Audit Log)
  const [activeView, setActiveView] = useState('roles');
  const [permissions, setPermissions] = useState(liveMode ? [] : DEMO_PERMISSIONS);
  const [roles, setRoles] = useState(liveMode ? [] : DEMO_ROLES);
  const [users, setUsers] = useState(liveMode ? [] : DEMO_USERS);
  const [auditLogs, setAuditLogs] = useState(liveMode ? [] : DEMO_AUDIT);

  // Audit filters & pagination
  const [auditSource, setAuditSource] = useState('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditDateFrom, setAuditDateFrom] = useState('');
  const [auditDateTo, setAuditDateTo] = useState('');
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);
  const [expandedAuditId, setExpandedAuditId] = useState(null);
  const [selectedAudit, setSelectedAudit] = useState(null);

  // Expandable permission categories
  const [openCategories, setOpenCategories] = useState({ sales: true, expenses: true, reports: true, access: true });

  const [loading, setLoading] = useState(Boolean(liveMode));
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);

  // Modal states
  const [editingUser, setEditingUser] = useState(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState([]);
  const [userReason, setUserReason] = useState('');

  const [editingRole, setEditingRole] = useState(null);
  const [roleName, setRoleName] = useState('');
  const [rolePerms, setRolePerms] = useState([]);
  const [roleReason, setRoleReason] = useState('');

  const [deletingRole, setDeletingRole] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  const canManageRbac = !liveMode || Boolean(currentUser?.can_manage_rbac || currentUser?.is_superuser);

  const loadAll = useCallback(async () => {
    if (!liveMode || !apiClient) return;
    setLoading(true);
    setError('');
    setForbidden(false);
    try {
      const [permRes, roleRes, userRes] = await Promise.all([
        apiClient.listRbacPermissions(),
        apiClient.listRbacRoles(),
        apiClient.listRbacUsers(),
      ]);
      setPermissions(permRes?.permissions || []);
      setRoles(roleRes?.roles || []);
      setUsers(userRes?.users || []);
    } catch (err) {
      if (err?.status === 403) {
        setForbidden(true);
      } else {
        setError(err?.message || 'دریافت اطلاعات نقش‌ها و دسترسی‌ها با خطا مواجه شد.');
      }
    } finally {
      setLoading(false);
    }
  }, [apiClient, liveMode]);

  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState('');
  const auditRequest = useRef(0);
  const loadAudit = useCallback(async (source, pageNum) => {
    if (!liveMode || !apiClient) return;
    setAuditLoading(true);
    setAuditError('');
    const ticket = ++auditRequest.current;
    try {
      const res = await apiClient.listRbacAuditLogs({ source, page: pageNum, page_size: 20, q: auditSearch.trim(), date_from: auditDateFrom, date_to: auditDateTo });
      if (ticket !== auditRequest.current) return;
      setAuditLogs(res?.entries || []);
      setAuditTotalPages(res?.total_pages || 1);
    } catch (err) {
      if (ticket !== auditRequest.current) return;
      if (err?.status === 403) {
        setForbidden(true);
      } else {
        setAuditError(err?.message || 'دریافت گزارش ممیزی با خطا مواجه شد.');
      }
    } finally {
      if (ticket === auditRequest.current) setAuditLoading(false);
    }
  }, [apiClient, liveMode, auditSearch, auditDateFrom, auditDateTo]);

  useEffect(() => {
    if (canManageRbac) loadAll();
  }, [canManageRbac, loadAll]);

  useEffect(() => {
    if (liveMode && canManageRbac && !forbidden) {
      loadAudit(auditSource, auditPage);
    }
  }, [auditSource, auditPage, forbidden, liveMode, canManageRbac, loadAudit]);

  const groupedPermissions = useMemo(() => {
    const map = new Map();
    for (const perm of permissions) {
      const key = perm.category || 'other';
      if (!map.has(key)) {
        map.set(key, {
          category: key,
          category_label: perm.category_label || 'سایر مجوزها',
          items: [],
        });
      }
      map.get(key).items.push(perm);
    }
    return Array.from(map.values());
  }, [permissions]);

  const filteredAuditLogs = useMemo(() => {
    if (liveMode) return auditLogs;
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (q) {
        const hay = `${entry.actor || ''} ${entry.action_label || ''} ${entry.target_label || ''} ${entry.reason || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const isoDay = String(entry.created_at || '').slice(0, 10);
      if (auditDateFrom && isoDay && isoDay < auditDateFrom) return false;
      if (auditDateTo && isoDay && isoDay > auditDateTo) return false;
      return true;
    });
  }, [liveMode, auditLogs, auditSearch, auditDateFrom, auditDateTo]);

  const openUserModal = (user) => {
    setEditingUser(user);
    setSelectedRoleIds((user.roles || []).map((r) => r.id));
    setUserReason('');
    setModalError('');
  };

  const handleSaveUserRoles = async (e) => {
    e.preventDefault();
    if (!editingUser) return;
    if (userReason.trim().length < 3) {
      setModalError('ذکر دلیل تغییر نقش‌های کاربر (حداقل ۳ کاراکتر) الزامی است.');
      return;
    }
    if (!liveMode || !apiClient) {
      setEditingUser(null);
      onNotify?.('تغییر نقش کاربر در حالت پیش‌نمایش ثبت شد.');
      return;
    }
    setSubmitting(true);
    setModalError('');
    try {
      await apiClient.updateRbacUserRoles(editingUser.id, {
        role_ids: selectedRoleIds,
        reason: userReason.trim(),
      });
      setEditingUser(null);
      onNotify?.(`نقش‌های کاربر «${editingUser.username}» با ثبت در ممیزی به‌روزرسانی شد.`);
      await loadAll();
      if (auditPage === 1) await loadAudit(auditSource, 1); else setAuditPage(1);
    } catch (err) {
      setModalError(err?.message || 'ذخیره نقش‌های کاربر با خطا مواجه شد.');
    } finally {
      setSubmitting(false);
    }
  };

  const openCreateRole = () => {
    setEditingRole({ mode: 'create' });
    setRoleName('');
    setRolePerms([]);
    setRoleReason('');
    setModalError('');
  };

  const openEditRole = (role) => {
    setEditingRole({ mode: 'edit', role });
    setRoleName(role.name);
    setRolePerms([...(role.permissions || [])]);
    setRoleReason('');
    setModalError('');
  };

  const handleSaveRole = async (e) => {
    e.preventDefault();
    if (!editingRole) return;
    if (roleName.trim().length < 2) {
      setModalError('نام نقش باید حداقل ۲ کاراکتر باشد.');
      return;
    }
    if (roleReason.trim().length < 3) {
      setModalError('ذکر دلیل تغییر امنیتی (حداقل ۳ کاراکتر) الزامی است.');
      return;
    }
    if (!liveMode || !apiClient) {
      setEditingRole(null);
      onNotify?.('تغییرات نقش در حالت پیش‌نمایش ثبت شد.');
      return;
    }
    setSubmitting(true);
    setModalError('');
    try {
      if (editingRole.mode === 'create') {
        await apiClient.createRbacRole({
          name: roleName.trim(),
          permissions: rolePerms,
          reason: roleReason.trim(),
        });
        onNotify?.(`نقش جدید «${roleName.trim()}» ایجاد شد.`);
      } else {
        await apiClient.updateRbacRole(editingRole.role.id, {
          name: roleName.trim(),
          permissions: rolePerms,
          reason: roleReason.trim(),
        });
        onNotify?.(`مجوزهای نقش «${roleName.trim()}» به‌روزرسانی شد.`);
      }
      setEditingRole(null);
      await loadAll();
      if (auditPage === 1) await loadAudit(auditSource, 1); else setAuditPage(1);
    } catch (err) {
      setModalError(err?.message || 'ذخیره نقش با خطا مواجه شد.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteRole = async (e) => {
    e.preventDefault();
    if (!deletingRole) return;
    if (deleteReason.trim().length < 3) {
      setModalError('ذکر دلیل حذف نقش الزامی است.');
      return;
    }
    if (!liveMode || !apiClient) {
      setDeletingRole(null);
      return;
    }
    setSubmitting(true);
    setModalError('');
    try {
      await apiClient.deleteRbacRole(deletingRole.id, { reason: deleteReason.trim() });
      onNotify?.(`نقش «${deletingRole.name}» با ثبت در ممیزی حذف شد.`);
      setDeletingRole(null);
      await loadAll();
      if (auditPage === 1) await loadAudit(auditSource, 1); else setAuditPage(1);
    } catch (err) {
      setModalError(err?.message || 'حذف نقش با خطا مواجه شد.');
    } finally {
      setSubmitting(false);
    }
  };

  if (forbidden || (liveMode && !canManageRbac)) {
    return (
      <section className="sn-page" aria-labelledby="access-heading">
        <div className="sn-state forbidden" role="alert" data-testid="access-forbidden">
          <Icon name="lock" size={32} />
          <h2 id="access-heading" className="sn-page-title">دسترسی محدود به مدیر امنیت و سوپرکاربر</h2>
          <p className="sn-page-subtitle">
            مدیریت نقش‌ها، مجوزها و مشاهده تاریخچه ممیزی فقط برای سوپرکاربران یا کارکنان دارای مجوز صریح مدیریت دسترسی مجاز است.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="sn-page" aria-labelledby="access-heading" data-testid="access-page">
      {/* Clean Page Header */}
      <header className="sn-page-header">
        <div className="sn-page-title-wrap">
          <h2 id="access-heading" className="sn-page-title">مدیریت دسترسی و گزارش ممیزی</h2>
          <p className="sn-page-subtitle">تعریف نقش‌ها، تفکیک مجوزهای مشاهده و مدیریت، و ردیابی تغییرناپذیر تغییرات امنیتی</p>
        </div>
        <div className="sn-page-actions">
          <button
            type="button"
            className="sn-btn sn-btn-primary"
            onClick={openCreateRole}
            data-testid="rbac-create-role-btn"
          >
            <Icon name="plus" size={18} />
            <span>ایجاد نقش جدید</span>
          </button>
        </div>
      </header>

      {/* Two Clearly Separated Views */}
      <nav className="sn-segmented" role="tablist" aria-label="نمای مدیریت دسترسی">
        <button
          type="button"
          role="tab"
          className={`sn-seg-btn ${activeView === 'roles' ? 'active' : ''}`}
          aria-selected={activeView === 'roles'}
          onClick={() => setActiveView('roles')}
          data-testid="tab-roles"
        >
          <Icon name="shield" size={17} />
          <span>نقش‌ها و مجوزها ({roles.length})</span>
        </button>
        <button
          type="button"
          role="tab"
          className={`sn-seg-btn ${activeView === 'audit' ? 'active' : ''}`}
          aria-selected={activeView === 'audit'}
          onClick={() => setActiveView('audit')}
          data-testid="tab-audit"
        >
          <Icon name="history" size={17} />
          <span>گزارش ممیزی امنیتی</span>
        </button>
      </nav>

      {loading && (
        <div className="sn-state" role="status" aria-live="polite">
          <p>در حال بارگذاری نقش‌ها، کارکنان و مجوزها…</p>
        </div>
      )}

      {!loading && error && (
        <div className="sn-state error" role="alert">
          <p>{error}</p>
          <button type="button" className="sn-btn" onClick={loadAll}>تلاش مجدد</button>
        </div>
      )}

      {/* VIEW A — Roles, Categorized Permission Matrix & Assigned Users */}
      {!loading && !error && activeView === 'roles' && (
        <>
          {/* Existing Roles Cards */}
          <article className="sn-card" data-testid="rbac-roles-panel">
            <div className="sn-card-header">
              <div>
                <h2 className="sn-card-title">نقش‌های تعریف‌شده</h2>
                <p className="sn-card-subtitle">هر نقش مجموعه‌ای از مجوزهای مشخص است که به یک یا چند کارمند تخصیص می‌یابد</p>
              </div>
              <span className="sn-badge">{roles.length} نقش فعال</span>
            </div>

            {roles.length === 0 ? (
              <div className="sn-state" role="status">
                <p>هنوز نقشی تعریف نشده است. برای تفکیک دسترسی کارکنان، اولین نقش را ایجاد کنید.</p>
                <button type="button" className="sn-btn sn-btn-primary" onClick={openCreateRole}>
                  <Icon name="plus" size={16} />
                  <span>ایجاد نقش جدید</span>
                </button>
              </div>
            ) : (
            <div className="acc-roles-grid">
              {roles.map((r) => (
                <div key={r.id} className="acc-role-card">
                  <div>
                    <div className="acc-role-head">
                      <h3 className="acc-role-name">{r.name}</h3>
                      {r.is_protected ? (
                        <span className="sn-badge gold">نقش سیستمی</span>
                      ) : (
                        <span className="sn-badge neutral">{r.member_count} عضو</span>
                      )}
                    </div>
                    <p className="sn-card-subtitle" style={{ marginTop: 6 }}>
                      {r.is_protected
                        ? `نقش پایه سیستم (${r.member_count} عضو)`
                        : 'نقش سفارشی با مجوزهای تفکیک‌شده'}
                    </p>
                  </div>

                  <div className="acc-badge-row">
                    {r.permissions.length === 0 ? (
                      <span className="sn-badge neutral">بدون مجوز مدیریتی</span>
                    ) : (
                      r.permissions.map((pKey) => {
                        const meta = permissions.find((p) => p.key === pKey);
                        const tone = meta?.risk === 'critical' ? 'danger' : meta?.risk === 'sensitive' ? 'gold' : '';
                        return (
                          <span key={pKey} className={`sn-badge ${tone}`}>
                            {meta?.label || pKey}
                          </span>
                        );
                      })
                    )}
                  </div>

                  <div className="acc-actions">
                    <button
                      type="button"
                      className="sn-btn sn-btn-sm"
                      onClick={() => openEditRole(r)}
                      data-testid={`edit-role-${r.name}`}
                    >
                      ویرایش مجوزها
                    </button>
                    {!r.is_protected && (
                      <button
                        type="button"
                        className="sn-btn sn-btn-sm sn-btn-danger"
                        onClick={() => { setDeletingRole(r); setDeleteReason(''); setModalError(''); }}
                        data-testid={`delete-role-${r.name}`}
                      >
                        حذف نقش
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            )}
          </article>

          {/* Categorized Expandable Permission Matrix */}
          <article className="sn-card" data-testid="rbac-permission-matrix">
            <div className="sn-card-header">
              <div>
                <h2 className="sn-card-title">ماتریس مجوزها به تفکیک بخش</h2>
                <p className="sn-card-subtitle">تفکیک روشن میان مجوزهای مشاهده و مدیریت و نقش‌های دارای هر مجوز</p>
              </div>
            </div>

            <div className="acc-group-list">
              {groupedPermissions.map((grp) => {
                const isOpen = Boolean(openCategories[grp.category]);
                return (
                  <div key={grp.category} className="acc-group">
                    <button
                      type="button"
                      className="acc-group-toggle"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setOpenCategories((prev) => ({ ...prev, [grp.category]: !prev[grp.category] }))
                      }
                    >
                      <span>{grp.category_label} ({grp.items.length})</span>
                      <Icon name={isOpen ? 'up' : 'down'} size={16} />
                    </button>
                    {isOpen && (
                      <div className="acc-group-body">
                        {grp.items.map((perm) => {
                          const accessType = permissionAccessType(perm.key);
                          const holdingRoles = roles.filter((r) => (r.permissions || []).includes(perm.key));
                          return (
                            <div key={perm.key} className="acc-perm-row">
                              <div className="acc-perm-info">
                                <div className="acc-badge-row">
                                  <strong>{perm.label}</strong>
                                  <span className={`sn-badge ${accessType.tone}`}>{accessType.label}</span>
                                  {perm.risk === 'critical' && <span className="sn-badge danger">بسیار حساس</span>}
                                </div>
                                <small>{perm.description}</small>
                              </div>
                              <div className="acc-badge-row" aria-label="نقش‌های دارای این مجوز">
                                {holdingRoles.length === 0 ? (
                                  <span className="sn-badge neutral">فقط سوپرکاربر</span>
                                ) : (
                                  holdingRoles.map((hr) => (
                                    <span key={hr.id} className="sn-badge">{hr.name}</span>
                                  ))
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </article>

          {/* Assigned Staff Users */}
          <article className="sn-card" data-testid="rbac-users-panel">
            <div className="sn-card-header">
              <div>
                <h2 className="sn-card-title">کارکنان و نقش‌های تخصیص‌داده‌شده</h2>
                <p className="sn-card-subtitle">تخصیص یک یا چند نقش به هر کارمند با ثبت خودکار دلیل در گزارش ممیزی</p>
              </div>
              <span className="sn-badge">{users.length} کاربر فعال</span>
            </div>

            {/* Desktop Table */}
            <div className="sn-table-wrap sn-table-desktop">
              <table className="sn-table">
                <thead>
                  <tr>
                    <th>کاربر</th>
                    <th>سطح دسترسی مؤثر</th>
                    <th>نقش‌های فعلی</th>
                    <th>عملیات</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <strong>{u.username}</strong>
                        {(u.first_name || u.last_name) && (
                          <div><small className="sn-kpi-label">{`${u.first_name} ${u.last_name}`.trim()}</small></div>
                        )}
                      </td>
                      <td>
                        <div className="acc-badge-row">
                          {u.is_superuser && <span className="sn-badge gold">سوپرکاربر</span>}
                          {u.is_manager && <span className="sn-badge">مدیر فروش</span>}
                          {u.is_expense_manager && <span className="sn-badge">مدیر هزینه</span>}
                          {u.can_manage_rbac && <span className="sn-badge danger">مدیر دسترسی</span>}
                          {!u.is_superuser && !u.is_manager && !u.is_expense_manager && !u.can_manage_rbac && (
                            <span className="sn-badge neutral">کارمند عادی</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <div className="acc-badge-row">
                          {(u.roles || []).length === 0 ? (
                            <span className="sn-badge neutral">بدون نقش گروهی</span>
                          ) : (
                            u.roles.map((r) => <span key={r.id} className="sn-badge">{r.name}</span>)
                          )}
                        </div>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="sn-btn sn-btn-sm"
                          onClick={() => openUserModal(u)}
                          data-testid={`edit-user-roles-${u.username}`}
                        >
                          تغییر نقش‌ها
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile User Record Cards (< 768px) */}
            <div className="sn-mobile-list" aria-label="فهرست کاربران در نمای موبایل">
              {users.map((u) => (
                <div key={u.id} className="sn-mobile-item">
                  <div className="sn-mobile-item-head">
                    <strong>{u.username}</strong>
                    {u.is_superuser ? (
                      <span className="sn-badge gold">سوپرکاربر</span>
                    ) : u.can_manage_rbac ? (
                      <span className="sn-badge danger">مدیر دسترسی</span>
                    ) : (
                      <span className="sn-badge neutral">کارمند</span>
                    )}
                  </div>
                  <div className="acc-badge-row">
                    {(u.roles || []).length === 0 ? (
                      <span className="sn-badge neutral">بدون نقش گروهی</span>
                    ) : (
                      u.roles.map((r) => <span key={r.id} className="sn-badge">{r.name}</span>)
                    )}
                  </div>
                  <button
                    type="button"
                    className="sn-btn sn-btn-sm"
                    onClick={() => openUserModal(u)}
                  >
                    تغییر نقش‌ها
                  </button>
                </div>
              ))}
            </div>
          </article>
        </>
      )}

      {/* VIEW B — Searchable Security Audit Log */}
      {!loading && !error && activeView === 'audit' && (
        <article className="sn-card" data-testid="rbac-audit-panel">
          <div className="sn-card-header">
            <div>
              <h2 className="sn-card-title">گزارش ممیزی امنیتی و مالی</h2>
              <p className="sn-card-subtitle">تاریخچه تغییرناپذیر عملیات نقش‌ها، فروش و هزینه‌ها</p>
            </div>
          </div>

          <div className="sn-notice" role="note">
            تمامی سوابق ممیزی در لایه سرور و پایگاه داده محافظت‌شده و تغییرناپذیر (غیرقابل ویرایش و غیرقابل حذف) هستند.
          </div>

          <FilterBar name="فیلترهای گزارش ممیزی" query={auditSearch}
            onQuery={value => { setAuditSearch(value); setAuditPage(1); }}
            dates={[auditDateFrom, auditDateTo, (from, to) => { setAuditDateFrom(from); setAuditDateTo(to); setAuditPage(1); }]}
            items={[{ label: 'منبع', value: { security: 'امنیت و نقش‌ها', sales: 'مالی فروش', expenses: 'هزینه‌ها' }[auditSource],
              remove: () => { setAuditSource('all'); setAuditPage(1); } }]}
            onReset={() => setAuditSource('all')} search={
            <div className="sn-field">
              <label htmlFor="audit-search-input">جست‌وجو (عامل، هدف یا دلیل)</label>
              <input
                id="audit-search-input"
                type="search"
                placeholder="مثلاً نام نقش یا نام کاربری…"
                value={auditSearch}
                onChange={e => { setAuditSearch(e.target.value); setAuditPage(1); }}
                data-testid="audit-search-input"
              />
            </div>
            }>
            <div className="sn-field">
              <label htmlFor="audit-source-filter">بخش / منبع</label>
              <SelectMenu
                id="audit-source-filter"
                ariaLabel="بخش / منبع ممیزی"
                value={auditSource}
                onChange={(val) => { setAuditSource(val); setAuditPage(1); }}
                options={[
                  { value: 'all', label: 'همه رویدادها' },
                  { value: 'security', label: 'امنیت و نقش‌ها' },
                  { value: 'sales', label: 'مالی فروش' },
                  { value: 'expenses', label: 'هزینه‌ها' },
                ]}
              />
            </div>
            <div className="sn-field">
              <label htmlFor="audit-date-from">از تاریخ (شمسی)</label>
              <PersianDatePicker
                id="audit-date-from"
                ariaLabel="از تاریخ ممیزی"
                value={auditDateFrom}
                onChange={(val) => { setAuditDateFrom(val); setAuditPage(1); }}
                placeholder="انتخاب تاریخ شروع…"
              />
            </div>
            <div className="sn-field">
              <label htmlFor="audit-date-to">تا تاریخ (شمسی)</label>
              <PersianDatePicker
                id="audit-date-to"
                ariaLabel="تا تاریخ ممیزی"
                value={auditDateTo}
                onChange={(val) => { setAuditDateTo(val); setAuditPage(1); }}
                placeholder="انتخاب تاریخ پایان…"
              />
            </div>
          </FilterBar>

          {auditLoading ? <p role="status">در حال دریافت سوابق…</p> : auditError ?
            <div role="alert">{auditError} <button type="button" onClick={() => loadAudit(auditSource, auditPage)}>تلاش مجدد</button></div> :
            filteredAuditLogs.length === 0 ? (
            <div className="sn-state">
              <p>سابقه ممیزی مطابق فیلتر انتخابی یافت نشد.</p>
            </div>
          ) : (
            <>
              {/* Desktop Audit Table with Expandable Before/After Row */}
              <div className="sn-table-wrap sn-table-desktop">
                <table className="sn-table">
                  <thead>
                    <tr>
                      <th>تاریخ</th>
                      <th>بخش</th>
                      <th>عملیات</th>
                      <th>هدف</th>
                      <th>عامل</th>
                      <th>دلیل</th>
                      <th>جزئیات</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAuditLogs.map((entry) => {
                      const isExpanded = expandedAuditId === entry.id;
                      return (
                        <Fragment key={entry.id}>
                          <tr>
                            <td><bdi>{entry.created_at_jalali}</bdi></td>
                            <td><span className="sn-badge">{entry.source_label}</span></td>
                            <td><strong>{entry.action_label}</strong></td>
                            <td><bdi>{entry.target_label}</bdi></td>
                            <td><bdi>{entry.actor}</bdi></td>
                            <td>{entry.reason || '—'}</td>
                            <td>
                              <div className="acc-actions">
                                <button
                                  type="button"
                                  className="sn-btn sn-btn-sm"
                                  aria-expanded={isExpanded}
                                  onClick={() => setExpandedAuditId(isExpanded ? null : entry.id)}
                                  data-testid={`audit-detail-toggle-${entry.id}`}
                                >
                                  {isExpanded ? 'بستن' : 'مقایسه'}
                                </button>
                                <button
                                  type="button"
                                  className="sn-btn sn-btn-sm"
                                  onClick={() => setSelectedAudit(entry)}
                                  data-testid={`audit-drawer-open-${entry.id}`}
                                >
                                  جزئیات کامل
                                </button>
                              </div>
                            </td>
                          </tr>
                          {isExpanded && (
                            <tr>
                              <td colSpan={7}>
                                <div className="acc-diff-box" data-testid={`audit-diff-${entry.id}`}>
                                  <div className="acc-diff-col">
                                    <h4>قبل از تغییر</h4>
                                    <dl className="acc-diff-kv">
                                      {formatSnapshotPairs(entry.before_snapshot, permissions).map((pair) => (
                                        <div key={pair.k}><dt>{pair.k}</dt><dd><bdi>{pair.v}</bdi></dd></div>
                                      ))}
                                    </dl>
                                  </div>
                                  <div className="acc-diff-col">
                                    <h4>پس از تغییر</h4>
                                    <dl className="acc-diff-kv">
                                      {formatSnapshotPairs(entry.after_snapshot, permissions).map((pair) => (
                                        <div key={pair.k}><dt>{pair.k}</dt><dd><bdi>{pair.v}</bdi></dd></div>
                                      ))}
                                      {entry.amount_delta_toman !== null && entry.amount_delta_toman !== undefined && (
                                        <div>
                                          <dt>تغییر مبلغ:</dt>
                                          <dd><bdi>{formatTomanEN(entry.amount_delta_toman)}</bdi> تومان</dd>
                                        </div>
                                      )}
                                    </dl>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Audit Record Cards (< 768px) */}
              <div className="sn-mobile-list" aria-label="سوابق ممیزی در نمای موبایل">
                {filteredAuditLogs.map((entry) => {
                  const isExpanded = expandedAuditId === entry.id;
                  return (
                    <div key={entry.id} className="sn-mobile-item">
                      <div className="sn-mobile-item-head">
                        <strong>{entry.action_label}</strong>
                        <span className="sn-badge">{entry.source_label}</span>
                      </div>
                      <div className="sn-mobile-item-row">
                        <span>هدف</span>
                        <strong><bdi>{entry.target_label}</bdi></strong>
                      </div>
                      <div className="sn-mobile-item-row">
                        <span>عامل / تاریخ</span>
                        <span><bdi>{entry.actor}</bdi> · <bdi>{entry.created_at_jalali}</bdi></span>
                      </div>
                      {entry.reason && (
                        <div className="sn-mobile-item-row">
                          <span>دلیل</span>
                          <span>{entry.reason}</span>
                        </div>
                      )}
                      <button
                        type="button"
                        className="sn-btn sn-btn-sm"
                        onClick={() => setSelectedAudit(entry)}
                      >
                        مشاهده جزئیات کامل
                      </button>
                      {isExpanded && (
                        <div className="acc-diff-box">
                          <div className="acc-diff-col">
                            <h4>قبل از تغییر</h4>
                            <dl className="acc-diff-kv">
                              {formatSnapshotPairs(entry.before_snapshot).map((pair) => (
                                <div key={pair.k}><dt>{pair.k}:</dt><dd>{pair.v}</dd></div>
                              ))}
                            </dl>
                          </div>
                          <div className="acc-diff-col">
                            <h4>پس از تغییر</h4>
                            <dl className="acc-diff-kv">
                              {formatSnapshotPairs(entry.after_snapshot).map((pair) => (
                                <div key={pair.k}><dt>{pair.k}:</dt><dd>{pair.v}</dd></div>
                              ))}
                            </dl>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {auditTotalPages > 1 && (
            <div className="sn-pagination">
              <span className="sn-kpi-label">صفحه {auditPage} از {auditTotalPages}</span>
              <div className="acc-actions">
                <button type="button" className="sn-btn sn-btn-sm" disabled={auditPage <= 1} onClick={() => setAuditPage((p) => p - 1)}>
                  صفحه قبل
                </button>
                <button type="button" className="sn-btn sn-btn-sm" disabled={auditPage >= auditTotalPages} onClick={() => setAuditPage((p) => p + 1)}>
                  صفحه بعد
                </button>
              </div>
            </div>
          )}
        </article>
      )}

      {/* Modal: Assign Multiple Roles to User */}
      {editingUser && (
        <Modal title={`تغییر نقش‌های کاربر: ${editingUser.username}`} onClose={() => setEditingUser(null)}>
          <form onSubmit={handleSaveUserRoles} className="sn-modal-form" data-testid="user-roles-modal">
            <div className="sn-modal-body">
              <div className="sn-notice">
                تغییر نقش‌ها بلافاصله در سطح سرور اعمال و همراه با دلیل در گزارش ممیزی ثبت می‌شود.
              </div>
              <div className="acc-check-list">
                {roles.map((r) => {
                  const checked = selectedRoleIds.includes(r.id);
                  return (
                    <label key={r.id} className="acc-check-item">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedRoleIds((prev) =>
                            prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                          )
                        }
                      />
                      <span className="acc-perm-info">
                        <strong>{r.name}</strong>
                        <small>{r.permissions.length} مجوز فعال</small>
                      </span>
                    </label>
                  );
                })}
              </div>
              <div className="sn-field">
                <label htmlFor="user-roles-reason">دلیل تغییر دسترسی (الزامی)</label>
                <input
                  id="user-roles-reason"
                  type="text"
                  value={userReason}
                  onChange={(e) => setUserReason(e.target.value)}
                  placeholder="مثلاً: واگذاری مسئولیت ثبت هزینه‌ها"
                  required
                />
              </div>
              {modalError && <p className="field-error" role="alert">{modalError}</p>}
            </div>
            <div className="sn-modal-footer">
              <button type="submit" className="sn-btn sn-btn-primary" disabled={submitting} data-testid="confirm-user-roles-btn">
                {submitting ? 'در حال ذخیره…' : 'تأیید و ثبت تغییر'}
              </button>
              <button type="button" className="sn-btn" onClick={() => setEditingUser(null)}>انصراف</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Create / Edit Role with Categorized Permissions & Sensitive Confirmation */}
      {editingRole && (
        <Modal
          title={editingRole.mode === 'create' ? 'ایجاد نقش جدید' : `ویرایش نقش: ${editingRole.role.name}`}
          onClose={() => setEditingRole(null)}
        >
          <form onSubmit={handleSaveRole} className="sn-modal-form" data-testid="role-editor-modal">
            <div className="sn-modal-body">
              <div className="sn-field">
                <label htmlFor="role-name-input">نام نقش</label>
                <input
                  id="role-name-input"
                  type="text"
                  value={roleName}
                  onChange={(e) => setRoleName(e.target.value)}
                  disabled={editingRole.mode === 'edit' && editingRole.role.is_protected}
                  placeholder="مثلاً: event_expense_manager"
                  required
                />
              </div>
              <div className="acc-check-list">
                {permissions.map((perm) => {
                  const checked = rolePerms.includes(perm.key);
                  const accessType = permissionAccessType(perm.key);
                  return (
                    <label key={perm.key} className="acc-check-item">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setRolePerms((prev) =>
                            prev.includes(perm.key) ? prev.filter((k) => k !== perm.key) : [...prev, perm.key]
                          )
                        }
                      />
                      <span className="acc-perm-info">
                        <span className="acc-badge-row">
                          <strong>{perm.label}</strong>
                          <span className={`sn-badge ${accessType.tone}`}>{accessType.label}</span>
                          {perm.risk === 'critical' && <span className="sn-badge danger">حساس</span>}
                        </span>
                        <small>{perm.description}</small>
                      </span>
                    </label>
                  );
                })}
              </div>
              {rolePerms.some((k) => {
                const meta = permissions.find((p) => p.key === k);
                return meta && (meta.risk === 'sensitive' || meta.risk === 'critical');
              }) && (
                <div className="sn-sensitive-confirm" role="note" data-testid="sensitive-perm-warning">
                  <strong>هشدار تغییر مجوز حساس:</strong> این نقش دارای مجوزهای مدیریتی یا امنیتی حساس است. با ثبت این تغییر، عملیات همراه با دلیل شما در گزارش ممیزی تغییرناپذیر ثبت می‌شود.
                </div>
              )}
              <div className="sn-field">
                <label htmlFor="role-reason-input">دلیل تغییر امنیتی (الزامی)</label>
                <input
                  id="role-reason-input"
                  type="text"
                  value={roleReason}
                  onChange={(e) => setRoleReason(e.target.value)}
                  placeholder="مثلاً: تفکیک مجوز هزینه‌های رویداد از فروش"
                  required
                />
              </div>
              {modalError && <p className="field-error" role="alert">{modalError}</p>}
            </div>
            <div className="sn-modal-footer">
              <button type="submit" className="sn-btn sn-btn-primary" disabled={submitting} data-testid="confirm-role-save-btn">
                {submitting ? 'در حال ذخیره…' : 'ذخیره نقش و ثبت ممیزی'}
              </button>
              <button type="button" className="sn-btn" onClick={() => setEditingRole(null)}>انصراف</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Delete Role Confirmation */}
      {deletingRole && (
        <Modal title={`تأیید حذف نقش: ${deletingRole.name}`} small onClose={() => setDeletingRole(null)}>
          <form onSubmit={handleDeleteRole} className="sn-modal-form" data-testid="delete-role-modal">
            <div className="sn-modal-body">
              <div className="sn-sensitive-confirm">
                آیا از حذف نقش «{deletingRole.name}» اطمینان دارید؟ این عملیات برگشت‌ناپذیر است و در تاریخچه ممیزی ثبت خواهد شد.
              </div>
              <div className="sn-field">
                <label htmlFor="delete-role-reason">دلیل حذف نقش (الزامی)</label>
                <input
                  id="delete-role-reason"
                  type="text"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  required
                />
              </div>
              {modalError && <p className="field-error" role="alert">{modalError}</p>}
            </div>
            <div className="sn-modal-footer">
              <button type="submit" className="sn-btn sn-btn-danger" disabled={submitting}>تأیید حذف نقش</button>
              <button type="button" className="sn-btn" onClick={() => setDeletingRole(null)}>انصراف</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Audit Log Detail Drawer/Dialog */}
      {selectedAudit && (
        <Modal title={`جزئیات ممیزی: ${selectedAudit.action_label}`} onClose={() => setSelectedAudit(null)}>
          <div className="sn-modal-form" data-testid="audit-detail-modal">
            <div className="sn-modal-body">
              <dl className="sn-detail-dl">
                <div>
                  <dt>بخش / منبع</dt>
                  <dd>{selectedAudit.source_label}</dd>
                </div>
                <div>
                  <dt>تاریخ ثبت</dt>
                  <dd><bdi>{selectedAudit.created_at_jalali}</bdi></dd>
                </div>
                <div>
                  <dt>هدف</dt>
                  <dd><bdi>{selectedAudit.target_label}</bdi></dd>
                </div>
                <div>
                  <dt>عامل</dt>
                  <dd><bdi>{selectedAudit.actor}</bdi></dd>
                </div>
              </dl>
              {selectedAudit.reason && (
                <div className="sn-notice">
                  <strong>دلیل ثبت‌شده:</strong> {selectedAudit.reason}
                </div>
              )}
              <div className="acc-diff-box">
                <div className="acc-diff-col">
                  <h4>قبل از تغییر</h4>
                  <dl className="acc-diff-kv">
                    {formatSnapshotPairs(selectedAudit.before_snapshot, permissions).map((pair) => (
                      <div key={pair.k}><dt>{pair.k}</dt><dd><bdi>{pair.v}</bdi></dd></div>
                    ))}
                  </dl>
                </div>
                <div className="acc-diff-col">
                  <h4>پس از تغییر</h4>
                  <dl className="acc-diff-kv">
                    {formatSnapshotPairs(selectedAudit.after_snapshot, permissions).map((pair) => (
                      <div key={pair.k}><dt>{pair.k}</dt><dd><bdi>{pair.v}</bdi></dd></div>
                    ))}
                    {selectedAudit.amount_delta_toman !== null && selectedAudit.amount_delta_toman !== undefined && (
                      <div>
                        <dt>تغییر مبلغ:</dt>
                        <dd><bdi>{formatTomanEN(selectedAudit.amount_delta_toman)}</bdi> تومان</dd>
                      </div>
                    )}
                  </dl>
                </div>
              </div>
            </div>
            <div className="sn-modal-footer">
              <button type="button" className="sn-btn sn-btn-primary" onClick={() => setSelectedAudit(null)}>
                بستن
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  );
}

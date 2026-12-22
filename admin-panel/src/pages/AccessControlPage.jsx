import { useCallback, useEffect, useState } from 'react';
import Icon from '../components/Icon.jsx';
import Modal from '../components/Modal.jsx';
import { formatTomanEN } from '../services/content.js';

const DEMO_PERMISSIONS = [
  {
    id: 1,
    key: 'sales.manage_sales_financials',
    category: 'sales',
    category_label: 'فروش و مشتریان',
    label: 'مدیریت مالی فروش، تخفیف‌ها و مشتریان',
    description: 'اجازه اصلاح فاکتور، استرداد کامل/جزئی، تغییر شماره تماس مشتری، تنظیمات وفاداری و کمپین‌های تخفیف.',
    risk: 'sensitive',
  },
  {
    id: 2,
    key: 'expenses.manage_expenses',
    category: 'expenses',
    category_label: 'هزینه‌های کافه و رویداد',
    label: 'مدیریت هزینه‌ها و دسته‌بندی هزینه‌ها',
    description: 'اجازه ثبت، ویرایش با دلیل و ابطال هزینه‌های کافه و رویداد بدون دسترسی به مدیریت مالی فروش.',
    risk: 'sensitive',
  },
  {
    id: 3,
    key: 'accounts.manage_rbac',
    category: 'access',
    category_label: 'امنیت، نقش‌ها و ممیزی',
    label: 'مدیریت نقش‌ها، مجوزها و گزارش ممیزی',
    description: 'مجوز بسیار حساس: ایجاد و ویرایش نقش‌ها، تخصیص نقش به کارکنان و مشاهده تاریخچه ممیزی.',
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
    actor: 'owner_admin',
    created_at_jalali: '۱۴۰۵-۱۰-۰۱',
  },
];

export default function AccessControlPage({ apiClient, liveMode, currentUser, onNotify }) {
  const [activeTab, setActiveTab] = useState('users');
  const [permissions, setPermissions] = useState(liveMode ? [] : DEMO_PERMISSIONS);
  const [roles, setRoles] = useState(liveMode ? [] : DEMO_ROLES);
  const [users, setUsers] = useState(liveMode ? [] : DEMO_USERS);
  const [auditLogs, setAuditLogs] = useState(liveMode ? [] : DEMO_AUDIT);
  const [auditSource, setAuditSource] = useState('all');
  const [auditPage, setAuditPage] = useState(1);
  const [auditTotalPages, setAuditTotalPages] = useState(1);

  const [loading, setLoading] = useState(Boolean(liveMode));
  const [error, setError] = useState('');
  const [forbidden, setForbidden] = useState(false);

  // Modal states
  const [editingUser, setEditingUser] = useState(null);
  const [selectedRoleIds, setSelectedRoleIds] = useState([]);
  const [userReason, setUserReason] = useState('');

  const [editingRole, setEditingRole] = useState(null); // null | { mode: 'create' | 'edit', role? }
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
        setError(err?.message || 'خطا در دریافت اطلاعات دسترسی و نقش‌ها.');
      }
    } finally {
      setLoading(false);
    }
  }, [apiClient, liveMode]);

  const loadAudit = useCallback(async (source, pageNum) => {
    if (!liveMode || !apiClient) return;
    try {
      const res = await apiClient.listRbacAuditLogs({ source, page: pageNum, page_size: 20 });
      setAuditLogs(res?.entries || []);
      setAuditTotalPages(res?.total_pages || 1);
    } catch (err) {
      if (err?.status === 403) {
        setForbidden(true);
      } else {
        setError(err?.message || 'خطا در دریافت گزارش ممیزی.');
      }
    }
  }, [apiClient, liveMode]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (liveMode && !forbidden) {
      loadAudit(auditSource, auditPage);
    }
  }, [auditSource, auditPage, forbidden, liveMode, loadAudit]);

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
      await loadAudit(auditSource, 1);
    } catch (err) {
      setModalError(err?.message || 'خطا در ذخیره نقش‌های کاربر.');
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
      setModalError('ذکر دلیل ایجاد یا ویرایش نقش (حداقل ۳ کاراکتر) الزامی است.');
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
      await loadAudit(auditSource, 1);
    } catch (err) {
      setModalError(err?.message || 'خطا در ذخیره نقش.');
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
      await loadAudit(auditSource, 1);
    } catch (err) {
      setModalError(err?.message || 'خطا در حذف نقش.');
    } finally {
      setSubmitting(false);
    }
  };

  if (forbidden || (liveMode && !canManageRbac)) {
    return (
      <section className="access-page" aria-labelledby="access-heading">
        <div className="access-state-box forbidden" role="alert" data-testid="access-forbidden">
          <Icon name="lock" size={32} />
          <h1 id="access-heading">دسترسی محدود به مدیر امنیت و سوپرکاربر</h1>
          <p>
            مدیریت نقش‌ها، ماتریس مجوزها و مشاهده گزارش ممیزی امنیتی فقط برای سوپرکاربران یا کارکنان دارای مجوز صریح مدیریت دسترسی (<code>accounts.manage_rbac</code>) مجاز است.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section className="access-page" aria-labelledby="access-heading" data-testid="access-page">
      <header className="access-header">
        <div>
          <h1 id="access-heading">مدیریت نقش‌ها، مجوزها و گزارش ممیزی</h1>
          <p>کنترل دسترسی چندنقشی، جلوگیری از افزایش غیرمجاز دسترسی و تاریخچه تغییرناپذیر ممیزی</p>
        </div>
        <button type="button" className="primary-button" onClick={openCreateRole} data-testid="rbac-create-role-btn">
          <Icon name="plus" size={18} />
          <span>ایجاد نقش جدید</span>
        </button>
      </header>

      <nav className="access-tabs" aria-label="بخش‌های مدیریت دسترسی">
        <button
          type="button"
          className={`access-tab-btn ${activeTab === 'users' ? 'active' : ''}`}
          onClick={() => setActiveTab('users')}
          data-testid="tab-users"
        >
          کاربران و تخصیص نقش ({users.length})
        </button>
        <button
          type="button"
          className={`access-tab-btn ${activeTab === 'roles' ? 'active' : ''}`}
          onClick={() => setActiveTab('roles')}
          data-testid="tab-roles"
        >
          نقش‌ها و ماتریس مجوزها ({roles.length})
        </button>
        <button
          type="button"
          className={`access-tab-btn ${activeTab === 'audit' ? 'active' : ''}`}
          onClick={() => setActiveTab('audit')}
          data-testid="tab-audit"
        >
          گزارش ممیزی تغییرناپذیر
        </button>
      </nav>

      {loading && (
        <div className="access-state-box" role="status">
          <p>در حال بارگذاری اطلاعات دسترسی و ممیزی…</p>
        </div>
      )}

      {!loading && error && (
        <div className="access-state-box error" role="alert">
          <p>{error}</p>
          <button type="button" className="secondary-button" onClick={loadAll}>تلاش مجدد</button>
        </div>
      )}

      {!loading && !error && activeTab === 'users' && (
        <article className="access-card" data-testid="rbac-users-panel">
          <h2>کارکنان و نقش‌های تخصیص‌داده‌شده</h2>
          <div className="access-table-wrap">
            <table className="access-table">
              <thead>
                <tr>
                  <th>نام کاربری</th>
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
                      {(u.first_name || u.last_name) && <div><small>{`${u.first_name} ${u.last_name}`.trim()}</small></div>}
                    </td>
                    <td>
                      <div className="access-badge-row">
                        {u.is_superuser && <span className="access-badge super">سوپرکاربر</span>}
                        {u.is_manager && <span className="access-badge sensitive">مدیر فروش</span>}
                        {u.is_expense_manager && <span className="access-badge sensitive">مدیر هزینه</span>}
                        {u.can_manage_rbac && <span className="access-badge critical">مدیر دسترسی</span>}
                        {!u.is_superuser && !u.is_manager && !u.is_expense_manager && !u.can_manage_rbac && (
                          <span className="access-badge">کارمند عادی</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="access-badge-row">
                        {(u.roles || []).length === 0 ? (
                          <span className="access-badge">بدون نقش گروهی</span>
                        ) : (
                          u.roles.map((r) => <span key={r.id} className="access-badge">{r.name}</span>)
                        )}
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="secondary-button"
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
        </article>
      )}

      {!loading && !error && activeTab === 'roles' && (
        <article className="access-card" data-testid="rbac-roles-panel">
          <div className="access-card-header">
            <h2>نقش‌ها و ماتریس مجوزها</h2>
            <button type="button" className="primary-button" onClick={openCreateRole}>ایجاد نقش جدید</button>
          </div>
          <div className="access-table-wrap">
            <table className="access-table">
              <thead>
                <tr>
                  <th>نام نقش</th>
                  <th>مجوزهای فعال</th>
                  <th>تعداد اعضا</th>
                  <th>عملیات</th>
                </tr>
              </thead>
              <tbody>
                {roles.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.name}</strong>
                      {r.is_protected && <div><span className="access-badge super">نقش سیستمی</span></div>}
                    </td>
                    <td>
                      <div className="access-badge-row">
                        {r.permissions.length === 0 ? (
                          <span className="access-badge">بدون مجوز مدیریتی</span>
                        ) : (
                          r.permissions.map((pKey) => {
                            const meta = permissions.find((p) => p.key === pKey);
                            return (
                              <span key={pKey} className={`access-badge ${meta?.risk || ''}`}>
                                {meta?.label || pKey}
                              </span>
                            );
                          })
                        )}
                      </div>
                    </td>
                    <td>{r.member_count}</td>
                    <td>
                      <div className="access-actions-row">
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => openEditRole(r)}
                          data-testid={`edit-role-${r.name}`}
                        >
                          ویرایش مجوزها
                        </button>
                        {!r.is_protected && (
                          <button
                            type="button"
                            className="danger-button"
                            onClick={() => { setDeletingRole(r); setDeleteReason(''); setModalError(''); }}
                            data-testid={`delete-role-${r.name}`}
                          >
                            حذف
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </article>
      )}

      {!loading && !error && activeTab === 'audit' && (
        <article className="access-card" data-testid="rbac-audit-panel">
          <div className="access-card-header">
            <h2>گزارش ممیزی امنیتی و مالی</h2>
            <div className="access-actions-row">
              <label htmlFor="audit-source-filter">منبع:</label>
              <select
                id="audit-source-filter"
                value={auditSource}
                onChange={(e) => { setAuditSource(e.target.value); setAuditPage(1); }}
              >
                <option value="all">همه رویدادها</option>
                <option value="security">امنیت و نقش‌ها</option>
                <option value="sales">مالی فروش</option>
                <option value="expenses">هزینه‌ها</option>
              </select>
            </div>
          </div>

          <div className="access-notice" role="note">
            تمامی سوابق ممیزی در لایه سرور و پایگاه داده محافظت‌شده و تغییرناپذیر (غیرقابل ویرایش و غیرقابل حذف) هستند.
          </div>

          <div className="access-table-wrap">
            <table className="access-table">
              <thead>
                <tr>
                  <th>تاریخ</th>
                  <th>منبع</th>
                  <th>عملیات</th>
                  <th>هدف</th>
                  <th>تغییر مبلغ</th>
                  <th>دلیل</th>
                  <th>عامل</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={7}>سابقه ممیزی در این فیلتر ثبت نشده است.</td>
                  </tr>
                ) : (
                  auditLogs.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.created_at_jalali}</td>
                      <td><span className="access-badge">{entry.source_label}</span></td>
                      <td><strong>{entry.action_label}</strong></td>
                      <td>{entry.target_label}</td>
                      <td>
                        {entry.amount_delta_toman !== null && entry.amount_delta_toman !== undefined
                          ? `${formatTomanEN(entry.amount_delta_toman)} تومان`
                          : '—'}
                      </td>
                      <td>{entry.reason || '—'}</td>
                      <td>{entry.actor}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {auditTotalPages > 1 && (
            <div className="access-actions-row">
              <button type="button" className="secondary-button" disabled={auditPage <= 1} onClick={() => setAuditPage((p) => p - 1)}>
                صفحه قبل
              </button>
              <span>صفحه {auditPage} از {auditTotalPages}</span>
              <button type="button" className="secondary-button" disabled={auditPage >= auditTotalPages} onClick={() => setAuditPage((p) => p + 1)}>
                صفحه بعد
              </button>
            </div>
          )}
        </article>
      )}

      {/* Modal: Assign Roles to User */}
      {editingUser && (
        <Modal title={`تغییر نقش‌های کاربر: ${editingUser.username}`} onClose={() => setEditingUser(null)}>
          <form onSubmit={handleSaveUserRoles} className="access-page">
            <p className="access-notice">
              انتخاب چند نقش به صورت هم‌زمان مجاز است. تغییر نقش‌ها بلافاصله در سطح سرور اعمال و در گزارش ممیزی ثبت می‌شود.
            </p>
            <div className="access-perm-grid">
              {roles.map((r) => {
                const checked = selectedRoleIds.includes(r.id);
                return (
                  <label key={r.id} className="access-perm-item">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedRoleIds((prev) =>
                          prev.includes(r.id) ? prev.filter((id) => id !== r.id) : [...prev, r.id]
                        )
                      }
                    />
                    <span className="access-perm-meta">
                      <strong>{r.name}</strong>
                      <small>{r.permissions.length} مجوز فعال</small>
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="access-form-row">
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
            <div className="access-actions-row">
              <button type="submit" className="primary-button" disabled={submitting} data-testid="confirm-user-roles-btn">
                {submitting ? 'در حال ذخیره…' : 'تأیید و ثبت تغییر'}
              </button>
              <button type="button" className="secondary-button" onClick={() => setEditingUser(null)}>انصراف</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Create / Edit Role */}
      {editingRole && (
        <Modal
          title={editingRole.mode === 'create' ? 'ایجاد نقش جدید' : `ویرایش نقش: ${editingRole.role.name}`}
          onClose={() => setEditingRole(null)}
        >
          <form onSubmit={handleSaveRole} className="access-page">
            <div className="access-form-row">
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
            <div className="access-perm-grid">
              {permissions.map((perm) => {
                const checked = rolePerms.includes(perm.key);
                return (
                  <label key={perm.key} className="access-perm-item">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setRolePerms((prev) =>
                          prev.includes(perm.key) ? prev.filter((k) => k !== perm.key) : [...prev, perm.key]
                        )
                      }
                    />
                    <span className="access-perm-meta">
                      <strong>{perm.label}</strong>
                      <small>{perm.description}</small>
                      <span className={`access-badge ${perm.risk}`}>{perm.category_label}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            <div className="access-form-row">
              <label htmlFor="role-reason-input">دلیل تغییر (الزامی برای ثبت در ممیزی)</label>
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
            <div className="access-actions-row">
              <button type="submit" className="primary-button" disabled={submitting} data-testid="confirm-role-save-btn">
                {submitting ? 'در حال ذخیره…' : 'ذخیره نقش و ثبت ممیزی'}
              </button>
              <button type="button" className="secondary-button" onClick={() => setEditingRole(null)}>انصراف</button>
            </div>
          </form>
        </Modal>
      )}

      {/* Modal: Delete Role Confirmation */}
      {deletingRole && (
        <Modal title={`تأیید حذف نقش: ${deletingRole.name}`} small onClose={() => setDeletingRole(null)}>
          <form onSubmit={handleDeleteRole} className="access-page">
            <p>آیا از حذف نقش «{deletingRole.name}» اطمینان دارید؟ این عملیات در گزارش ممیزی ثبت خواهد شد.</p>
            <div className="access-form-row">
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
            <div className="access-actions-row">
              <button type="submit" className="danger-button" disabled={submitting}>تأیید حذف نقش</button>
              <button type="button" className="secondary-button" onClick={() => setDeletingRole(null)}>انصراف</button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}

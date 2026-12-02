import { useLanguage } from "../i18n/index.js";
import Modal from './Modal.jsx';
import Icon from './Icon.jsx';
import { fa } from '../services/content.js';
export default function CategoryManager({
  categoryType,
  categories,
  records,
  error,
  edit,
  remove,
  move,
  onClose
}) {
  const {
    t
  } = useLanguage();
  const events = categoryType === 'eventCategories';
  return <Modal title={events ? t("دسته‌بندی‌های رویداد") : t("دسته‌بندی‌های منو")} onClose={onClose}>
    <div className="category-manager">
      {error && <p className="field-error" role="status">{t(error)}</p>}
      <p className="form-note">{events ? t("دستهٔ دارای رویداد را پس از انتقال رویدادها می‌توانید حذف کنید.") : t("دستهٔ دارای آیتم را پس از انتقال آیتم‌ها می‌توانید حذف کنید.")}</p>
      <button className="primary-button" onClick={() => edit(categoryType)}><Icon name="plus" size={17} /> {t("افزودن دسته‌بندی")}</button>
      {categories.map((category, index) => <div className="category-row" key={category.id}>
        <span>{category.name}<small>{fa(records.filter(record => record.category === category.id).length)} {events ? t("رویداد") : t("آیتم")}</small></span>
        <div className="row-actions">
          <button className="icon-button" disabled={index === 0} aria-label={t("بالا بردن {0}", [category.name])} onClick={() => move(categoryType, category.id, -1)}><Icon name="up" size={17} /></button>
          <button className="icon-button" disabled={index === categories.length - 1} aria-label={t("پایین بردن {0}", [category.name])} onClick={() => move(categoryType, category.id, 1)}><Icon name="down" size={17} /></button>
          <button className="icon-button" aria-label={t("ویرایش {0}", [category.name])} onClick={() => edit(categoryType, category)}><Icon name="edit" size={17} /></button>
          <button className="icon-button danger-text" aria-label={t("حذف {0}", [category.name])} onClick={() => remove(categoryType, category)}><Icon name="trash" size={17} /></button>
        </div>
      </div>)}
    </div>
  </Modal>;
}

import Modal from './Modal.jsx';
import Icon from './Icon.jsx';
import { fa } from '../services/content.js';

export default function CategoryManager({ categoryType, categories, records, error, edit, remove, move, onClose }) {
  const events = categoryType === 'eventCategories';
  return <Modal title={events ? 'دسته‌بندی‌های رویداد' : 'دسته‌بندی‌های منو'} onClose={onClose}>
    <div className="category-manager">
      {error && <p className="field-error" role="status">{error}</p>}
      <p className="form-note">{events ? 'دستهٔ دارای رویداد را پس از انتقال رویدادها می‌توانید حذف کنید.' : 'دستهٔ دارای آیتم را پس از انتقال آیتم‌ها می‌توانید حذف کنید.'}</p>
      <button className="primary-button" onClick={() => edit(categoryType)}><Icon name="plus" size={17} /> افزودن دسته‌بندی</button>
      {categories.map((category, index) => <div className="category-row" key={category.id}>
        <span>{category.name}<small>{fa(records.filter(record => record.category === category.id).length)} {events ? 'رویداد' : 'آیتم'}</small></span>
        <div className="row-actions">
          <button className="icon-button" disabled={index === 0} aria-label={`بالا بردن ${category.name}`} onClick={() => move(categoryType, category.id, -1)}><Icon name="up" size={17} /></button>
          <button className="icon-button" disabled={index === categories.length - 1} aria-label={`پایین بردن ${category.name}`} onClick={() => move(categoryType, category.id, 1)}><Icon name="down" size={17} /></button>
          <button className="icon-button" aria-label={`ویرایش ${category.name}`} onClick={() => edit(categoryType, category)}><Icon name="edit" size={17} /></button>
          <button className="icon-button danger-text" aria-label={`حذف ${category.name}`} onClick={() => remove(categoryType, category)}><Icon name="trash" size={17} /></button>
        </div>
      </div>)}
    </div>
  </Modal>;
}

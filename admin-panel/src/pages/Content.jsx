import { useLanguage } from "../i18n/index.js";
import Icon from '../components/Icon.jsx';
export default function Content({
  items,
  edit
}) {
  const {
    t
  } = useLanguage();
  return <><div className="management-title"><div><h2>{t("روایت خانه، به زبان شما")}</h2><p>{t("متن‌های موجود در سایت را در این پیش‌نمایش ویرایش کنید.")}</p></div></div><div className="content-grid">{items.map(item => <article className="surface editorial-card" key={item.id}><Icon name={item.id.includes('gallery') ? 'gem' : 'leaf'} size={27} /><h3>{item.title}</h3><p>{item.text}</p><button className="text-button" onClick={() => edit('content', item)}>{t("ویرایش متن")} <Icon name="edit" size={17} /></button></article>)}</div></>;
}

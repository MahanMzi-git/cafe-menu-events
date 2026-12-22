import type { MenuItem } from '../types/domain';
import { assetUrl } from '../lib/assets';

export function MenuCard({ item, anchor = false, showDescription = true }: { item: MenuItem; anchor?: boolean; showDescription?: boolean }) {
  return <article className="menu-row printed-menu-card" id={anchor ? item.id : undefined} data-menu-item={anchor || undefined}>
    <img src={assetUrl(item.image)} alt="" loading="lazy" decoding="async" width="160" height="200" />
    <div><h3>{item.name}</h3>{showDescription && item.description && <p>{item.description}</p>}</div>
    <strong><bdi dir="ltr">{item.price}</bdi><small> تومان</small></strong>
  </article>;
}

export type MenuCategoryId = 'coffee' | 'hot' | 'cold' | 'shakes' | 'syrups' | 'tea' | 'herbal' | 'desserts' | 'kids';
export interface MenuCategoryRecord { id: string; name: string; position: number; }
export interface MenuItem { id: string; name: string; category: MenuCategoryId; price: string; priceToman?: number; image: string; description?: string; }
export type FeaturedTabGroup = 'coffee' | 'cold' | 'tea';
export type EventCategoryId = 'all' | 'kids' | 'arts' | 'music';
export interface EventCategoryRecord { id: string; name: string; position: number; }
export interface CafeEvent { id: string; category: Exclude<EventCategoryId, 'all'>; title: string; description: string; dateLabel: string; time: string; image: string; alt: string; }
export interface JewelryCategory { id: 'necklaces' | 'rings' | 'bracelets' | 'earrings'; name: string; title: string; image: string; width: number; height: number; position: string; alt: string; description?: string; }
export type Audience = 'women' | 'men';
export interface SiteSettings { name: string; phone: string; phoneHref: string; address: string; hours: string; instagram: string; instagramUrl: string; }
export interface EditorialBlock { title: string; text: string; }
export type EditorialBlocks = Record<string, EditorialBlock>;

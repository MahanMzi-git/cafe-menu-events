export type MenuCategoryId = 'coffee' | 'hot' | 'cold' | 'shakes' | 'syrups' | 'tea' | 'herbal' | 'desserts' | 'kids';
export interface MenuItem { id: string; name: string; category: MenuCategoryId; price: string; image: string; description?: string; }
export type EventCategoryId = 'all' | 'kids' | 'arts' | 'music';
export interface CafeEvent { id: string; category: Exclude<EventCategoryId, 'all'>; title: string; description: string; dateLabel: string; time: string; image: string; alt: string; }
export interface JewelryCategory { id: 'necklaces' | 'rings' | 'bracelets' | 'earrings'; name: string; title: string; image: string; width: number; height: number; position: string; alt: string; }
export type Audience = 'women' | 'men';

import type { MenuItem } from "../types/domain";

export const menuCategoryIds = ["coffee", "hot", "cold", "shakes", "syrups", "tea", "herbal", "desserts", "kids"] as const;

export const menuCategories = {
  "coffee": "نوشیدنی‌های گرم بر پایه اسپرسو",
  "hot": "نوشیدنی‌های گرم",
  "cold": "نوشیدنی‌های سرد",
  "shakes": "شیک‌ها",
  "syrups": "شربت‌ها",
  "tea": "چای",
  "herbal": "دمنوش",
  "desserts": "بستنی و کیک",
  "kids": "کودکانه"
} as const;

export const menuItems: MenuItem[] = [
  {
    "id": "coffee-0",
    "name": "اسپرسو",
    "category": "coffee",
    "price": "۱۹۰",
    "image": "/assets/images/menu/hot-coffee/espresso-opt-320.webp"
  },
  {
    "id": "coffee-1",
    "name": "آمریکانو",
    "description": "اسپرسو، آب داغ",
    "category": "coffee",
    "price": "۱۹۵",
    "image": "/assets/images/menu/hot-coffee/americano-opt-320.webp"
  },
  {
    "id": "coffee-2",
    "name": "لاته",
    "description": "اسپرسو، شیر، فوم شیر",
    "category": "coffee",
    "price": "۲۵۵",
    "image": "/assets/images/menu/hot-coffee/latte-opt-320.webp"
  },
  {
    "id": "coffee-3",
    "name": "کاپوچینو",
    "category": "coffee",
    "price": "۲۴۵",
    "image": "/assets/images/menu/hot-coffee/cappuccino-opt-320.webp"
  },
  {
    "id": "coffee-4",
    "name": "موکا",
    "description": "اسپرسو، شیر، شکلات",
    "category": "coffee",
    "price": "۳۰۵",
    "image": "/assets/images/menu/hot-coffee/mocha-opt-320.webp"
  },
  {
    "id": "coffee-5",
    "name": "سینامون لاته",
    "description": "اسپرسو، شیر، دارچین، عسل",
    "category": "coffee",
    "price": "۳۲۰",
    "image": "/assets/images/menu/hot-coffee/cinnamon-latte-opt-320.webp"
  },
  {
    "id": "coffee-6",
    "name": "کارامل ماکیاتو",
    "category": "coffee",
    "price": "۲۹۵",
    "image": "/assets/images/menu/hot-coffee/caramel-macchiato-opt-320.webp"
  },
  {
    "id": "coffee-7",
    "name": "کورتادو",
    "category": "coffee",
    "price": "۲۲۵",
    "image": "/assets/images/menu/hot-coffee/cortado-opt-320.webp"
  },
  {
    "id": "coffee-8",
    "name": "آفوگاتو",
    "category": "coffee",
    "price": "۳۲۰",
    "image": "/assets/images/menu/hot-coffee/affogato-opt-320.webp"
  },
  {
    "id": "coffee-9",
    "name": "نسکافه",
    "category": "coffee",
    "price": "۲۲۰",
    "image": "/assets/images/menu/hot-coffee/nescafe-opt-320.webp"
  },
  {
    "id": "coffee-10",
    "name": "قهوه ترک",
    "category": "coffee",
    "price": "۲۱۰",
    "image": "/assets/images/menu/hot-coffee/turkish-coffee-opt-320.webp"
  },
  {
    "id": "coffee-11",
    "name": "سیروپ",
    "category": "coffee",
    "price": "۴۰",
    "image": "/assets/images/menu/hot-coffee/syrup-coffee-opt-320.webp"
  },
  {
    "id": "hot-0",
    "name": "هات چاکلت",
    "description": "شیر، شکلات",
    "category": "hot",
    "price": "۲۲۰",
    "image": "/assets/images/menu/hot-drinks/hot-chocolate-opt-320.webp"
  },
  {
    "id": "hot-1",
    "name": "چای کرک",
    "category": "hot",
    "price": "۲۶۰",
    "image": "/assets/images/menu/hot-drinks/karak-tea-opt-320.webp"
  },
  {
    "id": "hot-2",
    "name": "چای ماسالا",
    "description": "چای، شیر، ادویه‌های ماسالا",
    "category": "hot",
    "price": "۲۱۰",
    "image": "/assets/images/menu/hot-drinks/masala-chai-opt-320.webp"
  },
  {
    "id": "hot-3",
    "name": "شیر عسل دارچین",
    "category": "hot",
    "price": "۲۱۰",
    "image": "/assets/images/menu/hot-drinks/cinnamon-honey-milk-opt-320.webp"
  },
  {
    "id": "hot-4",
    "name": "ماسالا زعفرانی",
    "category": "hot",
    "price": "۲۴۵",
    "image": "/assets/images/menu/hot-drinks/saffron-masala-opt-320.webp"
  },
  {
    "id": "hot-5",
    "name": "نات چاکلت",
    "category": "hot",
    "price": "۲۹۰",
    "image": "/assets/images/menu/hot-drinks/nut-chocolate-opt-320.webp"
  },
  {
    "id": "hot-6",
    "name": "هات لوتوس",
    "category": "hot",
    "price": "۲۴۵",
    "image": "/assets/images/menu/hot-drinks/hot-lotus-opt-320.webp"
  },
  {
    "id": "hot-7",
    "name": "چای لته سیب دارچین",
    "category": "hot",
    "price": "۲۷۰",
    "image": "/assets/cafe/images/menu-tea.jpg"
  },
  {
    "id": "cold-0",
    "name": "آیس اسپرسو",
    "category": "cold",
    "price": "۱۹۰",
    "image": "/assets/images/menu/cold-drinks/iced-espresso-opt-320.webp"
  },
  {
    "id": "cold-1",
    "name": "آیس آمریکانو",
    "category": "cold",
    "price": "۱۹۵",
    "image": "/assets/images/menu/cold-drinks/iced-americano-opt-320.webp"
  },
  {
    "id": "cold-2",
    "name": "آیس لته",
    "category": "cold",
    "price": "۲۵۵",
    "image": "/assets/images/menu/cold-drinks/iced-latte-opt-320.webp"
  },
  {
    "id": "cold-3",
    "name": "آیس موکا",
    "description": "اسپرسو، شیر، شکلات، یخ",
    "category": "cold",
    "price": "۳۰۵",
    "image": "/assets/images/menu/cold-drinks/iced-mocha-opt-320.webp"
  },
  {
    "id": "cold-4",
    "name": "شیر نارگیل",
    "category": "cold",
    "price": "۲۱۰",
    "image": "/assets/images/menu/cold-drinks/coconut-milk-opt-320.webp"
  },
  {
    "id": "cold-5",
    "name": "آیس چاکلت",
    "category": "cold",
    "price": "۲۲۰",
    "image": "/assets/images/menu/cold-drinks/iced-chocolate-opt-320.webp"
  },
  {
    "id": "cold-6",
    "name": "آیس کارامل ماکیاتو",
    "category": "cold",
    "price": "۲۹۵",
    "image": "/assets/cafe/images/menu-iced.jpg"
  },
  {
    "id": "cold-7",
    "name": "آیس لته توت‌فرنگی",
    "category": "cold",
    "price": "۲۹۰",
    "image": "/assets/cafe/images/menu-iced.jpg"
  },
  {
    "id": "cold-8",
    "name": "آیس لته نارگیل",
    "description": "اسپرسو، شیر، نارگیل، یخ",
    "category": "cold",
    "price": "۲۹۰",
    "image": "/assets/cafe/images/menu-iced.jpg"
  },
  {
    "id": "shakes-0",
    "name": "شیک موز شکلات",
    "description": "موز، شکلات، شیر، بستنی",
    "category": "shakes",
    "price": "۳۵۰",
    "image": "/assets/images/menu/milkshakes/chocolate-banana-milkshake-opt-320.webp"
  },
  {
    "id": "shakes-1",
    "name": "شیک توت فرنگی",
    "category": "shakes",
    "price": "۳۳۰",
    "image": "/assets/images/menu/milkshakes/strawberry-milkshake-opt-320.webp"
  },
  {
    "id": "shakes-2",
    "name": "شیک لوتوس",
    "description": "بیسکویت لوتوس، شیر، بستنی",
    "category": "shakes",
    "price": "۳۵۰",
    "image": "/assets/images/menu/milkshakes/lotus-milkshake-opt-320.webp"
  },
  {
    "id": "shakes-3",
    "name": "شیک شکلات",
    "category": "shakes",
    "price": "۳۲۰",
    "image": "/assets/images/menu/milkshakes/chocolate-milkshake-opt-320.webp"
  },
  {
    "id": "shakes-4",
    "name": "شیک بادام زمینی",
    "category": "shakes",
    "price": "۳۲۵",
    "image": "/assets/images/menu/milkshakes/peanut-butter-milkshake-opt-320.webp"
  },
  {
    "id": "shakes-5",
    "name": "شیک وانیل",
    "category": "shakes",
    "price": "۳۰۰",
    "image": "/assets/images/menu/milkshakes/vanilla-milkshake-opt-320.webp"
  },
  {
    "id": "shakes-6",
    "name": "شیک قهوه",
    "category": "shakes",
    "price": "۳۳۰",
    "image": "/assets/images/menu/milkshakes/coffee-milkshake-opt-320.webp"
  },
  {
    "id": "syrups-0",
    "name": "شربت راوی سبز",
    "category": "syrups",
    "price": "۲۵۰",
    "image": "/assets/images/menu/special-drinks/green-ravi-sherbet-opt-320.webp"
  },
  {
    "id": "syrups-1",
    "name": "شربت غزل نوش",
    "category": "syrups",
    "price": "۲۷۰",
    "image": "/assets/images/menu/special-drinks/ghazal-nosh-sherbet-opt-320.webp"
  },
  {
    "id": "syrups-2",
    "name": "شربت زرین نوش",
    "category": "syrups",
    "price": "۲۵۰",
    "image": "/assets/cafe/images/menu-iced.jpg"
  },
  {
    "id": "syrups-3",
    "name": "شربت راز ارغوانی",
    "category": "syrups",
    "price": "۲۴۰",
    "image": "/assets/cafe/images/menu-iced.jpg"
  },
  {
    "id": "tea-0",
    "name": "چای لیوانی",
    "category": "tea",
    "price": "۱۵۰",
    "image": "/assets/images/menu/tea/black-tea-opt-320.webp"
  },
  {
    "id": "tea-1",
    "name": "چای لیوانی هل یا دارچین",
    "description": "یک استکان چای، هل یا دارچین، ترافل، نبات زعفرانی",
    "category": "tea",
    "price": "۱۶۰",
    "image": "/assets/images/menu/tea/black-tea-opt-320.webp"
  },
  {
    "id": "tea-2",
    "name": "چای مخصوص",
    "category": "tea",
    "price": "۲۶۰",
    "image": "/assets/cafe/images/menu-tea.jpg"
  },
  {
    "id": "tea-3",
    "name": "چای زعفران",
    "category": "tea",
    "price": "۱۸۰",
    "image": "/assets/cafe/images/menu-tea.jpg"
  },
  {
    "id": "tea-4",
    "name": "چای سبز",
    "description": "برگ چای سبز، آب داغ",
    "category": "tea",
    "price": "۲۰۰",
    "image": "/assets/images/menu/tea/green-tea-opt-320.webp"
  },
  {
    "id": "tea-5",
    "name": "چای مراکشی",
    "category": "tea",
    "price": "۲۲۰",
    "image": "/assets/cafe/images/menu-tea.jpg"
  },
  {
    "id": "herbal-0",
    "name": "دمنوش مخصوص سینادیا",
    "description": "چای ترش، ریزمیوه‌های استوایی، نبات گل گاوزبان",
    "category": "herbal",
    "price": "۲۸۰",
    "image": "/assets/images/menu/tea/sinadia-special-herbal-tea-opt-320.webp"
  },
  {
    "id": "herbal-1",
    "name": "دمنوش آرامش",
    "category": "herbal",
    "price": "۲۴۰",
    "image": "/assets/images/menu/tea/relaxing-herbal-tea-opt-320.webp"
  },
  {
    "id": "herbal-2",
    "name": "دمنوش سلامت",
    "category": "herbal",
    "price": "۲۳۰",
    "image": "/assets/images/menu/tea/healthy-herbal-tea-opt-320.webp"
  },
  {
    "id": "herbal-3",
    "name": "دمنوش سیب دارچین",
    "category": "herbal",
    "price": "۲۶۰",
    "image": "/assets/cafe/images/menu-tea.jpg"
  },
  {
    "id": "desserts-0",
    "name": "دو اسکوپ بستنی وانیلی",
    "category": "desserts",
    "price": "۲۴۰",
    "image": "/assets/images/menu/desserts/two-scoops-of-ice-cream-opt-320.webp"
  },
  {
    "id": "desserts-1",
    "name": "کیک زعفرانی",
    "category": "desserts",
    "price": "۱۸۰",
    "image": "/assets/images/menu/desserts/saffron-cake-opt-320.webp"
  },
  {
    "id": "kids-0",
    "name": "یک ساعت بازی در کلبه برای یک کودک زیر نظر مربی",
    "category": "kids",
    "price": "۲۵۰",
    "image": "/assets/images/menu/kids/supervised-individual-play-opt-320.webp"
  },
  {
    "id": "kids-1",
    "name": "یک ساعت بازی در کلبه به‌صورت عمومی زیر نظر مربی",
    "category": "kids",
    "price": "۲۰۰",
    "image": "/assets/images/menu/kids/supervised-group-play-opt-320.webp"
  }
];

const featuredById = [
  "coffee-1", "coffee-2", "coffee-4", "coffee-5",
  "cold-3", "cold-8", "syrups-3", "shakes-0", "shakes-2",
  "hot-0", "hot-2", "tea-1", "tea-4", "herbal-0"
] as const;

export const featuredMenu = featuredById.map((id) => menuItems.find((item) => item.id === id)!);
export const featuredMenuGroups = {
  coffee: ["coffee-1", "coffee-2", "coffee-4", "coffee-5"],
  cold: ["cold-3", "cold-8", "syrups-3", "shakes-0", "shakes-2"],
  tea: ["hot-0", "hot-2", "tea-1", "tea-4", "herbal-0"]
} as const;

export function getFeaturedMenu(group: keyof typeof featuredMenuGroups): MenuItem[] {
  const ids = new Set<string>(featuredMenuGroups[group]);
  return featuredMenu.filter((item) => ids.has(item.id));
}

export function filterMenuItems(category: string, items: readonly MenuItem[] = menuItems): MenuItem[] {
  return category === "all" ? [...items] : items.filter((item) => item.category === category);
}

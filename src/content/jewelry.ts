import type { Audience, JewelryCategory } from '../types/domain';
export const jewelryAudiences: Record<Audience, JewelryCategory[]> = {
 women: [
  {id:'necklaces',name:'گردنبند',title:'گردنبندهای سینادیا',image:'/assets/jewelry/women-necklaces-tassel.webp',width:671,height:1000,position:'50% 70%',alt:'گردنبندهای لایه‌ای زنانه با مروارید، نگین‌های آبی و آویز زنجیری طلایی‌رنگ روی گردن مدل'},
  {id:'rings',name:'انگشتر',title:'انگشترهای سینادیا',image:'/assets/jewelry/rings-wood.webp',width:800,height:635,position:'50% 58%',alt:'انگشترهای طلایی با نگین و طرح برگ روی شاخهٔ چوبی'},
  {id:'bracelets',name:'دستبند',title:'دستبندهای سینادیا',image:'/assets/jewelry/women-bracelets-layered.webp',width:1000,height:794,position:'50% 60%',alt:'دستبندهای زنانهٔ زنجیری، تخت و نگین‌دار به رنگ طلایی روی پارچهٔ روشن'},
  {id:'earrings',name:'گوشواره',title:'گوشواره‌های سینادیا',image:'/assets/jewelry/women-earrings-blue.webp',width:467,height:634,position:'50% 70%',alt:'گوشواره‌های حلقه‌ای طلایی‌رنگ و آویز قطره‌ای با نگین آبی روی گوش مدل'}
 ],
 men: [
  {id:'necklaces',name:'گردنبند',title:'گردنبندهای مردانهٔ سینادیا',image:'/assets/jewelry/men-necklaces.webp',width:671,height:1000,position:'50% 67%',alt:'گردنبندهای مردانه با زنجیر و آویز قطب‌نما، کنار مهره‌های تیره روی چوب'},
  {id:'rings',name:'انگشتر',title:'انگشترهای مردانهٔ سینادیا',image:'/assets/jewelry/men-rings.webp',width:1000,height:794,position:'50% 60%',alt:'چهار انگشتر مردانه با نقش شیر، نگین آبی و بافت چکش‌خورده روی چوب'},
  {id:'bracelets',name:'دستبند',title:'دستبندهای مردانهٔ سینادیا',image:'/assets/jewelry/men-bracelets.webp',width:672,height:1000,position:'50% 53%',alt:'دستبندهای مردانهٔ چرمی، مهره‌ای و زنجیری روی شاخهٔ چوبی'}
 ]
};

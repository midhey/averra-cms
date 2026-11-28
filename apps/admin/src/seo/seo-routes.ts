// Отдельно от SeoNav: роутер читает это при старте, а компонент с его стилями грузится вместе с
// экраном SEO

/**
 * Старые адреса карточек (/seo#analytics из обзора, подвала и документации) — на свой подэкран.
 * Якоря карточек, оставшихся на «Поиск и соцсети» (#general, #indexing), остаются как есть
 */
export const seoHashRoutes: Record<
  string,
  '/seo/analytics' | '/seo/organization' | '/seo/redirects'
> = {
  analytics: '/seo/analytics',
  organization: '/seo/organization',
  redirects: '/seo/redirects',
}

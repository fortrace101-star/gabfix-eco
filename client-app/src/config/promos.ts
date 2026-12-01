export type Promo = {
  code: string;
  title: string;
  caption: string;
  expiry: string;
  /** Service started when the customer has no draft yet. */
  serviceSlug: string;
  discountLabel: string;
};

/**
 * No promo codes ship with the app. Every campaign is created by the desk in the
 * admin Promos page, so the Home carousel and the Promotions screen show only what
 * `GET /promos` returns — an empty list means there is nothing to show.
 */
export const promos: readonly Promo[] = [];
